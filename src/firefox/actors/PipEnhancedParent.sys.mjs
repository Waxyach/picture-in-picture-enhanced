/**
 * Parent-process JSWindowActor for Picture-in-Picture Enhanced.
 * Bridges content-process video/YouTube state directly into Firefox's native
 * chrome://global/content/pictureinpicture/player.xhtml window, and provides
 * CSP-free parent-process JSON fetching (e.g. SponsorBlock API).
 */

const playerListeners = new Map();

export const PipEnhancedRegistry = {
  registerPlayer(browsingContextId, listener) {
    playerListeners.set(browsingContextId, listener);
  },

  unregisterPlayer(browsingContextId, listener) {
    if (playerListeners.get(browsingContextId) === listener) {
      playerListeners.delete(browsingContextId);
    }
  },
};

const ALLOWED_FETCH_HOSTS = new Set(['sponsor.ajay.app']);

export async function fetchRemoteJson(url) {
  try {
    const parsed = new URL(String(url));
    if (parsed.protocol !== 'https:' || !ALLOWED_FETCH_HOSTS.has(parsed.hostname)) {
      return { status: 403, data: null };
    }
    const res = await fetch(parsed.toString());
    if (res.status === 404) {
      return { status: 404, data: null };
    }
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const data = await res.json();
    return { status: res.status, data };
  } catch {
    return { status: 0, data: null };
  }
}

export class PipEnhancedParent extends JSWindowActorParent {
  receiveMessage(message) {
    const bcId = this.browsingContext?.id;
    if (bcId == null) return;
    const listener = playerListeners.get(bcId);
    if (typeof listener === 'function') {
      try {
        listener(message.name, message.data);
      } catch (err) {
        Cu.reportError('[PiP Enhanced] Player listener error: ' + err);
      }
    }
  }
}
