import { DEFAULT_SETTINGS, type ExtensionSettings } from '@/shared/types';

const PREF_KEY = 'extensions.pip-enhanced.settings';

interface FirefoxPrefsBranch {
  getStringPref(name: string, defaultValue?: string): string;
  setStringPref(name: string, value: string): void;
}

interface FirefoxServices {
  prefs?: FirefoxPrefsBranch;
}

function getPrefs(): FirefoxPrefsBranch | null {
  const g = globalThis as unknown as {
    __pipEnhancedEnv?: { Services?: FirefoxServices };
    Services?: FirefoxServices;
  };
  return g.__pipEnhancedEnv?.Services?.prefs ?? g.Services?.prefs ?? null;
}

export function loadNativeSettings(): ExtensionSettings {
  try {
    const prefs = getPrefs();
    if (!prefs) return { ...DEFAULT_SETTINGS };
    const raw = prefs.getStringPref(PREF_KEY, '');
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ExtensionSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      sponsorBlockColors: {
        ...DEFAULT_SETTINGS.sponsorBlockColors,
        ...(parsed.sponsorBlockColors ?? {}),
      },
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveNativeSettings(next: ExtensionSettings): ExtensionSettings {
  try {
    const prefs = getPrefs();
    prefs?.setStringPref(PREF_KEY, JSON.stringify(next));
  } catch {
    // Ignore pref write errors
  }
  return next;
}
