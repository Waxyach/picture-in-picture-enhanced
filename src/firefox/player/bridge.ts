import type {
  CaptionTrackInfo,
  RepeatMode,
  SponsorBlockCategory,
  VideoMetadata,
} from '@/shared/types';

export interface NativeVideoState {
  hasVideo: boolean;
  paused: boolean;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  videoWidth: number;
  videoHeight: number;
  repeatMode: RepeatMode;
  metadata: VideoMetadata;
  captionTracks: CaptionTrackInfo[];
  pageSbColors: Partial<Record<SponsorBlockCategory, string>>;
  timedTextUrl: string | null;
  activeTextTrackCues: string[];
}

export const EMPTY_NATIVE_STATE: NativeVideoState = {
  hasVideo: false,
  paused: true,
  currentTime: 0,
  duration: 0,
  bufferedEnd: 0,
  volume: 1,
  muted: false,
  playbackRate: 1,
  videoWidth: 16,
  videoHeight: 9,
  repeatMode: 'off',
  metadata: {
    site: 'generic',
    videoId: null,
    title: 'Picture-in-Picture',
    url: '',
  },
  captionTracks: [],
  pageSbColors: {},
  timedTextUrl: null,
  activeTextTrackCues: [],
};

interface BrowsingContextLike {
  id: number;
  currentWindowGlobal?: {
    getActor(name: string): MozActorLike;
  };
  getAllBrowsingContextsInSubtree?: () => BrowsingContextLike[];
}

interface MozActorLike {
  browsingContext?: BrowsingContextLike;
  sendAsyncMessage(name: string, data?: unknown): void;
  sendQuery<T = unknown>(name: string, data?: unknown): Promise<T>;
}

interface BrowserTabLike {
  linkedBrowser?: {
    browsingContext?: BrowsingContextLike;
  };
}

interface BrowserWindowLike {
  gBrowser?: {
    selectedBrowser?: {
      browsingContext?: BrowsingContextLike;
    };
    tabs?: Iterable<BrowserTabLike>;
  };
}

interface FirefoxServicesLike {
  wm?: {
    getEnumerator(type: string): Iterable<BrowserWindowLike>;
  };
}

interface FirefoxChromeUtils {
  importESModule<T = Record<string, unknown>>(uri: string): T;
}

interface FirefoxCuLike {
  reportError(msg: unknown): void;
}

interface NativePipWindow extends Window {
  __pipEnhancedEnv?: {
    Services?: FirefoxServicesLike;
    ChromeUtils?: FirefoxChromeUtils;
    Cu?: FirefoxCuLike;
  };
  __pipEnhancedNativeActor?: MozActorLike;
  __pipEnhancedPlayerId?: number;
  actor?: MozActorLike;
  onUnpip?: () => void;
  close(): void;
}

export type NativeMessageListener = (name: string, data: unknown) => void;

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function parseTimestampText(text: string): { currentTime: number; duration: number } | null {
  const parts = text.split('/').map((s) => s.trim());
  if (parts.length !== 2) return null;
  const toSec = (str: string): number => {
    const nums = str.split(':').map((n) => Number(n));
    if (nums.some((n) => !Number.isFinite(n))) return NaN;
    if (nums.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2];
    if (nums.length === 2) return nums[0] * 60 + nums[1];
    return NaN;
  };
  const cur = toSec(parts[0]);
  const dur = toSec(parts[1]);
  if (!Number.isFinite(cur) || !Number.isFinite(dur)) return null;
  return { currentTime: cur, duration: dur };
}

export class FirefoxPipBridge {
  private readonly win: NativePipWindow;
  private pipActor: MozActorLike | null = null;
  private contentActor: MozActorLike | null = null;
  private bcId: number | null = null;
  private registeredListener: NativeMessageListener | null = null;
  private onStateCallbacks = new Set<(state: NativeVideoState) => void>();
  private onTimedTextCallbacks = new Set<(url: string) => void>();
  private fallbackPollTimer: number | null = null;
  private lastKnownState: NativeVideoState = { ...EMPTY_NATIVE_STATE };
  private attachError: string | null = null;
  private loggedAttachFailure = false;

  constructor(win: Window) {
    this.win = win as NativePipWindow;
    this.startNativeDomFallbackSync();
  }

  getDiagnostics(): { connected: boolean; error: string | null } {
    return {
      connected: this.contentActor !== null,
      error: this.attachError,
    };
  }

  private emitState(next: NativeVideoState): void {
    this.lastKnownState = next;
    for (const cb of this.onStateCallbacks) cb(next);
  }

  /**
   * Syncs basic playback state (time, duration, play/pause, mute) directly from
   * Firefox's hidden native #controls / #scrubber DOM as a zero-failure fallback
   * whenever the rich content actor is not yet attached.
   */
  private startNativeDomFallbackSync(): void {
    const poll = () => {
      if (this.contentActor) return;
      const doc = this.win.document;
      if (!doc) return;

      const controls = doc.getElementById('controls');
      const scrubber = doc.getElementById('scrubber') as HTMLInputElement | null;
      const timestamp = doc.getElementById('timestamp');

      let currentTime = this.lastKnownState.currentTime;
      let duration = this.lastKnownState.duration;

      // Firefox's #timestamp displays real "MM:SS / MM:SS", whereas #scrubber is normalized 0..1
      if (timestamp?.textContent) {
        const parsed = parseTimestampText(timestamp.textContent);
        if (parsed && parsed.duration > 0) {
          currentTime = parsed.currentTime;
          duration = parsed.duration;
        }
      }
      if (scrubber) {
        const val = Number(scrubber.value);
        const max = Number(scrubber.max);
        if (Number.isFinite(max) && max > 1 && Number.isFinite(val)) {
          currentTime = val;
          duration = max;
        } else if (duration > 0 && Number.isFinite(val) && max === 1) {
          currentTime = val * duration;
        }
      }

      const playpause = doc.getElementById('playpause');
      const l10nId = playpause?.getAttribute('data-l10n-id') || '';
      const playing = Boolean(
        doc.documentElement?.hasAttribute('playing') ||
          controls?.hasAttribute('playing') ||
          l10nId.includes('pause'),
      );
      const muted = Boolean(
        doc.documentElement?.hasAttribute('muted') ||
          controls?.hasAttribute('muted') ||
          doc.getElementById('audio')?.hasAttribute('muted'),
      );

      if (
        duration > 0 ||
        playing !== !this.lastKnownState.paused ||
        muted !== this.lastKnownState.muted ||
        Math.floor(currentTime) !== Math.floor(this.lastKnownState.currentTime) ||
        Math.abs(currentTime - this.lastKnownState.currentTime) >= 0.25
      ) {
        this.emitState({
          ...this.lastKnownState,
          hasVideo: true,
          paused: !playing,
          muted,
          currentTime,
          duration,
        });
      }
    };

    poll();
    this.fallbackPollTimer = this.win.setInterval(poll, 200);
  }

  private reportError(msg: string, err?: unknown): void {
    const cu =
      this.win.__pipEnhancedEnv?.Cu ??
      (this.win as unknown as { Cu?: FirefoxCuLike }).Cu ??
      (globalThis as unknown as { Cu?: FirefoxCuLike }).Cu;
    const text =
      err !== undefined
        ? `[PiP Enhanced] ${msg}: ${String(err)}`
        : `[PiP Enhanced] ${msg}`;
    if (cu?.reportError) {
      cu.reportError(text);
    } else {
      console.error(text);
    }
  }

  private getChromeUtils(): FirefoxChromeUtils | null {
    return (
      this.win.__pipEnhancedEnv?.ChromeUtils ??
      (this.win as unknown as { ChromeUtils?: FirefoxChromeUtils }).ChromeUtils ??
      (globalThis as unknown as { ChromeUtils?: FirefoxChromeUtils }).ChromeUtils ??
      null
    );
  }

  private getServices(): FirefoxServicesLike | null {
    return (
      this.win.__pipEnhancedEnv?.Services ??
      (this.win as unknown as { Services?: FirefoxServicesLike }).Services ??
      (globalThis as unknown as { Services?: FirefoxServicesLike }).Services ??
      null
    );
  }

  private getRegistry(): {
    registerPlayer(id: number, fn: NativeMessageListener): void;
    unregisterPlayer(id: number, fn: NativeMessageListener): void;
  } | null {
    try {
      const cu = this.getChromeUtils();
      if (!cu) return null;
      const mod = cu.importESModule<{
        PipEnhancedRegistry?: {
          registerPlayer(id: number, fn: NativeMessageListener): void;
          unregisterPlayer(id: number, fn: NativeMessageListener): void;
        };
      }>('resource://pip-enhanced/PipEnhancedParent.sys.mjs');
      return mod.PipEnhancedRegistry ?? null;
    } catch (err) {
      this.reportError('Failed to import PipEnhancedParent.sys.mjs', err);
      return null;
    }
  }

  private findOriginatingBrowsingContexts(): {
    primary: BrowsingContextLike[];
    secondary: BrowsingContextLike[];
  } {
    const primary: BrowsingContextLike[] = [];
    const secondary: BrowsingContextLike[] = [];

    const nativeActor = this.win.__pipEnhancedNativeActor ?? this.win.actor ?? null;
    if (nativeActor?.browsingContext) {
      this.pipActor = nativeActor;
      primary.push(nativeActor.browsingContext);
    }

    try {
      const cu = this.getChromeUtils();
      const services = this.getServices();
      if (cu && services?.wm) {
        let isOrig: ((browser: unknown) => boolean) | undefined;
        try {
          const pipMod = cu.importESModule<{
            PictureInPicture?: {
              isOriginatingBrowser?: (browser: unknown) => boolean;
            };
          }>('resource://gre/modules/PictureInPicture.sys.mjs');
          isOrig = pipMod?.PictureInPicture?.isOriginatingBrowser;
        } catch (err) {
          this.reportError('Failed to import PictureInPicture.sys.mjs', err);
        }

        for (const browserWin of services.wm.getEnumerator('navigator:browser')) {
          const gBrowser = browserWin.gBrowser;
          if (!gBrowser) continue;

          if (gBrowser.selectedBrowser?.browsingContext) {
            if (isOrig?.(gBrowser.selectedBrowser)) {
              primary.push(gBrowser.selectedBrowser.browsingContext);
            } else {
              secondary.push(gBrowser.selectedBrowser.browsingContext);
            }
          }

          if (gBrowser.tabs) {
            for (const tab of gBrowser.tabs) {
              const b = tab.linkedBrowser;
              if (!b?.browsingContext) continue;
              if (isOrig?.(b)) {
                primary.push(b.browsingContext);
              } else {
                secondary.push(b.browsingContext);
              }
            }
          }
        }
      }
    } catch (err) {
      this.reportError('Error enumerating browser windows', err);
    }

    const expand = (roots: BrowsingContextLike[], seen: Set<number>): BrowsingContextLike[] => {
      const out: BrowsingContextLike[] = [];
      for (const root of roots) {
        const subtree = root.getAllBrowsingContextsInSubtree?.() ?? [root];
        for (const bc of subtree) {
          if (!seen.has(bc.id)) {
            seen.add(bc.id);
            out.push(bc);
          }
        }
      }
      return out;
    };

    const seen = new Set<number>();
    return {
      primary: expand(primary, seen),
      secondary: expand(secondary, seen),
    };
  }

  private async probeGroup(
    candidates: BrowsingContextLike[],
  ): Promise<{
    match: { bc: BrowsingContextLike; actor: MozActorLike; snapshot: NativeVideoState } | null;
    lastError: unknown;
  }> {
    let lastError: unknown = null;
    const tasks = candidates.map(async (bc) => {
      const wgp = bc.currentWindowGlobal;
      if (!wgp) return null;
      const actor = wgp.getActor('PipEnhanced');
      const snapshot = await withTimeout(
        actor.sendQuery<NativeVideoState>('PipEnhanced:GetState'),
        450,
      );
      if (!snapshot?.hasVideo) return null;
      return { bc, actor, snapshot };
    });

    const results = await Promise.allSettled(tasks);
    let fallbackMatch: {
      bc: BrowsingContextLike;
      actor: MozActorLike;
      snapshot: NativeVideoState;
    } | null = null;

    for (const r of results) {
      if (r.status === 'rejected') {
        lastError = r.reason;
        continue;
      }
      if (!r.value) continue;
      if (!r.value.snapshot.paused) {
        return { match: r.value, lastError };
      }
      if (!fallbackMatch) fallbackMatch = r.value;
    }
    return { match: fallbackMatch, lastError };
  }

  async attach(): Promise<NativeVideoState | null> {
    if (this.contentActor && this.bcId !== null) {
      try {
        const snap = await withTimeout(
          this.contentActor.sendQuery<NativeVideoState>('PipEnhanced:Attach'),
          500,
        );
        if (snap) this.emitState(snap);
        return snap;
      } catch {
        this.contentActor = null;
        this.bcId = null;
      }
    }

    const { primary, secondary } = this.findOriginatingBrowsingContexts();
    let probe = await this.probeGroup(primary);
    if (!probe.match && secondary.length > 0) {
      probe = await this.probeGroup(secondary);
    }

    if (probe.match) {
      const { bc, actor, snapshot } = probe.match;
      this.contentActor = actor;
      this.bcId = bc.id;
      this.attachError = null;
      this.loggedAttachFailure = false;

      const registry = this.getRegistry();
      if (registry && !this.registeredListener) {
        this.registeredListener = (name: string, data: unknown) => {
          if (name === 'PipEnhanced:State' && data && typeof data === 'object') {
            this.emitState(data as NativeVideoState);
          } else if (
            name === 'PipEnhanced:TimedTextUrl' &&
            data &&
            typeof (data as { url?: unknown }).url === 'string'
          ) {
            const url = (data as { url: string }).url;
            for (const cb of this.onTimedTextCallbacks) cb(url);
          }
        };
        registry.registerPlayer(bc.id, this.registeredListener);
      }

      try {
        const attachedSnapshot = await withTimeout(
          actor.sendQuery<NativeVideoState>('PipEnhanced:Attach'),
          500,
        );
        const finalSnap = attachedSnapshot ?? snapshot;
        this.emitState(finalSnap);
        return finalSnap;
      } catch (err) {
        this.reportError('PipEnhanced:Attach query failed', err);
        this.emitState(snapshot);
        return snapshot;
      }
    }

    this.attachError = probe.lastError
      ? String(probe.lastError)
      : `no video tab matched (primary=${primary.length}, secondary=${secondary.length})`;
    if (!this.loggedAttachFailure) {
      this.loggedAttachFailure = true;
      this.reportError('Could not attach rich content actor', this.attachError);
    }
    return null;
  }

  detach(): void {
    if (this.fallbackPollTimer !== null) {
      this.win.clearInterval(this.fallbackPollTimer);
      this.fallbackPollTimer = null;
    }
    const registry = this.getRegistry();
    if (registry && this.bcId !== null && this.registeredListener) {
      registry.unregisterPlayer(this.bcId, this.registeredListener);
      this.registeredListener = null;
    }
    try {
      this.contentActor?.sendAsyncMessage('PipEnhanced:Detach');
    } catch {
      // Ignore if content actor is already destroyed
    }
  }

  onState(cb: (state: NativeVideoState) => void): () => void {
    this.onStateCallbacks.add(cb);
    return () => this.onStateCallbacks.delete(cb);
  }

  onTimedTextUrl(cb: (url: string) => void): () => void {
    this.onTimedTextCallbacks.add(cb);
    return () => this.onTimedTextCallbacks.delete(cb);
  }

  private send(name: string, data?: unknown): void {
    if (!this.contentActor) {
      void this.attach().then(() => {
        try {
          this.contentActor?.sendAsyncMessage(name, data);
        } catch (err) {
          this.reportError(`Failed to send ${name}`, err);
        }
      });
      return;
    }
    try {
      this.contentActor.sendAsyncMessage(name, data);
    } catch (err) {
      this.reportError(`Failed to send ${name}`, err);
    }
  }

  togglePlay(): void {
    if (!this.contentActor) {
      const btn = this.win.document.getElementById('playpause');
      if (btn) {
        btn.click();
        void this.attach();
        return;
      }
    }
    this.send('PipEnhanced:TogglePlay');
  }

  play(): void {
    this.send('PipEnhanced:Play');
  }

  pause(): void {
    this.send('PipEnhanced:Pause');
  }

  seek(time: number): void {
    if (!this.contentActor) {
      const scrubber = this.win.document.getElementById('scrubber') as HTMLInputElement | null;
      if (scrubber) {
        scrubber.value = String(time);
        scrubber.dispatchEvent(new Event('input', { bubbles: true }));
        scrubber.dispatchEvent(new Event('change', { bubbles: true }));
        void this.attach();
        return;
      }
    }
    this.send('PipEnhanced:Seek', { time });
  }

  seekBy(delta: number): void {
    if (!this.contentActor) {
      const id = delta < 0 ? 'seekBackward' : 'seekForward';
      const btn = this.win.document.getElementById(id);
      if (btn) {
        btn.click();
        void this.attach();
        return;
      }
    }
    this.send('PipEnhanced:SeekBy', { delta });
  }

  frameStep(dir: -1 | 1): void {
    this.send('PipEnhanced:FrameStep', { dir });
  }

  setVolume(volume: number): void {
    this.send('PipEnhanced:SetVolume', { volume });
  }

  setMuted(muted: boolean): void {
    if (!this.contentActor) {
      if (muted !== this.lastKnownState.muted) {
        const btn = this.win.document.getElementById('audio');
        if (btn) {
          btn.click();
          void this.attach();
          return;
        }
      }
      return;
    }
    this.send('PipEnhanced:SetMuted', { muted });
  }

  setPlaybackRate(rate: number): void {
    this.send('PipEnhanced:SetPlaybackRate', { rate });
  }

  async cycleRepeat(): Promise<RepeatMode | null> {
    if (!this.contentActor) await this.attach();
    try {
      const res = await this.contentActor?.sendQuery<{ repeatMode?: RepeatMode }>(
        'PipEnhanced:CycleRepeat',
      );
      return res?.repeatMode ?? null;
    } catch {
      return null;
    }
  }

  selectTextTrack(index: number | null): void {
    this.send('PipEnhanced:SelectTextTrack', { index: index ?? -1 });
  }

  toggleNativeCaptions(langCode?: string | null, kind?: string): void {
    this.send('PipEnhanced:ToggleNativeCaptions', { langCode, kind });
  }

  async fetchSubtitle(url: string): Promise<string | null> {
    if (this.contentActor) {
      try {
        const res = await withTimeout(
          this.contentActor.sendQuery<{ xml?: string | null }>('PipEnhanced:FetchSubtitle', {
            url,
          }),
          4000,
        );
        if (res?.xml && res.xml.trim().length > 0) return res.xml;
      } catch {
        // Fall back to direct fetch
      }
    }
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const text = await res.text();
      return text.trim().length > 0 ? text : null;
    } catch {
      return null;
    }
  }

  async fetchJson(url: string): Promise<{ status: number; data: unknown }> {
    try {
      const cu = this.getChromeUtils();
      if (cu) {
        const mod = cu.importESModule<{
          fetchRemoteJson?: (u: string) => Promise<{ status: number; data: unknown }>;
        }>('resource://pip-enhanced/PipEnhancedParent.sys.mjs');
        if (typeof mod.fetchRemoteJson === 'function') {
          return await mod.fetchRemoteJson(url);
        }
      }
    } catch {
      // Fall back to direct fetch
    }
    try {
      const res = await fetch(url);
      if (res.status === 404) return { status: 404, data: null };
      if (!res.ok) return { status: res.status, data: null };
      return { status: res.status, data: await res.json() };
    } catch {
      return { status: 0, data: null };
    }
  }

  returnToTab(): void {
    try {
      const unpipBtn = this.win.document.getElementById('unpip');
      if (unpipBtn) {
        unpipBtn.click();
        return;
      }
      if (typeof this.win.onUnpip === 'function') {
        this.win.onUnpip();
        return;
      }
      this.pipActor?.sendAsyncMessage('PictureInPicture:FocusTab');
    } catch {
      // Fallback
    }
    this.win.close();
  }

  closeWindow(): void {
    try {
      const closeBtn = this.win.document.getElementById('close');
      if (closeBtn) {
        closeBtn.click();
        return;
      }
    } catch {
      // Fallback
    }
    this.win.close();
  }
}
