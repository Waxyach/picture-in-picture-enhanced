/**
 * Content-process JSWindowActor for Picture-in-Picture Enhanced.
 * Runs in web content tabs (YouTube, YouTube Music, and any site with <video>)
 * to expose rich video state, metadata, repeat/track controls, SponsorBlock CSS
 * variables, YouTube Timed Text (.ytt / srv3) caption tracks, and HTML5 TextTracks.
 */

const SB_CATEGORY_CSS_KEYS = [
  'sponsor',
  'selfpromo',
  'interaction',
  'intro',
  'outro',
  'preview',
  'music_offtopic',
  'filler',
  'poi_highlight',
];

function detectSite(hostname) {
  const host = (hostname || '').toLowerCase();
  if (host === 'music.youtube.com') return 'ytmusic';
  if (host === 'youtube.com' || host.endsWith('.youtube.com')) return 'youtube';
  return 'generic';
}

function extractYouTubeVideoId(urlStr) {
  try {
    const url = new URL(urlStr);
    const vParam = url.searchParams.get('v');
    if (vParam) return vParam;
    const shortsMatch = url.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{11})/);
    if (shortsMatch) return shortsMatch[1];
    const liveMatch = url.pathname.match(/^\/live\/([a-zA-Z0-9_-]{11})/);
    if (liveMatch) return liveMatch[1];
    return null;
  } catch {
    return null;
  }
}

function normalizeTimedTextUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);
    if (!url.pathname.includes('/api/timedtext')) return null;
    url.searchParams.set('fmt', 'srv3');
    return url.toString();
  } catch {
    return null;
  }
}

function extractTrackName(track) {
  if (track?.name?.simpleText) return String(track.name.simpleText);
  if (Array.isArray(track?.name?.runs)) {
    const joined = track.name.runs
      .map((r) => (r?.text ? String(r.text) : ''))
      .join('')
      .trim();
    if (joined) return joined;
  }
  return String(track?.languageCode || 'Unknown');
}

export class PipEnhancedChild extends JSWindowActorChild {
  #attached = false;
  #video = null;
  #loopEnabled = false;
  #cleanups = [];
  #lastTimedTextUrl = null;
  #perfObserver = null;
  #lastPushTime = 0;
  #selectedTextTrackIndex = -1;

  handleEvent(event) {
    if (event.type === 'DOMContentLoaded' || event.type === 'pageshow') {
      this.#initTimedTextObserver();
    }
  }

  #initTimedTextObserver() {
    if (this.#perfObserver) return;
    const win = this.contentWindow;
    if (!win) return;
    const site = detectSite(win.location?.hostname);
    if (site === 'generic') return;

    try {
      const existing = win.performance?.getEntriesByType?.('resource') || [];
      for (const entry of existing) {
        if (typeof entry.name === 'string' && entry.name.includes('/api/timedtext')) {
          const normalized = normalizeTimedTextUrl(entry.name);
          if (normalized) this.#lastTimedTextUrl = normalized;
        }
      }

      if (typeof win.PerformanceObserver === 'function') {
        this.#perfObserver = new win.PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            if (typeof entry.name === 'string' && entry.name.includes('/api/timedtext')) {
              const normalized = normalizeTimedTextUrl(entry.name);
              if (normalized && normalized !== this.#lastTimedTextUrl) {
                this.#lastTimedTextUrl = normalized;
                if (this.#attached) {
                  this.sendAsyncMessage('PipEnhanced:TimedTextUrl', { url: normalized });
                }
              }
            }
          }
        });
        this.#perfObserver.observe({ type: 'resource', buffered: true });
      }
    } catch {
      // Ignore performance observer errors
    }
  }

  #findPrimaryVideo() {
    const doc = this.document;
    if (!doc) return null;
    const site = detectSite(this.contentWindow?.location?.hostname);

    if (site === 'youtube' || site === 'ytmusic') {
      const ytVideo =
        doc.querySelector('video.html5-main-video') ||
        doc.querySelector('#movie_player video') ||
        doc.querySelector('ytd-shorts video');
      if (ytVideo) return ytVideo;
    }

    const videos = Array.from(doc.querySelectorAll('video'));
    if (videos.length === 0) return null;

    const playing = videos.find((v) => !v.paused && !v.ended && v.readyState > 1);
    if (playing) return playing;

    let best = videos[0];
    let bestArea = 0;
    for (const v of videos) {
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      if (area > bestArea) {
        bestArea = area;
        best = v;
      }
    }
    return best;
  }

  #getMetadata() {
    const doc = this.document;
    const win = this.contentWindow;
    const href = win?.location?.href || '';
    const site = detectSite(win?.location?.hostname);

    if (site === 'ytmusic') {
      const titleEl = doc?.querySelector('ytmusic-player-bar .title');
      const authorEl = doc?.querySelector('ytmusic-player-bar .byline');
      return {
        site,
        videoId: extractYouTubeVideoId(href),
        title: titleEl?.textContent?.trim() || doc?.title?.replace(/ - YouTube Music$/, '').trim() || 'YouTube Music',
        author: authorEl?.textContent?.trim() || undefined,
        url: href,
      };
    }

    if (site === 'youtube') {
      const titleEl =
        doc?.querySelector('h1.ytd-watch-metadata yt-formatted-string') ||
        doc?.querySelector('h1.title yt-formatted-string') ||
        doc?.querySelector('.ytp-title-link');
      const authorEl =
        doc?.querySelector('ytd-channel-name a') ||
        doc?.querySelector('#owner #channel-name a');
      return {
        site,
        videoId: extractYouTubeVideoId(href),
        title: titleEl?.textContent?.trim() || doc?.title?.replace(/ - YouTube$/, '').trim() || 'YouTube',
        author: authorEl?.textContent?.trim() || undefined,
        url: href,
      };
    }

    return {
      site: 'generic',
      videoId: null,
      title: doc?.title?.trim() || win?.location?.hostname || 'Video',
      url: href,
    };
  }

  #getCaptionTracks(video) {
    const win = this.contentWindow;
    const doc = this.document;
    if (!win || !doc) return [];
    const site = detectSite(win.location?.hostname);

    if (site === 'youtube' || site === 'ytmusic') {
      try {
        const player = doc.getElementById('movie_player')?.wrappedJSObject;
        const flexy = doc.querySelector('ytd-watch-flexy')?.wrappedJSObject;
        const resp =
          player?.getPlayerResponse?.() ||
          flexy?.playerData ||
          flexy?.__data?.playerResponse ||
          win.wrappedJSObject?.ytInitialPlayerResponse;
        const rawTracks = resp?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
        if (Array.isArray(rawTracks) && rawTracks.length > 0) {
          return rawTracks
            .filter((t) => t && typeof t.baseUrl === 'string' && t.baseUrl.length > 0)
            .map((t) => ({
              baseUrl: String(t.baseUrl),
              languageCode: String(t.languageCode || ''),
              name: extractTrackName(t),
              isAutoGenerated: t.kind === 'asr',
            }));
        }
        // Fallback: live YouTube player tracklist (triggers native CC selection)
        const liveList = player?.getOption?.('captions', 'tracklist');
        if (Array.isArray(liveList) && liveList.length > 0) {
          return liveList
            .filter((t) => t && t.languageCode)
            .map((t) => ({
              baseUrl: `yt-native:${t.languageCode}:${t.kind || ''}`,
              languageCode: String(t.languageCode),
              name: String(t.displayName || t.languageName || t.languageCode),
              isAutoGenerated: t.kind === 'asr',
            }));
        }
      } catch {
        // Fall through to HTML5 textTracks
      }
    }

    // Generic HTML5 <track> subtitles on any website
    if (video?.textTracks && video.textTracks.length > 0) {
      const list = [];
      for (let i = 0; i < video.textTracks.length; i++) {
        const t = video.textTracks[i];
        if (!t || (t.kind !== 'subtitles' && t.kind !== 'captions')) continue;
        list.push({
          baseUrl: `texttrack:${i}`,
          languageCode: t.language || `track-${i}`,
          name: t.label || t.language || `Subtitles ${i + 1}`,
          isAutoGenerated: false,
        });
      }
      return list;
    }

    return [];
  }

  #toggleNativeYouTubeCaptions(langCode, kind) {
    const doc = this.document;
    const win = this.contentWindow;
    if (!doc || !win) return false;
    try {
      const player = doc.getElementById('movie_player')?.wrappedJSObject;
      const btn = doc.querySelector('.ytp-subtitles-button');

      if (langCode === null) {
        if (btn && btn.getAttribute('aria-pressed') === 'true') {
          btn.click();
        }
        try {
          player?.unloadModule?.('captions');
        } catch {
          // Ignore unload errors
        }
        this.#pushState(true);
        return true;
      }

      const applyTrack = () => {
        if (!player) return;
        try {
          player.loadModule?.('captions');
          if (langCode) {
            const rawTrack = kind
              ? { languageCode: String(langCode), kind: String(kind) }
              : { languageCode: String(langCode) };
            const trackObj =
              typeof Cu !== 'undefined' && Cu.cloneInto
                ? Cu.cloneInto(rawTrack, win)
                : rawTrack;
            player.setOption?.('captions', 'track', trackObj);
          }
        } catch {
          // Ignore YouTube player API errors
        }
      };

      if (btn && btn.getAttribute('aria-pressed') !== 'true') {
        btn.click();
      }
      applyTrack();
      win.setTimeout(() => {
        applyTrack();
        this.#pushState(true);
      }, 150);
      win.setTimeout(() => {
        this.#pushState(true);
      }, 450);
      return true;
    } catch {
      // Ignore YouTube player API errors
    }
    return false;
  }

  #getYouTubeLiveCaptionLines() {
    const doc = this.document;
    if (!doc) return [];
    try {
      const container = doc.querySelector('.ytp-caption-window-container');
      if (!container) return [];

      const visualLines = container.querySelectorAll('.caption-visual-line');
      if (visualLines.length > 0) {
        const lines = [];
        for (const lineEl of visualLines) {
          const segs = lineEl.querySelectorAll('.ytp-caption-segment');
          const text =
            segs.length > 0
              ? Array.from(segs)
                  .map((s) => (s.textContent || '').trim())
                  .filter(Boolean)
                  .join(' ')
              : (lineEl.textContent || '').trim();
          const cleaned = text.replace(/\s+/g, ' ').trim();
          if (cleaned) lines.push(cleaned);
        }
        if (lines.length > 0) return lines;
      }

      const segments = container.querySelectorAll('.ytp-caption-segment');
      if (segments.length > 0) {
        const lines = [];
        for (const seg of segments) {
          const cleaned = (seg.textContent || '').replace(/\s+/g, ' ').trim();
          if (cleaned) lines.push(cleaned);
        }
        return lines;
      }
    } catch {
      // Ignore DOM read errors
    }
    return [];
  }

  #getActiveTextTrackCues(video) {
    if (video?.textTracks && this.#selectedTextTrackIndex >= 0) {
      const track = video.textTracks[this.#selectedTextTrackIndex];
      if (track?.activeCues) {
        const lines = [];
        for (let i = 0; i < track.activeCues.length; i++) {
          const cue = track.activeCues[i];
          if (cue && typeof cue.text === 'string' && cue.text.trim()) {
            lines.push(cue.text.trim());
          }
        }
        if (lines.length > 0) return lines;
      }
    }

    const site = detectSite(this.contentWindow?.location?.hostname);
    if (site === 'youtube' || site === 'ytmusic') {
      return this.#getYouTubeLiveCaptionLines();
    }

    return [];
  }

  #selectTextTrack(video, index) {
    this.#selectedTextTrackIndex = index;
    if (!video?.textTracks) return;
    for (let i = 0; i < video.textTracks.length; i++) {
      const track = video.textTracks[i];
      if (!track || (track.kind !== 'subtitles' && track.kind !== 'captions')) continue;
      track.mode = i === index ? 'hidden' : 'disabled';
    }
    this.#pushState(true);
  }

  #getPageSbColors() {
    const doc = this.document;
    const win = this.contentWindow;
    if (!doc?.documentElement || !win) return {};
    const site = detectSite(win.location?.hostname);
    if (site === 'generic') return {};

    const colors = {};
    try {
      const computed = win.getComputedStyle(doc.documentElement);
      for (const cat of SB_CATEGORY_CSS_KEYS) {
        const val = computed.getPropertyValue(`--sb-category-${cat}`)?.trim();
        if (val) colors[cat] = val;
      }
    } catch {
      // Ignore style read errors
    }
    return colors;
  }

  #getRepeatMode(video) {
    const site = detectSite(this.contentWindow?.location?.hostname);
    if (site === 'ytmusic') {
      const btn = this.document?.querySelector('ytmusic-player-bar .repeat');
      const label = (
        btn?.getAttribute('aria-label') ||
        btn?.getAttribute('title') ||
        ''
      ).toLowerCase();
      if (label.includes('one') || label.includes('один') || label.includes('1')) {
        return 'one';
      }
      if (
        label.includes('all') ||
        label.includes('все') ||
        label.includes('повтор вкл') ||
        btn?.getAttribute('aria-pressed') === 'true'
      ) {
        return 'all';
      }
      return 'off';
    }
    return this.#loopEnabled || Boolean(video?.loop) ? 'one' : 'off';
  }

  #cycleRepeatMode(video) {
    const site = detectSite(this.contentWindow?.location?.hostname);
    if (site === 'ytmusic') {
      const btn = this.document?.querySelector('ytmusic-player-bar .repeat');
      btn?.click();
      return this.#getRepeatMode(video);
    }

    if (!video) return 'off';
    this.#loopEnabled = !(this.#loopEnabled || video.loop);
    video.loop = this.#loopEnabled;
    return this.#loopEnabled ? 'one' : 'off';
  }

  #nextTrack() {
    const site = detectSite(this.contentWindow?.location?.hostname);
    if (site === 'ytmusic') {
      const btn = this.document?.querySelector('ytmusic-player-bar .next-button');
      if (btn) {
        btn.click();
        return true;
      }
      return false;
    }
    if (site === 'youtube') {
      const btn = this.document?.querySelector('.ytp-next-button');
      if (btn) {
        btn.click();
        return true;
      }
    }
    return false;
  }

  #prevTrack() {
    const site = detectSite(this.contentWindow?.location?.hostname);
    if (site === 'ytmusic') {
      const btn = this.document?.querySelector('ytmusic-player-bar .previous-button');
      if (btn) {
        btn.click();
        return true;
      }
      return false;
    }
    if (site === 'youtube') {
      const btn = this.document?.querySelector('.ytp-prev-button');
      if (btn && btn.style.display !== 'none') {
        btn.click();
        return true;
      }
      if (this.contentWindow?.history?.length > 1) {
        this.contentWindow.history.back();
        return true;
      }
    }
    return false;
  }

  #buildStateSnapshot() {
    const video = this.#video && this.document?.contains(this.#video)
      ? this.#video
      : this.#findPrimaryVideo();
    this.#video = video;

    let bufferedEnd = 0;
    if (video && video.buffered && video.buffered.length > 0) {
      try {
        bufferedEnd = video.buffered.end(video.buffered.length - 1);
      } catch {
        bufferedEnd = 0;
      }
    }

    return {
      hasVideo: Boolean(video),
      paused: video ? Boolean(video.paused || video.ended) : true,
      currentTime: video && Number.isFinite(video.currentTime) ? video.currentTime : 0,
      duration: video && Number.isFinite(video.duration) ? video.duration : 0,
      bufferedEnd,
      volume: video && Number.isFinite(video.volume) ? video.volume : 1,
      muted: video ? Boolean(video.muted) : false,
      playbackRate: video && Number.isFinite(video.playbackRate) ? video.playbackRate : 1,
      videoWidth: video?.videoWidth || 16,
      videoHeight: video?.videoHeight || 9,
      repeatMode: this.#getRepeatMode(video),
      metadata: this.#getMetadata(),
      captionTracks: this.#getCaptionTracks(video),
      pageSbColors: this.#getPageSbColors(),
      timedTextUrl: this.#lastTimedTextUrl,
      activeTextTrackCues: this.#getActiveTextTrackCues(video),
    };
  }

  #pushState(force = false) {
    if (!this.#attached) return;
    const now = Date.now();
    if (!force && now - this.#lastPushTime < 120) return;
    this.#lastPushTime = now;

    try {
      this.sendAsyncMessage('PipEnhanced:State', this.#buildStateSnapshot());
    } catch {
      // Actor may be closing
    }
  }

  #attach() {
    if (this.#attached) {
      this.#pushState(true);
      return;
    }
    this.#attached = true;
    this.#initTimedTextObserver();

    const video = this.#findPrimaryVideo();
    this.#video = video;

    const bindVideoEvents = (v) => {
      if (!v) return;
      const onTimeUpdate = () => {
        if (
          this.#loopEnabled &&
          Number.isFinite(v.duration) &&
          v.duration > 1 &&
          v.currentTime >= v.duration - 0.25
        ) {
          v.currentTime = 0;
          v.play().catch(() => {});
        }
        this.#pushState(false);
      };
      const onImmediate = () => this.#pushState(true);

      v.addEventListener('timeupdate', onTimeUpdate);
      for (const evt of ['play', 'pause', 'ended', 'volumechange', 'ratechange', 'durationchange', 'seeked']) {
        v.addEventListener(evt, onImmediate);
      }
      this.#cleanups.push(() => {
        v.removeEventListener('timeupdate', onTimeUpdate);
        for (const evt of ['play', 'pause', 'ended', 'volumechange', 'ratechange', 'durationchange', 'seeked']) {
          v.removeEventListener(evt, onImmediate);
        }
      });
    };

    bindVideoEvents(video);

    const win = this.contentWindow;
    if (win) {
      // Smooth 200ms heartbeat while playing so the HUD timer never skips seconds
      const tickId = win.setInterval(() => {
        if (!this.#attached) return;
        const v = this.#video && this.document?.contains(this.#video)
          ? this.#video
          : this.#findPrimaryVideo();
        if (v && !v.paused && !v.ended) {
          this.#pushState(true);
        }
      }, 200);

      const onNav = () => {
        win.setTimeout(() => {
          this.#video = this.#findPrimaryVideo();
          this.#pushState(true);
        }, 350);
      };
      win.addEventListener('yt-navigate-finish', onNav);
      win.addEventListener('popstate', onNav);

      let captionObserver = null;
      const site = detectSite(win.location?.hostname);
      if ((site === 'youtube' || site === 'ytmusic') && typeof win.MutationObserver === 'function') {
        const target =
          this.document?.querySelector('.ytp-caption-window-container') ||
          this.document?.getElementById('movie_player');
        if (target) {
          let lastCaptionSig = '';
          captionObserver = new win.MutationObserver(() => {
            if (!this.#attached) return;
            const lines = this.#getYouTubeLiveCaptionLines();
            const sig = lines.join('\n');
            if (sig !== lastCaptionSig) {
              lastCaptionSig = sig;
              this.#pushState(true);
            }
          });
          captionObserver.observe(target, {
            childList: true,
            subtree: true,
            characterData: true,
          });
        }
      }

      this.#cleanups.push(() => {
        win.clearInterval(tickId);
        win.removeEventListener('yt-navigate-finish', onNav);
        win.removeEventListener('popstate', onNav);
        try {
          captionObserver?.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      });
    }

    this.#pushState(true);
  }

  #detach() {
    this.#attached = false;
    for (const fn of this.#cleanups) {
      try {
        fn();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.#cleanups = [];
  }

  didDestroy() {
    this.#detach();
    try {
      this.#perfObserver?.disconnect();
    } catch {
      // Ignore
    }
    this.#perfObserver = null;
  }

  receiveMessage(message) {
    const video = this.#video && this.document?.contains(this.#video)
      ? this.#video
      : this.#findPrimaryVideo();
    this.#video = video;

    switch (message.name) {
      case 'PipEnhanced:Attach':
        this.#attach();
        return this.#buildStateSnapshot();

      case 'PipEnhanced:Detach':
        this.#detach();
        return { ok: true };

      case 'PipEnhanced:GetState':
        return this.#buildStateSnapshot();

      case 'PipEnhanced:TogglePlay':
        if (video) {
          if (video.paused || video.ended) {
            video.play().catch(() => {});
          } else {
            video.pause();
          }
          this.#pushState(true);
        }
        return { ok: true };

      case 'PipEnhanced:Play':
        video?.play().catch(() => {});
        this.#pushState(true);
        return { ok: true };

      case 'PipEnhanced:Pause':
        video?.pause();
        this.#pushState(true);
        return { ok: true };

      case 'PipEnhanced:Seek': {
        const time = Number(message.data?.time);
        if (video && Number.isFinite(time)) {
          const max = Number.isFinite(video.duration) ? video.duration : time;
          video.currentTime = Math.max(0, Math.min(max, time));
          this.#pushState(true);
        }
        return { ok: true };
      }

      case 'PipEnhanced:SeekBy': {
        const delta = Number(message.data?.delta);
        if (video && Number.isFinite(delta)) {
          const max = Number.isFinite(video.duration) ? video.duration : video.currentTime + delta;
          video.currentTime = Math.max(0, Math.min(max, video.currentTime + delta));
          this.#pushState(true);
        }
        return { ok: true };
      }

      case 'PipEnhanced:FrameStep': {
        const dir = Number(message.data?.dir) >= 0 ? 1 : -1;
        if (video) {
          video.pause();
          const max = Number.isFinite(video.duration) ? video.duration : video.currentTime + 1;
          video.currentTime = Math.max(0, Math.min(max, video.currentTime + dir * (1 / 30)));
          this.#pushState(true);
        }
        return { ok: true };
      }

      case 'PipEnhanced:SetVolume': {
        const volume = Number(message.data?.volume);
        if (video && Number.isFinite(volume)) {
          video.volume = Math.max(0, Math.min(1, volume));
          if (video.volume > 0 && video.muted) {
            video.muted = false;
          }
          this.#pushState(true);
        }
        return { ok: true };
      }

      case 'PipEnhanced:SetMuted': {
        if (video) {
          video.muted = Boolean(message.data?.muted);
          this.#pushState(true);
        }
        return { ok: true };
      }

      case 'PipEnhanced:SetPlaybackRate': {
        const rate = Number(message.data?.rate);
        if (video && Number.isFinite(rate)) {
          video.playbackRate = Math.max(0.25, Math.min(4, rate));
          this.#pushState(true);
        }
        return { ok: true };
      }

      case 'PipEnhanced:CycleRepeat': {
        const mode = this.#cycleRepeatMode(video);
        this.#pushState(true);
        return { repeatMode: mode };
      }

      case 'PipEnhanced:NextTrack':
        return { ok: this.#nextTrack() };

      case 'PipEnhanced:PrevTrack':
        return { ok: this.#prevTrack() };

      case 'PipEnhanced:SelectTextTrack': {
        const index = Number(message.data?.index);
        this.#selectTextTrack(video, Number.isFinite(index) ? index : -1);
        return { ok: true };
      }

      case 'PipEnhanced:ToggleNativeCaptions': {
        const langCode = message.data?.langCode;
        const kind = message.data?.kind;
        const ok = this.#toggleNativeYouTubeCaptions(langCode, kind);
        return { ok };
      }

      case 'PipEnhanced:FetchSubtitle': {
        const url = message.data?.url;
        if (typeof url !== 'string' || !url) return { xml: null };
        return this.contentWindow
          .fetch(url, { credentials: 'include' })
          .then((res) => (res.ok ? res.text() : null))
          .then((xml) => ({ xml }))
          .catch(() => ({ xml: null }));
      }

      default:
        return null;
    }
  }
}
