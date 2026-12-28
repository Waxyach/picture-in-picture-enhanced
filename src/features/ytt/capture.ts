import type { CaptionTrackInfo } from '@/shared/types';

const CHANNEL = 'PIP_ENHANCED_MAIN_HOOK';

type TimedTextListener = (videoId: string, url: string) => void;
type CaptionTracksListener = (videoId: string, tracks: CaptionTrackInfo[]) => void;

const latestUrlByVideoId = new Map<string, string>();
const tracksByVideoId = new Map<string, CaptionTrackInfo[]>();
const listeners = new Set<TimedTextListener>();
const trackListeners = new Set<CaptionTracksListener>();
let initialized = false;

function extractVideoIdFromTimedTextUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return parsed.searchParams.get('v');
  } catch {
    return null;
  }
}

export function normalizeToSrv3Url(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  parsed.searchParams.set('fmt', 'srv3');
  return parsed.toString();
}

export function initTimedTextCapture(): void {
  if (initialized) return;
  initialized = true;

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || !event.data || typeof event.data !== 'object') {
      return;
    }
    const payload = event.data as {
      source?: string;
      type?: string;
      url?: string;
      videoId?: string;
      tracks?: CaptionTrackInfo[];
    };
    if (payload.source !== CHANNEL) return;

    if (payload.type === 'TIMEDTEXT_URL' && payload.url) {
      const videoId = extractVideoIdFromTimedTextUrl(payload.url);
      if (!videoId) return;

      try {
        const srv3Url = normalizeToSrv3Url(payload.url);
        latestUrlByVideoId.set(videoId, srv3Url);
        for (const cb of listeners) {
          cb(videoId, srv3Url);
        }
      } catch {
        // Ignore malformed URLs
      }
      return;
    }

    if (
      payload.type === 'CAPTION_TRACKS' &&
      payload.videoId &&
      Array.isArray(payload.tracks)
    ) {
      tracksByVideoId.set(payload.videoId, payload.tracks);
      for (const cb of trackListeners) {
        cb(payload.videoId, payload.tracks);
      }
    }
  });
}

export function getCapturedTimedTextUrl(videoId: string): string | null {
  return latestUrlByVideoId.get(videoId) ?? null;
}

export function subscribeTimedTextUrl(listener: TimedTextListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCaptionTracks(videoId: string): CaptionTrackInfo[] {
  return tracksByVideoId.get(videoId) ?? [];
}

export function requestCaptionTracks(): void {
  window.postMessage({ source: CHANNEL, type: 'GET_CAPTION_TRACKS' }, '*');
}

export function subscribeCaptionTracks(listener: CaptionTracksListener): () => void {
  trackListeners.add(listener);
  return () => trackListeners.delete(listener);
}
