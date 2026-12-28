import type { SponsorBlockCategory } from '@/shared/types';
import {
  ALL_SPONSORBLOCK_CATEGORIES,
  SKIPPABLE_CATEGORIES,
  SPONSORBLOCK_CATEGORIES,
} from './types';

export interface SponsorBlockImportResult {
  autoSkip: SponsorBlockCategory[];
  colors: Partial<Record<SponsorBlockCategory, string>>;
  hasCategorySelections: boolean;
  hasBarTypes: boolean;
  importedAutoSkipCount: number;
  importedColorCount: number;
}

const VALID_CATEGORY_SET = new Set<string>(ALL_SPONSORBLOCK_CATEGORIES);
const SKIPPABLE_CATEGORY_SET = new Set<string>(SKIPPABLE_CATEGORIES);

// Safe CSS color check (#rgb, #rrggbb, #rrggbbaa, rgb/rgba, hsl/hsla)
const SAFE_COLOR_RE =
  /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*[\d.\s,%\/]+\)|hsla?\(\s*[\d.\s,%\/deg]+\))$/;

export function isValidCssColor(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed.length > 0 && SAFE_COLOR_RE.test(trimmed);
}

/**
 * Parses a SponsorBlock extension JSON backup (categorySelections + barTypes).
 * In SponsorBlock:
 *   categorySelections: Array<{ name: string, option: number }>
 *     option === 2 => AutoSkip
 *   barTypes: Record<string, { color?: string, opacity?: string }>
 */
export function parseSponsorBlockBackup(rawJson: string): SponsorBlockImportResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Файл не является корректным JSON.');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Ожидается JSON-объект настроек SponsorBlock.');
  }

  const record = parsed as Record<string, unknown>;
  const hasCategorySelections = Array.isArray(record.categorySelections);
  const hasBarTypes =
    typeof record.barTypes === 'object' &&
    record.barTypes !== null &&
    !Array.isArray(record.barTypes);

  if (!hasCategorySelections && !hasBarTypes) {
    throw new Error(
      'В файле не найдены разделы categorySelections или barTypes из бэкапа SponsorBlock.',
    );
  }

  const autoSkipSet = new Set<SponsorBlockCategory>();
  if (hasCategorySelections) {
    for (const item of record.categorySelections as unknown[]) {
      if (!item || typeof item !== 'object') continue;
      const entry = item as { name?: unknown; option?: unknown };
      if (
        typeof entry.name === 'string' &&
        SKIPPABLE_CATEGORY_SET.has(entry.name) &&
        entry.option === 2
      ) {
        autoSkipSet.add(entry.name as SponsorBlockCategory);
      }
    }
  }

  const colors: Partial<Record<SponsorBlockCategory, string>> = {};
  if (hasBarTypes) {
    const barTypes = record.barTypes as Record<string, unknown>;
    for (const [key, val] of Object.entries(barTypes)) {
      if (!VALID_CATEGORY_SET.has(key)) continue;
      if (!val || typeof val !== 'object') continue;
      const color = (val as { color?: unknown }).color;
      if (isValidCssColor(color)) {
        colors[key as SponsorBlockCategory] = color.trim();
      }
    }
  }

  const autoSkip = SKIPPABLE_CATEGORIES.filter((cat) => autoSkipSet.has(cat));

  return {
    autoSkip,
    colors,
    hasCategorySelections,
    hasBarTypes,
    importedAutoSkipCount: autoSkip.length,
    importedColorCount: Object.keys(colors).length,
  };
}

/**
 * Reads --sb-category-* CSS custom properties injected by the SponsorBlock extension
 * on YouTube / YouTube Music pages.
 */
export function readPageSponsorBlockColors(
  doc: Document = document,
): Partial<Record<SponsorBlockCategory, string>> {
  const result: Partial<Record<SponsorBlockCategory, string>> = {};
  if (!doc?.documentElement || typeof getComputedStyle !== 'function') {
    return result;
  }

  const rootStyle = getComputedStyle(doc.documentElement);
  const bodyStyle = doc.body ? getComputedStyle(doc.body) : null;

  for (const category of ALL_SPONSORBLOCK_CATEGORIES) {
    const varName = `--sb-category-${category}`;
    const raw =
      rootStyle.getPropertyValue(varName).trim() ||
      bodyStyle?.getPropertyValue(varName).trim() ||
      '';
    if (raw) {
      result[category] = raw;
    }
  }

  return result;
}

export function resolveSponsorBlockColor(
  category: SponsorBlockCategory,
  customColors: Partial<Record<SponsorBlockCategory, string>>,
  pageColors: Partial<Record<SponsorBlockCategory, string>>,
  autoSyncColors: boolean,
): string {
  if (autoSyncColors && pageColors[category]) {
    return pageColors[category]!;
  }
  if (customColors[category]) {
    return customColors[category]!;
  }
  return SPONSORBLOCK_CATEGORIES[category]?.color ?? '#00d400';
}
