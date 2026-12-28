import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { fetchSponsorSegments } from '@/features/sponsorblock/client';
import { resolveSponsorBlockColor } from '@/features/sponsorblock/importer';
import {
  findActiveSegment,
  findHighlightSegment,
  findSegmentAtTime,
  type SponsorSegment,
} from '@/features/sponsorblock/types';
import {
  sliderToVolume,
  stepPerceptualVolume,
  volumeToSlider,
} from '@/features/volume/volume';
import { parseYttXml } from '@/features/ytt/parser';
import type { YttDocument } from '@/features/ytt/types';
import type {
  CaptionTrackInfo,
  ExtensionSettings,
  RepeatMode,
  SponsorBlockCategory,
} from '@/shared/types';
import {
  EMPTY_NATIVE_STATE,
  type FirefoxPipBridge,
  type NativeVideoState,
} from './bridge';
import { fmt, getTranslations } from './i18n';
import {
  HighlightIcon,
  PauseIcon,
  PlayIcon,
  RepeatIcon,
  RepeatOneIcon,
  ReturnToTabIcon,
  SeekBackIcon,
  SeekForwardIcon,
  SponsorBlockIcon,
  SubtitlesIcon,
  VolumeHighIcon,
  VolumeLowIcon,
  VolumeMuteIcon,
} from './Icons';
import { NativeYttOverlay } from './NativeYttOverlay';
import { loadNativeSettings, saveNativeSettings } from './prefs';
import {
  readSponsorBlockExtensionPrefs,
  type SponsorBlockExtensionPrefs,
} from './sponsorblock-sync';

export interface NativePipAppProps {
  pipWindow: Window;
  bridge: FirefoxPipBridge;
}

interface OsdState {
  text: string;
  barPercent?: number;
}

interface SeekBurstState {
  side: 'left' | 'right';
  totalSeconds: number;
}

const SEEK_STEP_SECONDS = 5;
const VOLUME_STEP_PERCENT = 5;
const DOUBLE_CLICK_MS = 240;
const SEEK_BURST_RESET_MS = 680;
const HOLD_SPEED_MS = 350;

const EMPTY_SB_EXT_PREFS: SponsorBlockExtensionPrefs = {
  detected: false,
  source: 'none',
  autoSkip: [],
  colors: {},
};

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s.toString().padStart(2, '0');
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${ss}`;
  return `${m}:${ss}`;
}

function normalizeSrv3Url(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    url.searchParams.set('fmt', 'srv3');
    return url.toString();
  } catch {
    return rawUrl;
  }
}

export function NativePipApp({ pipWindow, bridge }: NativePipAppProps) {
  const t = useMemo(() => getTranslations(pipWindow), [pipWindow]);

  const timelineRef = useRef<HTMLDivElement>(null);
  const hideTimerRef = useRef<number | null>(null);
  const osdTimerRef = useRef<number | null>(null);
  const singleClickTimerRef = useRef<number | null>(null);
  const seekBurstTimerRef = useRef<number | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const skipToastTimerRef = useRef<number | null>(null);
  const ccCloseTimerRef = useRef<number | null>(null);
  const lastClickRef = useRef<{ time: number; zone: 'left' | 'center' | 'right' } | null>(
    null,
  );
  const activeSeekBurstRef = useRef<SeekBurstState | null>(null);
  const preHoldRateRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const skippedUuidsRef = useRef<Set<string>>(new Set());
  const lastNonZeroSliderRef = useRef(0.5);
  const loadedSubtitleUrlRef = useRef<string | null>(null);

  const [settings, setSettings] = useState<ExtensionSettings>(() => loadNativeSettings());
  const [sbExtPrefs, setSbExtPrefs] = useState<SponsorBlockExtensionPrefs>(EMPTY_SB_EXT_PREFS);
  const [state, setState] = useState<NativeVideoState>(EMPTY_NATIVE_STATE);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [ccMenuOpen, setCcMenuOpen] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [isAdjustingVolume, setIsAdjustingVolume] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [hoverTimeline, setHoverTimeline] = useState<{
    time: number;
    leftPct: number;
  } | null>(null);
  const [osd, setOsd] = useState<OsdState | null>(null);
  const [seekBurst, setSeekBurst] = useState<SeekBurstState | null>(null);

  // SponsorBlock state
  const [segments, setSegments] = useState<SponsorSegment[]>([]);
  const [skipToast, setSkipToast] = useState<{
    fromTime: number;
    label: string;
    color: string;
    canUndo: boolean;
  } | null>(null);

  // Subtitles state
  const [yttDoc, setYttDoc] = useState<YttDocument | null>(null);
  const [activeTextTrackIdx, setActiveTextTrackIdx] = useState<number | null>(null);
  const [subtitlesVisible, setSubtitlesVisible] = useState(false);
  const [selectedTrackKey, setSelectedTrackKey] = useState<string | null>(null);

  const updateSettings = useCallback((next: ExtensionSettings) => {
    setSettings(saveNativeSettings(next));
  }, []);

  const refreshSponsorBlockPrefs = useCallback(() => {
    void readSponsorBlockExtensionPrefs(pipWindow).then((prefs) => {
      setSbExtPrefs(prefs);
    });
  }, [pipWindow]);

  useEffect(() => {
    refreshSponsorBlockPrefs();
  }, [refreshSponsorBlockPrefs]);

  const showOsd = useCallback(
    (text: string, barPercent?: number) => {
      setOsd({ text, barPercent });
      if (osdTimerRef.current !== null) {
        pipWindow.clearTimeout(osdTimerRef.current);
      }
      osdTimerRef.current = pipWindow.setTimeout(() => {
        setOsd(null);
      }, 800);
    },
    [pipWindow],
  );

  const getRepeatOsdLabel = useCallback(
    (mode: RepeatMode): string => {
      if (mode === 'one') return t.osdRepeatOne;
      if (mode === 'all') return t.osdRepeatAll;
      return t.osdRepeatOff;
    },
    [t],
  );

  const handleCycleRepeat = useCallback(() => {
    void bridge.cycleRepeat().then((mode) => {
      if (mode) {
        setState((prev) => ({ ...prev, repeatMode: mode }));
        showOsd(getRepeatOsdLabel(mode));
      }
    });
  }, [bridge, getRepeatOsdLabel, showOsd]);

  // Attach bridge on mount and retry until Firefox finishes registering the originating browser
  useEffect(() => {
    let active = true;
    let attached = false;
    const retryTimers: number[] = [];

    const tryAttach = async () => {
      if (!active || attached) return;
      const snapshot = await bridge.attach();
      if (active && snapshot) {
        setState(snapshot);
        if (snapshot.hasVideo) {
          attached = true;
        }
      }
    };

    void tryAttach();
    for (const delay of [120, 350, 800, 1600]) {
      retryTimers.push(
        pipWindow.setTimeout(() => {
          void tryAttach();
        }, delay),
      );
    }

    const onActorReady = () => {
      void tryAttach();
    };
    pipWindow.addEventListener('pip-enhanced-actor-ready', onActorReady);

    const unsubState = bridge.onState((snapshot) => {
      if (active) {
        setState(snapshot);
        if (snapshot.hasVideo) attached = true;
      }
    });

    const onUnload = () => {
      bridge.detach();
    };
    pipWindow.addEventListener('unload', onUnload);

    return () => {
      active = false;
      for (const id of retryTimers) pipWindow.clearTimeout(id);
      pipWindow.removeEventListener('pip-enhanced-actor-ready', onActorReady);
      pipWindow.removeEventListener('unload', onUnload);
      unsubState();
      bridge.detach();
    };
  }, [pipWindow, bridge]);

  // Effective SponsorBlock preferences (extension-synced or manual)
  const useExtSb = sbExtPrefs.detected && settings.sponsorBlockUseExtensionPrefs;
  const effectiveAutoSkip = useMemo(
    () => (useExtSb ? sbExtPrefs.autoSkip : settings.sponsorBlockAutoSkip),
    [useExtSb, sbExtPrefs.autoSkip, settings.sponsorBlockAutoSkip],
  );
  const effectiveShowUndo =
    useExtSb && sbExtPrefs.showUndo !== undefined
      ? sbExtPrefs.showUndo
      : settings.sponsorBlockShowUndo;
  const effectiveSbColors = useMemo(
    () =>
      useExtSb
        ? { ...settings.sponsorBlockColors, ...sbExtPrefs.colors }
        : settings.sponsorBlockColors,
    [useExtSb, settings.sponsorBlockColors, sbExtPrefs.colors],
  );
  const sbActiveEnabled =
    settings.sponsorBlockEnabled && !(useExtSb && sbExtPrefs.disableSkipping);

  // Fetch SponsorBlock segments whenever videoId changes
  useEffect(() => {
    const videoId = state.metadata.videoId;
    if (!sbActiveEnabled || state.metadata.site === 'generic' || !videoId) {
      setSegments([]);
      skippedUuidsRef.current.clear();
      setSkipToast(null);
      return;
    }

    let cancelled = false;
    skippedUuidsRef.current.clear();
    setSkipToast(null);

    void fetchSponsorSegments(videoId, (url) => bridge.fetchJson(url)).then(
      (segs: SponsorSegment[]) => {
        if (!cancelled) setSegments(segs);
      },
    );

    return () => {
      cancelled = true;
    };
  }, [bridge, sbActiveEnabled, state.metadata.site, state.metadata.videoId]);

  const effectiveTime = isScrubbing ? scrubTime : state.currentTime;

  const activeSegment = useMemo(() => {
    if (!sbActiveEnabled || segments.length === 0) return null;
    return findActiveSegment(segments, effectiveTime);
  }, [sbActiveEnabled, segments, effectiveTime]);

  const highlightSegment = useMemo(
    () => findHighlightSegment(segments),
    [segments],
  );

  const getCategoryColor = useCallback(
    (category: SponsorBlockCategory) =>
      resolveSponsorBlockColor(
        category,
        effectiveSbColors,
        state.pageSbColors,
        settings.sponsorBlockAutoSyncColors,
      ),
    [effectiveSbColors, state.pageSbColors, settings.sponsorBlockAutoSyncColors],
  );

  const lastUserSeekAtRef = useRef(0);
  const prevTimeRef = useRef<number | null>(null);
  const prevVideoIdRef = useRef<string | null>(null);

  const showSkipToast = useCallback(
    (seg: SponsorSegment, fromTime: number) => {
      const label = t.categories[seg.category] ?? seg.category;
      const color = getCategoryColor(seg.category);

      setSkipToast({ fromTime, label, color, canUndo: effectiveShowUndo });
      if (skipToastTimerRef.current !== null) pipWindow.clearTimeout(skipToastTimerRef.current);
      skipToastTimerRef.current = pipWindow.setTimeout(() => {
        setSkipToast(null);
      }, 4000);
    },
    [effectiveShowUndo, getCategoryColor, pipWindow, t],
  );

  const skipSegment = useCallback(
    (seg: SponsorSegment) => {
      const fromTime = state.currentTime;
      skippedUuidsRef.current.add(seg.uuid);
      bridge.seek(seg.endTime);
      showSkipToast(seg, fromTime);
    },
    [bridge, showSkipToast, state.currentTime],
  );

  useEffect(() => {
    if (!activeSegment || state.paused || isScrubbing) return;
    if (skippedUuidsRef.current.has(activeSegment.uuid)) return;
    if (effectiveAutoSkip.includes(activeSegment.category)) {
      skipSegment(activeSegment);
    }
  }, [activeSegment, state.paused, isScrubbing, effectiveAutoSkip, skipSegment]);

  // Also show skip toast when the YouTube SponsorBlock extension skips a segment first
  useEffect(() => {
    const videoId = state.metadata.videoId;
    if (videoId !== prevVideoIdRef.current) {
      prevVideoIdRef.current = videoId;
      prevTimeRef.current = state.currentTime;
      return;
    }

    const prevTime = prevTimeRef.current;
    const currTime = state.currentTime;
    prevTimeRef.current = currTime;

    if (prevTime === null || isScrubbing || !sbActiveEnabled || segments.length === 0) return;
    if (Date.now() - lastUserSeekAtRef.current < 800) return;

    const jump = currTime - prevTime;
    if (jump < 1.2) return;

    const matched = segments.find(
      (seg) =>
        seg.actionType === 'skip' &&
        !skippedUuidsRef.current.has(seg.uuid) &&
        prevTime >= seg.startTime - 2.0 &&
        prevTime <= seg.endTime - 0.4 &&
        Math.abs(currTime - seg.endTime) <= 2.2,
    );

    if (matched) {
      skippedUuidsRef.current.add(matched.uuid);
      showSkipToast(matched, prevTime);
    }
  }, [
    isScrubbing,
    sbActiveEnabled,
    segments,
    showSkipToast,
    state.currentTime,
    state.metadata.videoId,
  ]);

  // Subtitles helpers (.ytt / srv3 + YouTube native + generic HTML5 <track>)
  const pickDefaultTrack = useCallback(
    (tracks: CaptionTrackInfo[]): CaptionTrackInfo | null => {
      if (tracks.length === 0) return null;
      const navLang = (pipWindow.navigator?.language || 'en').toLowerCase().split('-')[0];
      const preferred = [navLang, 'en', 'ru', 'uk'];
      for (const lang of preferred) {
        const manual = tracks.find(
          (tr) => !tr.isAutoGenerated && tr.languageCode.toLowerCase().startsWith(lang),
        );
        if (manual) return manual;
      }
      const firstManual = tracks.find((tr) => !tr.isAutoGenerated);
      if (firstManual) return firstManual;
      for (const lang of preferred) {
        const asr = tracks.find((tr) => tr.languageCode.toLowerCase().startsWith(lang));
        if (asr) return asr;
      }
      return tracks[0] ?? null;
    },
    [pipWindow],
  );

  const disableSubtitles = useCallback(
    (notify = true) => {
      setSubtitlesVisible(false);
      setYttDoc(null);
      setSelectedTrackKey(null);
      if (activeTextTrackIdx !== null) {
        bridge.selectTextTrack(null);
        setActiveTextTrackIdx(null);
      }
      if (state.metadata.site === 'youtube' || state.metadata.site === 'ytmusic') {
        bridge.toggleNativeCaptions(null);
      }
      if (notify) showOsd(t.osdSubtitlesOff);
    },
    [activeTextTrackIdx, bridge, showOsd, state.metadata.site, t.osdSubtitlesOff],
  );

  const loadSubtitleFromUrl = useCallback(
    async (rawUrl: string, trackKey?: string, notifyLabel?: string) => {
      if (rawUrl.startsWith('texttrack:')) {
        const idx = Number(rawUrl.slice('texttrack:'.length));
        if (!Number.isFinite(idx)) return;
        loadedSubtitleUrlRef.current = rawUrl;
        setYttDoc(null);
        setActiveTextTrackIdx(idx);
        bridge.selectTextTrack(idx);
        setSubtitlesVisible(true);
        if (trackKey) setSelectedTrackKey(trackKey);
        if (notifyLabel) showOsd(fmt(t.osdSubtitlesTrack, { name: notifyLabel }));
        return;
      }

      if (rawUrl.startsWith('yt-native:')) {
        const parts = rawUrl.slice('yt-native:'.length).split(':');
        const langCode = parts[0] || '';
        const kind = parts[1] || '';
        setYttDoc(null);
        bridge.toggleNativeCaptions(langCode, kind);
        setSubtitlesVisible(true);
        if (trackKey) setSelectedTrackKey(trackKey);
        if (notifyLabel) showOsd(fmt(t.osdSubtitlesTrack, { name: notifyLabel }));
        return;
      }

      if (activeTextTrackIdx !== null) {
        bridge.selectTextTrack(null);
        setActiveTextTrackIdx(null);
      }

      const isYouTube = state.metadata.site === 'youtube' || state.metadata.site === 'ytmusic';
      if (isYouTube && trackKey) {
        const langCode = trackKey.split(':')[0] || '';
        const kind = trackKey.endsWith(':asr') ? 'asr' : '';
        bridge.toggleNativeCaptions(langCode || undefined, kind);
        setYttDoc(null);
        setSubtitlesVisible(true);
        setSelectedTrackKey(trackKey);
        if (notifyLabel) showOsd(fmt(t.osdSubtitlesTrack, { name: notifyLabel }));
      }

      const srv3Url = normalizeSrv3Url(rawUrl);
      loadedSubtitleUrlRef.current = srv3Url;
      try {
        const xml = await bridge.fetchSubtitle(srv3Url);
        if (!xml) return;
        const parsed = parseYttXml(xml);
        if (parsed.cues.length > 0) {
          setYttDoc(parsed);
          setSubtitlesVisible(true);
          if (trackKey) setSelectedTrackKey(trackKey);
          if (notifyLabel && !isYouTube) {
            showOsd(fmt(t.osdSubtitlesTrack, { name: notifyLabel }));
          }
        }
      } catch {
        // Native YouTube caption DOM fallback stays active
      }
    },
    [activeTextTrackIdx, bridge, showOsd, state.metadata.site, t.osdSubtitlesTrack],
  );

  const toggleSubtitlesAuto = useCallback(() => {
    if (subtitlesVisible) {
      disableSubtitles(true);
      return;
    }
    if (yttDoc && yttDoc.cues.length > 0) {
      setSubtitlesVisible(true);
      showOsd(t.osdSubtitlesOn);
      return;
    }
    if (activeTextTrackIdx !== null) {
      bridge.selectTextTrack(activeTextTrackIdx);
      setSubtitlesVisible(true);
      showOsd(t.osdSubtitlesOn);
      return;
    }
    const best = pickDefaultTrack(state.captionTracks);
    if (best) {
      const key = `${best.languageCode}:${best.isAutoGenerated ? 'asr' : 'man'}`;
      void loadSubtitleFromUrl(best.baseUrl, key, best.name);
    } else if (state.metadata.site === 'youtube' || state.metadata.site === 'ytmusic') {
      bridge.toggleNativeCaptions();
      setSubtitlesVisible(true);
      showOsd(t.osdSubtitlesOn);
    } else {
      showOsd(t.osdSubtitlesNone);
    }
  }, [
    activeTextTrackIdx,
    bridge,
    disableSubtitles,
    loadSubtitleFromUrl,
    pickDefaultTrack,
    showOsd,
    state.captionTracks,
    state.metadata.site,
    subtitlesVisible,
    t.osdSubtitlesNone,
    t.osdSubtitlesOn,
    yttDoc,
  ]);

  const adjustSubtitleScale = useCallback(
    (delta: number) => {
      const next = Math.max(
        0.7,
        Math.min(1.6, Math.round((settings.yttFontScale + delta) * 10) / 10),
      );
      updateSettings({ ...settings, yttFontScale: next });
      showOsd(fmt(t.osdSubtitlesSize, { pct: Math.round(next * 100) }));
    },
    [settings, showOsd, t.osdSubtitlesSize, updateSettings],
  );

  const subtitlesAutoSyncedRef = useRef(false);
  useEffect(() => {
    if (
      !subtitlesAutoSyncedRef.current &&
      state.activeTextTrackCues.length > 0 &&
      !subtitlesVisible
    ) {
      subtitlesAutoSyncedRef.current = true;
      setSubtitlesVisible(true);
    }
  }, [state.activeTextTrackCues.length, subtitlesVisible]);

  useEffect(() => {
    if (state.timedTextUrl && state.timedTextUrl !== loadedSubtitleUrlRef.current) {
      void loadSubtitleFromUrl(state.timedTextUrl);
    }
  }, [state.timedTextUrl, loadSubtitleFromUrl]);

  useEffect(() => {
    return bridge.onTimedTextUrl((url) => {
      if (url !== loadedSubtitleUrlRef.current) {
        void loadSubtitleFromUrl(url);
      }
    });
  }, [bridge, loadSubtitleFromUrl]);

  const openCcMenu = useCallback(() => {
    if (ccCloseTimerRef.current !== null) {
      pipWindow.clearTimeout(ccCloseTimerRef.current);
      ccCloseTimerRef.current = null;
    }
    setCcMenuOpen(true);
  }, [pipWindow]);

  const scheduleCloseCcMenu = useCallback(() => {
    if (ccCloseTimerRef.current !== null) {
      pipWindow.clearTimeout(ccCloseTimerRef.current);
    }
    ccCloseTimerRef.current = pipWindow.setTimeout(() => {
      ccCloseTimerRef.current = null;
      setCcMenuOpen(false);
    }, 280);
  }, [pipWindow]);

  // Auto-hide HUD controls
  const scheduleHide = useCallback(() => {
    if (hideTimerRef.current !== null) {
      pipWindow.clearTimeout(hideTimerRef.current);
    }
    if (state.paused || isScrubbing || ccMenuOpen) {
      setControlsVisible(true);
      return;
    }
    hideTimerRef.current = pipWindow.setTimeout(() => {
      setControlsVisible(false);
    }, settings.autoHideDelayMs);
  }, [pipWindow, state.paused, isScrubbing, ccMenuOpen, settings.autoHideDelayMs]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  useEffect(() => {
    if (state.paused) {
      setControlsVisible(true);
    } else {
      scheduleHide();
    }
  }, [state.paused, scheduleHide]);

  const sliderVol = useMemo(() => volumeToSlider(state.volume, true), [state.volume]);

  useEffect(() => {
    if (!state.muted && sliderVol > 0.02) {
      lastNonZeroSliderRef.current = sliderVol;
    }
  }, [state.muted, sliderVol]);

  // Footer volume slider: updates real video volume silently (no top OSD indicator)
  const applyVolumeSlider = useCallback(
    (nextSlider: number) => {
      const clamped = Math.max(0, Math.min(1, nextSlider));
      const linear = sliderToVolume(clamped, true);
      const nextMuted = clamped === 0;
      setState((prev) => ({ ...prev, volume: linear, muted: nextMuted }));
      bridge.setVolume(linear);
      if (nextMuted) {
        bridge.setMuted(true);
      } else if (state.muted) {
        bridge.setMuted(false);
      }
    },
    [bridge, state.muted],
  );

  // Mouse wheel & keyboard volume: updates volume AND shows top OSD indicator
  const stepVolume = useCallback(
    (direction: -1 | 1, fine: boolean) => {
      const stepPct = fine ? 1 : VOLUME_STEP_PERCENT;
      const deltaSlider = direction * (stepPct / 100);
      const result = stepPerceptualVolume(
        state.muted ? 0 : state.volume,
        deltaSlider,
        true,
      );
      setState((prev) => ({
        ...prev,
        volume: result.volume,
        muted: result.slider === 0,
      }));
      bridge.setVolume(result.volume);
      bridge.setMuted(result.slider === 0);
      showOsd(fmt(t.osdVolume, { pct: result.percent }), result.percent);
    },
    [bridge, showOsd, state.muted, state.volume, t.osdVolume],
  );

  const toggleMute = useCallback(() => {
    if (state.muted || state.volume === 0) {
      const restore = sliderToVolume(lastNonZeroSliderRef.current || 0.5, true);
      setState((prev) => ({ ...prev, muted: false, volume: restore }));
      bridge.setMuted(false);
      bridge.setVolume(restore);
      const pct = Math.round(volumeToSlider(restore, true) * 100);
      showOsd(fmt(t.osdSoundOn, { pct }), pct);
    } else {
      setState((prev) => ({ ...prev, muted: true }));
      bridge.setMuted(true);
      showOsd(t.osdMuted, 0);
    }
  }, [bridge, showOsd, state.muted, state.volume, t.osdMuted, t.osdSoundOn]);

  const performSeekBurst = useCallback(
    (side: 'left' | 'right') => {
      const delta = side === 'left' ? -SEEK_STEP_SECONDS : SEEK_STEP_SECONDS;
      lastUserSeekAtRef.current = Date.now();
      bridge.seekBy(delta);

      const prev = activeSeekBurstRef.current;
      const totalSeconds =
        prev && prev.side === side ? prev.totalSeconds + SEEK_STEP_SECONDS : SEEK_STEP_SECONDS;
      const next: SeekBurstState = { side, totalSeconds };
      activeSeekBurstRef.current = next;
      setSeekBurst(next);

      if (seekBurstTimerRef.current !== null) {
        pipWindow.clearTimeout(seekBurstTimerRef.current);
      }
      seekBurstTimerRef.current = pipWindow.setTimeout(() => {
        activeSeekBurstRef.current = null;
        setSeekBurst(null);
      }, SEEK_BURST_RESET_MS);
    },
    [bridge, pipWindow],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      switch (e.key) {
        case ' ':
        case 'k':
        case 'K':
          e.preventDefault();
          bridge.togglePlay();
          revealControls();
          break;
        case 'ArrowLeft':
          e.preventDefault();
          performSeekBurst('left');
          revealControls();
          break;
        case 'ArrowRight':
          e.preventDefault();
          performSeekBurst('right');
          revealControls();
          break;
        case 'j':
        case 'J':
          e.preventDefault();
          lastUserSeekAtRef.current = Date.now();
          bridge.seekBy(-10);
          showOsd('−10s');
          break;
        case 'l':
        case 'L':
          e.preventDefault();
          lastUserSeekAtRef.current = Date.now();
          bridge.seekBy(10);
          showOsd('+10s');
          break;
        case ',':
          e.preventDefault();
          bridge.frameStep(-1);
          showOsd(t.osdFrameBack);
          break;
        case '.':
          e.preventDefault();
          bridge.frameStep(1);
          showOsd(t.osdFrameForward);
          break;
        case 'ArrowUp':
          e.preventDefault();
          stepVolume(1, e.shiftKey);
          break;
        case 'ArrowDown':
          e.preventDefault();
          stepVolume(-1, e.shiftKey);
          break;
        case 'm':
        case 'M':
          e.preventDefault();
          toggleMute();
          break;
        case 'r':
        case 'R':
          e.preventDefault();
          handleCycleRepeat();
          break;
        case 'c':
        case 'C':
          e.preventDefault();
          toggleSubtitlesAuto();
          break;
        case '<': {
          e.preventDefault();
          const next = Math.max(0.25, Math.round((state.playbackRate - 0.25) * 100) / 100);
          bridge.setPlaybackRate(next);
          showOsd(`${next}×`);
          break;
        }
        case '>': {
          e.preventDefault();
          const next = Math.min(4, Math.round((state.playbackRate + 0.25) * 100) / 100);
          bridge.setPlaybackRate(next);
          showOsd(`${next}×`);
          break;
        }
        case 'Home':
          e.preventDefault();
          bridge.seek(0);
          break;
        case 'End':
          e.preventDefault();
          if (state.duration > 0) bridge.seek(state.duration);
          break;
        case 'Enter':
          if (activeSegment) {
            e.preventDefault();
            skipSegment(activeSegment);
          }
          break;
        case 'Escape':
          if (ccMenuOpen) {
            e.preventDefault();
            setCcMenuOpen(false);
          }
          break;
        default:
          if (e.key >= '0' && e.key <= '9' && state.duration > 0) {
            e.preventDefault();
            const frac = Number(e.key) / 10;
            bridge.seek(state.duration * frac);
            showOsd(`${Math.round(frac * 100)}%`);
          }
          break;
      }
    };

    pipWindow.addEventListener('keydown', onKeyDown);
    return () => pipWindow.removeEventListener('keydown', onKeyDown);
  }, [
    pipWindow,
    bridge,
    activeSegment,
    skipSegment,
    performSeekBurst,
    revealControls,
    stepVolume,
    toggleMute,
    handleCycleRepeat,
    toggleSubtitlesAuto,
    showOsd,
    state.playbackRate,
    state.duration,
    ccMenuOpen,
    t.osdFrameBack,
    t.osdFrameForward,
  ]);

  // Surface gestures (single click play/pause, double-click left/right seek, hold-center 2x)
  const handleSurfacePointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    if (relX < 0.28 || relX > 0.72) return;

    holdTimerRef.current = pipWindow.setTimeout(() => {
      holdTimerRef.current = null;
      preHoldRateRef.current = state.playbackRate;
      suppressNextClickRef.current = true;
      bridge.setPlaybackRate(2);
      showOsd(t.osdSpeed2x);
    }, HOLD_SPEED_MS);
  };

  const cancelHoldBoost = () => {
    if (holdTimerRef.current !== null) {
      pipWindow.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (preHoldRateRef.current !== null) {
      bridge.setPlaybackRate(preHoldRateRef.current);
      preHoldRateRef.current = null;
      showOsd('1×');
    }
  };

  const handleSurfaceClick = (e: MouseEvent) => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const zone: 'left' | 'center' | 'right' =
      relX < 0.3 ? 'left' : relX > 0.7 ? 'right' : 'center';

    const now = Date.now();
    const prev = lastClickRef.current;

    if (
      zone !== 'center' &&
      prev &&
      prev.zone === zone &&
      now - prev.time <= DOUBLE_CLICK_MS
    ) {
      if (singleClickTimerRef.current !== null) {
        pipWindow.clearTimeout(singleClickTimerRef.current);
        singleClickTimerRef.current = null;
      }
      lastClickRef.current = { time: now, zone };
      performSeekBurst(zone);
      return;
    }

    lastClickRef.current = { time: now, zone };
    if (singleClickTimerRef.current !== null) {
      pipWindow.clearTimeout(singleClickTimerRef.current);
    }

    if (zone !== 'center') {
      singleClickTimerRef.current = pipWindow.setTimeout(() => {
        singleClickTimerRef.current = null;
        bridge.togglePlay();
        revealControls();
      }, DOUBLE_CLICK_MS);
    } else {
      bridge.togglePlay();
      revealControls();
    }
  };

  // Timeline scrubbing
  const getTimeFromClientX = (clientX: number): { time: number; pct: number } => {
    const el = timelineRef.current;
    if (!el || state.duration <= 0) return { time: 0, pct: 0 };
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return { time: pct * state.duration, pct: pct * 100 };
  };

  const handleTimelinePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || state.duration <= 0) return;
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    lastUserSeekAtRef.current = Date.now();
    const { time } = getTimeFromClientX(e.clientX);
    setScrubTime(time);
    bridge.seek(time);
  };

  const handleTimelinePointerMove = (e: PointerEvent) => {
    const { time, pct } = getTimeFromClientX(e.clientX);
    setHoverTimeline({ time, leftPct: pct });
    if (isScrubbing) {
      lastUserSeekAtRef.current = Date.now();
      setScrubTime(time);
      bridge.seek(time);
    }
  };

  const handleTimelinePointerUp = (e: PointerEvent) => {
    if (!isScrubbing) return;
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    lastUserSeekAtRef.current = Date.now();
    setIsScrubbing(false);
    scheduleHide();
  };

  // Drag & drop local .ytt files
  const handleDrop = async (e: DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      const xml = await file.text();
      setYttDoc(parseYttXml(xml));
      setSubtitlesVisible(true);
      setSelectedTrackKey('local');
      showOsd(fmt(t.dropSubtitleLoaded, { name: file.name }));
    } catch {
      showOsd(t.dropSubtitleError);
    }
  };

  const progressPct = state.duration > 0 ? (effectiveTime / state.duration) * 100 : 0;
  const bufferedPct = state.duration > 0 ? (state.bufferedEnd / state.duration) * 100 : 0;
  const hoveredSegment =
    hoverTimeline && sbActiveEnabled
      ? findSegmentAtTime(segments, hoverTimeline.time, state.duration)
      : null;

  const isYouTubeSite =
    state.metadata.site === 'youtube' || state.metadata.site === 'ytmusic';
  const showSubtitlesBtn =
    isYouTubeSite || state.captionTracks.length > 0 || Boolean(yttDoc);
  const hasYttCues = Boolean(yttDoc && yttDoc.cues.length > 0);
  const subtitlesActive =
    subtitlesVisible &&
    (hasYttCues ||
      activeTextTrackIdx !== null ||
      Boolean(selectedTrackKey) ||
      state.activeTextTrackCues.length > 0);

  return (
    <div
      class={`pip-stage ${controlsVisible ? 'controls-visible' : ''}`}
      onPointerMove={revealControls}
      onPointerLeave={() => {
        if (!state.paused && !isScrubbing && !ccMenuOpen) {
          setControlsVisible(false);
        }
      }}
      onWheel={(e) => {
        e.preventDefault();
        stepVolume(e.deltaY < 0 ? 1 : -1, e.shiftKey);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={(e) => void handleDrop(e)}
    >
      <NativeYttOverlay
        pipWindow={pipWindow}
        currentTime={effectiveTime}
        videoWidth={state.videoWidth}
        videoHeight={state.videoHeight}
        document={yttDoc}
        visible={subtitlesVisible && hasYttCues}
        fontScale={settings.yttFontScale}
      />

      {subtitlesVisible && !hasYttCues && state.activeTextTrackCues.length > 0 && (
        <div class="pip-native-cue-layer">
          {state.activeTextTrackCues.map((cue, idx) => (
            <div
              key={idx}
              class="pip-native-cue-line"
              style={{ fontSize: `${Math.round(16 * settings.yttFontScale)}px` }}
            >
              {cue}
            </div>
          ))}
        </div>
      )}

      {isDraggingFile && <div class="pip-drop-overlay">{t.dropSubtitleHint}</div>}

      <div
        class="pip-click-surface"
        onPointerDown={handleSurfacePointerDown}
        onPointerUp={cancelHoldBoost}
        onPointerCancel={cancelHoldBoost}
        onClick={handleSurfaceClick}
      />

      {osd && (
        <div class="pip-osd">
          <span>{osd.text}</span>
          {typeof osd.barPercent === 'number' && (
            <div class="pip-osd-bar">
              <div
                class="pip-osd-bar-fill"
                style={{ width: `${Math.max(0, Math.min(100, osd.barPercent))}%` }}
              />
            </div>
          )}
        </div>
      )}

      {seekBurst && (
        <div class={`pip-seek-burst ${seekBurst.side}`}>
          {seekBurst.side === 'left'
            ? `−${seekBurst.totalSeconds}s`
            : `+${seekBurst.totalSeconds}s`}
        </div>
      )}

      {skipToast && (
        <div
          class="pip-sb-skip-toast"
          style={{ borderLeftColor: skipToast.color }}
          onClick={(e) => e.stopPropagation()}
        >
          <SponsorBlockIcon size={12} class="pip-sb-skip-toast-icon" style={{ color: skipToast.color }} />
          <span class="pip-sb-skip-toast-text">
            {fmt(t.osdSkipped, { label: skipToast.label })}
          </span>
          {skipToast.canUndo && (
            <button
              type="button"
              class="pip-sb-skip-toast-undo"
              onClick={() => {
                lastUserSeekAtRef.current = Date.now();
                bridge.seek(skipToast.fromTime);
                setSkipToast(null);
              }}
            >
              ↩
            </button>
          )}
        </div>
      )}

      {(activeSegment || highlightSegment) && (
        <div class="pip-sb-action-bar">
          {highlightSegment && !activeSegment && (
            <button
              type="button"
              class="pip-sb-pill"
              title={t.sbHighlightBtn}
              onClick={() => {
                bridge.seek(highlightSegment.startTime);
                showOsd(t.osdHighlight);
              }}
            >
              <HighlightIcon size={14} />
              <span>{t.sbHighlightBtn}</span>
            </button>
          )}
          {activeSegment && (
            <button
              type="button"
              class="pip-sb-pill"
              onClick={() => skipSegment(activeSegment)}
            >
              <span
                class="pip-tooltip-dot"
                style={{ backgroundColor: getCategoryColor(activeSegment.category) }}
              />
              <span>
                {fmt(t.sbSkipBtn, {
                  label: t.categories[activeSegment.category] ?? activeSegment.category,
                })}
              </span>
            </button>
          )}
        </div>
      )}

      <div class="pip-hud">
        <div class="pip-top-actions">
          <button
            type="button"
            class="pip-btn"
            title={t.returnToTabTooltip}
            onClick={() => bridge.returnToTab()}
          >
            <ReturnToTabIcon size={15} />
          </button>
          <button
            type="button"
            class="pip-btn"
            title={t.closeTooltip}
            onClick={() => bridge.closeWindow()}
          >
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <line x1="6" y1="6" x2="18" y2="18" />
              <line x1="18" y1="6" x2="6" y2="18" />
            </svg>
          </button>
        </div>

        <div class="pip-center-controls">
          <button
            type="button"
            class="pip-center-btn"
            title={fmt(t.seekBackTooltip, { s: SEEK_STEP_SECONDS })}
            onClick={(e) => {
              e.stopPropagation();
              performSeekBurst('left');
            }}
          >
            <SeekBackIcon size={20} />
          </button>

          <button
            type="button"
            class={`pip-center-btn primary ${state.paused ? 'is-paused' : ''}`}
            title={state.paused ? t.playTooltip : t.pauseTooltip}
            onClick={(e) => {
              e.stopPropagation();
              bridge.togglePlay();
            }}
          >
            {state.paused ? <PlayIcon size={22} /> : <PauseIcon size={22} />}
          </button>

          <button
            type="button"
            class="pip-center-btn"
            title={fmt(t.seekForwardTooltip, { s: SEEK_STEP_SECONDS })}
            onClick={(e) => {
              e.stopPropagation();
              performSeekBurst('right');
            }}
          >
            <SeekForwardIcon size={20} />
          </button>
        </div>

        <div class="pip-bottom-bar">
          <div
            ref={timelineRef}
            class={`pip-timeline-wrap ${isScrubbing ? 'scrubbing' : ''}`}
            onPointerDown={handleTimelinePointerDown}
            onPointerMove={handleTimelinePointerMove}
            onPointerUp={handleTimelinePointerUp}
            onPointerLeave={() => {
              if (!isScrubbing) setHoverTimeline(null);
            }}
          >
            {hoverTimeline && (
              <div
                class="pip-timeline-tooltip"
                style={{
                  left: `${Math.max(8, Math.min(92, hoverTimeline.leftPct))}%`,
                }}
              >
                {hoveredSegment && (
                  <span
                    class="pip-tooltip-dot"
                    style={{
                      backgroundColor: getCategoryColor(hoveredSegment.category),
                    }}
                  />
                )}
                <span>{formatTime(hoverTimeline.time)}</span>
                {hoveredSegment && (
                  <span>
                    · {t.categories[hoveredSegment.category] ?? hoveredSegment.category}
                  </span>
                )}
              </div>
            )}

            <div class="pip-timeline-track">
              <div
                class="pip-timeline-buffered"
                style={{ width: `${Math.min(100, bufferedPct)}%` }}
              />
              <div
                class="pip-timeline-progress"
                style={{ width: `${Math.min(100, progressPct)}%` }}
              />

              {sbActiveEnabled &&
                state.duration > 0 &&
                segments.map((seg) => {
                  const startPct = (seg.startTime / state.duration) * 100;
                  const endPct = (seg.endTime / state.duration) * 100;
                  const color = getCategoryColor(seg.category);

                  if (seg.category === 'poi_highlight') {
                    return (
                      <div
                        key={seg.uuid}
                        class="pip-sb-poi"
                        style={{ left: `${startPct}%`, backgroundColor: color }}
                      />
                    );
                  }
                  return (
                    <div
                      key={seg.uuid}
                      class="pip-sb-segment"
                      style={{
                        left: `${startPct}%`,
                        width: `${Math.max(0.5, endPct - startPct)}%`,
                        backgroundColor: color,
                      }}
                    />
                  );
                })}

              <div
                class="pip-timeline-thumb"
                style={{ left: `${Math.min(100, progressPct)}%` }}
              />
            </div>
          </div>

          <div class="pip-controls-row">
            <div class="pip-controls-left">
              <button
                type="button"
                class="pip-btn"
                title={state.paused ? t.playTooltip : t.pauseTooltip}
                onClick={() => bridge.togglePlay()}
              >
                {state.paused ? <PlayIcon size={17} /> : <PauseIcon size={17} />}
              </button>

              <div class={`pip-volume-group ${isAdjustingVolume ? 'adjusting' : ''}`}>
                <button
                  type="button"
                  class="pip-btn"
                  title={t.volumeTooltip}
                  onClick={toggleMute}
                >
                  {state.muted || sliderVol === 0 ? (
                    <VolumeMuteIcon size={16} />
                  ) : sliderVol < 0.5 ? (
                    <VolumeLowIcon size={16} />
                  ) : (
                    <VolumeHighIcon size={16} />
                  )}
                </button>
                <div class="pip-volume-slider-wrap">
                  <input
                    class="pip-volume-slider"
                    type="range"
                    min="0"
                    max="1"
                    step="0.01"
                    value={state.muted ? 0 : sliderVol}
                    onPointerDown={() => setIsAdjustingVolume(true)}
                    onPointerUp={() => setIsAdjustingVolume(false)}
                    onInput={(e) =>
                      applyVolumeSlider(
                        Number((e.currentTarget as HTMLInputElement).value),
                      )
                    }
                  />
                </div>
              </div>

              <span class="pip-time">
                {formatTime(effectiveTime)} / {formatTime(state.duration)}
              </span>
            </div>

            <div class="pip-controls-right">
              <button
                type="button"
                class={`pip-btn ${state.repeatMode !== 'off' ? 'active' : ''}`}
                title={t.repeatTooltip}
                onClick={handleCycleRepeat}
              >
                {state.repeatMode === 'one' ? (
                  <RepeatOneIcon size={16} />
                ) : (
                  <RepeatIcon size={16} />
                )}
              </button>

              {showSubtitlesBtn && (
                <div
                  class="pip-cc-wrap"
                  onPointerEnter={openCcMenu}
                  onPointerLeave={scheduleCloseCcMenu}
                >
                  <button
                    type="button"
                    class={`pip-btn ${subtitlesActive ? 'active' : ''}`}
                    title={t.subtitlesTooltip}
                    onClick={toggleSubtitlesAuto}
                  >
                    <SubtitlesIcon size={16} />
                  </button>

                  {ccMenuOpen && (
                    <div
                      class="pip-cc-menu"
                      onPointerEnter={openCcMenu}
                      onPointerLeave={scheduleCloseCcMenu}
                    >
                      {state.captionTracks.length > 0 ? (
                        <>
                          <button
                            type="button"
                            class={`pip-cc-item ${!subtitlesActive ? 'active' : ''}`}
                            onClick={() => {
                              disableSubtitles(true);
                              setCcMenuOpen(false);
                            }}
                          >
                            {t.off}
                          </button>
                          {state.captionTracks.map((track: CaptionTrackInfo) => {
                            const key = `${track.languageCode}:${track.isAutoGenerated ? 'asr' : 'man'}`;
                            return (
                              <button
                                key={key}
                                type="button"
                                class={`pip-cc-item ${
                                  subtitlesActive && selectedTrackKey === key ? 'active' : ''
                                }`}
                                onClick={() => {
                                  void loadSubtitleFromUrl(track.baseUrl, key, track.name);
                                  setCcMenuOpen(false);
                                }}
                              >
                                {track.name}
                              </button>
                            );
                          })}
                        </>
                      ) : (
                        <div class="pip-cc-empty">{t.noSubtitles}</div>
                      )}

                      <div class="pip-cc-settings">
                        <span class="pip-cc-settings-label">{t.subtitleSize}</span>
                        <div class="pip-cc-scale-group">
                          <button
                            type="button"
                            class="pip-cc-scale-btn"
                            title={t.decreaseFont}
                            onClick={() => adjustSubtitleScale(-0.1)}
                          >
                            −
                          </button>
                          <span class="pip-cc-scale-val">
                            {Math.round(settings.yttFontScale * 100)}%
                          </span>
                          <button
                            type="button"
                            class="pip-cc-scale-btn"
                            title={t.increaseFont}
                            onClick={() => adjustSubtitleScale(0.1)}
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
