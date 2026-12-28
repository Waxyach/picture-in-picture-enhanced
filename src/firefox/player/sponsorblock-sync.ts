import { parseSponsorBlockBackup } from '@/features/sponsorblock/importer';
import type { SponsorBlockCategory } from '@/shared/types';

const SPONSORBLOCK_ADDON_ID = 'sponsorBlocker@ajay.app';

export interface SponsorBlockExtensionPrefs {
  detected: boolean;
  source: 'sync' | 'local' | 'none';
  autoSkip: SponsorBlockCategory[];
  colors: Partial<Record<SponsorBlockCategory, string>>;
  showUndo?: boolean;
  disableSkipping?: boolean;
}

interface ChromeUtilsLike {
  importESModule<T = Record<string, unknown>>(uri: string): T;
}

interface WebExtensionPolicyLike {
  getByID?(id: string): {
    active?: boolean;
    extension?: {
      id: string;
      principal?: unknown;
    };
  } | null;
}

function getEnv(win: Window): {
  ChromeUtils: ChromeUtilsLike | null;
  WebExtensionPolicy: WebExtensionPolicyLike | null;
} {
  const w = win as unknown as {
    __pipEnhancedEnv?: { ChromeUtils?: ChromeUtilsLike };
    ChromeUtils?: ChromeUtilsLike;
    WebExtensionPolicy?: WebExtensionPolicyLike;
  };
  const g = globalThis as unknown as {
    __pipEnhancedEnv?: { ChromeUtils?: ChromeUtilsLike };
    ChromeUtils?: ChromeUtilsLike;
    WebExtensionPolicy?: WebExtensionPolicyLike;
  };
  return {
    ChromeUtils: w.__pipEnhancedEnv?.ChromeUtils ?? w.ChromeUtils ?? g.__pipEnhancedEnv?.ChromeUtils ?? g.ChromeUtils ?? null,
    WebExtensionPolicy: w.WebExtensionPolicy ?? g.WebExtensionPolicy ?? null,
  };
}

function extractPrefsFromRaw(
  raw: Record<string, unknown>,
  source: 'sync' | 'local',
): SponsorBlockExtensionPrefs | null {
  if (!raw || typeof raw !== 'object' || Object.keys(raw).length === 0) {
    return null;
  }

  try {
    const parsed = parseSponsorBlockBackup(JSON.stringify(raw));
    const hasUsefulData = parsed.hasCategorySelections || parsed.hasBarTypes;
    if (!hasUsefulData) return null;

    return {
      detected: true,
      source,
      autoSkip: parsed.hasCategorySelections ? parsed.autoSkip : ['sponsor'],
      colors: parsed.colors,
      showUndo:
        typeof raw.dontShowNotice === 'boolean' ? !raw.dontShowNotice : undefined,
      disableSkipping:
        typeof raw.disableSkipping === 'boolean' ? raw.disableSkipping : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Reads user preferences directly from the installed SponsorBlock Firefox extension
 * (`sponsorBlocker@ajay.app`) via Firefox's privileged ExtensionStorageSync / IDB APIs.
 */
export async function readSponsorBlockExtensionPrefs(
  win: Window,
): Promise<SponsorBlockExtensionPrefs> {
  const empty: SponsorBlockExtensionPrefs = {
    detected: false,
    source: 'none',
    autoSkip: [],
    colors: {},
  };

  const { ChromeUtils, WebExtensionPolicy } = getEnv(win);
  if (!ChromeUtils) return empty;

  const policy = WebExtensionPolicy?.getByID?.(SPONSORBLOCK_ADDON_ID) ?? null;

  // 1. Try Firefox ExtensionStorageSync (SponsorBlock's default storage backend)
  try {
    const syncMod = ChromeUtils.importESModule<{
      extensionStorageSync?: {
        get(ext: { id: string }, keys: null): Promise<Record<string, unknown>>;
      };
    }>('resource://gre/modules/ExtensionStorageSync.sys.mjs');

    const syncData = await syncMod.extensionStorageSync?.get(
      { id: SPONSORBLOCK_ADDON_ID },
      null,
    );
    if (syncData) {
      const parsed = extractPrefsFromRaw(syncData, 'sync');
      if (parsed) return parsed;
    }
  } catch {
    // Sync storage may be empty or unavailable; try IDB local storage below
  }

  // 2. Fallback: ExtensionStorageIDB (storage.local when user disabled Firefox Sync)
  if (policy?.extension?.principal) {
    try {
      const idbMod = ChromeUtils.importESModule<{
        ExtensionStorageIDB?: {
          open(principal: unknown): Promise<{
            get(keys: null): Promise<Record<string, unknown>>;
          }>;
        };
      }>('resource://gre/modules/ExtensionStorageIDB.sys.mjs');

      const conn = await idbMod.ExtensionStorageIDB?.open(policy.extension.principal);
      const localData = await conn?.get(null);
      if (localData) {
        const parsed = extractPrefsFromRaw(localData, 'local');
        if (parsed) return parsed;
      }
    } catch {
      // Ignore IDB errors
    }
  }

  return empty;
}
