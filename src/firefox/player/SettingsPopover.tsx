import { useRef, useState } from 'preact/hooks';
import {
  parseSponsorBlockBackup,
  resolveSponsorBlockColor,
} from '@/features/sponsorblock/importer';
import { SKIPPABLE_CATEGORIES } from '@/features/sponsorblock/types';
import type { ExtensionSettings, SponsorBlockCategory } from '@/shared/types';
import { fmt, type Translations } from './i18n';
import { SponsorBlockIcon } from './Icons';
import type { SponsorBlockExtensionPrefs } from './sponsorblock-sync';

export interface SettingsPopoverProps {
  t: Translations;
  settings: ExtensionSettings;
  sbExtPrefs: SponsorBlockExtensionPrefs;
  segmentCount: number;
  bridgeDiagnostics?: { connected: boolean; error: string | null };
  onChange: (next: ExtensionSettings) => void;
  onRefreshSponsorBlock: () => void;
}

export function SettingsPopover({
  t,
  settings,
  sbExtPrefs,
  segmentCount,
  bridgeDiagnostics,
  onChange,
  onRefreshSponsorBlock,
}: SettingsPopoverProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const update = <K extends keyof ExtensionSettings>(
    key: K,
    value: ExtensionSettings[K],
  ) => {
    onChange({ ...settings, [key]: value });
  };

  const toggleCategory = (category: SponsorBlockCategory) => {
    const exists = settings.sponsorBlockAutoSkip.includes(category);
    const next = exists
      ? settings.sponsorBlockAutoSkip.filter((c) => c !== category)
      : [...settings.sponsorBlockAutoSkip, category];
    update('sponsorBlockAutoSkip', next);
  };

  const handleImport = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    try {
      const parsed = parseSponsorBlockBackup(await file.text());
      const next: ExtensionSettings = {
        ...settings,
        sponsorBlockUseExtensionPrefs: false,
        sponsorBlockAutoSkip: parsed.hasCategorySelections
          ? parsed.autoSkip
          : settings.sponsorBlockAutoSkip,
        sponsorBlockColors:
          parsed.hasBarTypes && parsed.importedColorCount > 0
            ? { ...settings.sponsorBlockColors, ...parsed.colors }
            : settings.sponsorBlockColors,
      };
      onChange(next);
      setFeedback(
        fmt(t.sbImportedFeedback, {
          skip: parsed.importedAutoSkipCount,
          colors: parsed.importedColorCount,
        }),
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : t.sbImportError);
    }
  };

  const usingExtension = sbExtPrefs.detected && settings.sponsorBlockUseExtensionPrefs;
  const displayedAutoSkip = usingExtension
    ? sbExtPrefs.autoSkip
    : settings.sponsorBlockAutoSkip;
  const displayedColors = usingExtension
    ? { ...settings.sponsorBlockColors, ...sbExtPrefs.colors }
    : settings.sponsorBlockColors;

  return (
    <div
      class="pip-settings-popover"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div class="pip-sp-header">
        <span class="pip-sp-title-wrap">
          <SponsorBlockIcon size={15} class="pip-sp-title-icon" />
          <span class="pip-sp-title">{t.sbTitle}</span>
          {settings.sponsorBlockEnabled && (
            <span class={`pip-sp-seg-count ${segmentCount > 0 ? 'has-segs' : ''}`}>
              {segmentCount}
            </span>
          )}
        </span>
        <button
          type="button"
          class="pip-sp-toggle-wrap"
          title={settings.sponsorBlockEnabled ? t.sbDisableTooltip : t.sbEnableTooltip}
          onClick={() => update('sponsorBlockEnabled', !settings.sponsorBlockEnabled)}
        >
          <span class={`pip-sp-switch ${settings.sponsorBlockEnabled ? 'checked' : ''}`} />
        </button>
      </div>

      {settings.sponsorBlockEnabled ? (
        <div class="pip-sp-body">
          {sbExtPrefs.detected ? (
            <div class="pip-sp-sync-box">
              <div
                class="pip-sp-row"
                onClick={() =>
                  update('sponsorBlockUseExtensionPrefs', !settings.sponsorBlockUseExtensionPrefs)
                }
              >
                <span class="pip-sp-label">{t.sbUseExtensionPrefs}</span>
                <span
                  class={`pip-sp-switch ${settings.sponsorBlockUseExtensionPrefs ? 'checked' : ''}`}
                />
              </div>
              {usingExtension && (
                <div class="pip-sp-sync-meta">
                  <span>{fmt(t.sbSynced, { source: sbExtPrefs.source })}</span>
                  <button
                    type="button"
                    class="pip-sp-link-btn"
                    onClick={() => {
                      onRefreshSponsorBlock();
                      setFeedback(t.sbRefreshedFeedback);
                    }}
                  >
                    {t.sbRefresh}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div class="pip-sp-hint">{t.sbNotFoundHint}</div>
          )}

          {!usingExtension && (
            <div
              class="pip-sp-row"
              onClick={() => update('sponsorBlockShowUndo', !settings.sponsorBlockShowUndo)}
            >
              <span class="pip-sp-label">{t.sbShowUndo}</span>
              <span class={`pip-sp-switch ${settings.sponsorBlockShowUndo ? 'checked' : ''}`} />
            </div>
          )}

          <div class="pip-sp-block">
            <div class="pip-sp-section-head">
              <span class="pip-sp-section-label">
                {usingExtension ? t.sbActiveCategoriesExt : t.sbSegmentCategories}
              </span>
              <span class="pip-sp-legend">
                <span class="pip-sp-legend-dot" />
                {t.sbAutoSkipBadge}
              </span>
            </div>
            <div class="pip-sp-cat-grid">
              {SKIPPABLE_CATEGORIES.map((cat) => {
                const active = displayedAutoSkip.includes(cat);
                const color = resolveSponsorBlockColor(cat, displayedColors, {}, false);
                const label = t.categories[cat] ?? cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    disabled={usingExtension}
                    title={`${label} — ${active ? t.sbAutoSkipBadge : t.sbTimelineBadge}`}
                    class={`pip-sp-cat-pill ${active ? 'active' : ''} ${
                      usingExtension ? 'readonly' : ''
                    }`}
                    onClick={() => {
                      if (!usingExtension) toggleCategory(cat);
                    }}
                  >
                    <span class="pip-tooltip-dot" style={{ backgroundColor: color }} />
                    <span class="pip-sp-cat-pill-text">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {!usingExtension && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => void handleImport(e)}
              />
              <div class="pip-sp-actions">
                <button
                  type="button"
                  class="pip-sp-btn"
                  onClick={() => fileRef.current?.click()}
                >
                  {t.sbImportJson}
                </button>
              </div>
            </>
          )}

          {feedback && <div class="pip-sp-feedback">{feedback}</div>}
          {bridgeDiagnostics && !bridgeDiagnostics.connected && bridgeDiagnostics.error && (
            <div class="pip-sp-diag" title={bridgeDiagnostics.error}>
              {fmt(t.sbBridgeDiag, { error: bridgeDiagnostics.error })}
            </div>
          )}
        </div>
      ) : (
        <div class="pip-sp-body">
          <div class="pip-sp-hint">{t.sbDisabledHint}</div>
        </div>
      )}
    </div>
  );
}
