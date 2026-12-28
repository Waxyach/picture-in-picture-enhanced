import type { SponsorBlockCategory } from '@/shared/types';

export type SponsorActionType = 'skip' | 'mute' | 'full' | 'poi';

export interface SponsorSegment {
  uuid: string;
  category: SponsorBlockCategory;
  actionType: SponsorActionType;
  startTime: number;
  endTime: number;
  videoDuration?: number;
}

export interface CategoryMeta {
  label: string;
  color: string;
  skippable: boolean;
}

export const SPONSORBLOCK_CATEGORIES: Record<SponsorBlockCategory, CategoryMeta> = {
  sponsor: { label: 'Спонсор', color: '#00d400', skippable: true },
  selfpromo: { label: 'Самореклама', color: '#ffff00', skippable: true },
  interaction: { label: 'Интерактив', color: '#cc00ff', skippable: true },
  intro: { label: 'Интро', color: '#00ffff', skippable: true },
  outro: { label: 'Аутро', color: '#0202ed', skippable: true },
  preview: { label: 'Превью', color: '#008fd6', skippable: true },
  music_offtopic: { label: 'Не музыка', color: '#ff9900', skippable: true },
  filler: { label: 'Филлер', color: '#7300ff', skippable: true },
  poi_highlight: { label: 'Главный момент', color: '#ff1684', skippable: false },
};

export const ALL_SPONSORBLOCK_CATEGORIES = Object.keys(
  SPONSORBLOCK_CATEGORIES,
) as SponsorBlockCategory[];

export const SKIPPABLE_CATEGORIES = ALL_SPONSORBLOCK_CATEGORIES.filter(
  (c) => SPONSORBLOCK_CATEGORIES[c].skippable,
);

export function findActiveSegment(
  segments: SponsorSegment[],
  currentTime: number,
): SponsorSegment | null {
  for (const seg of segments) {
    if (seg.actionType === 'poi' || seg.actionType === 'full') continue;
    if (currentTime >= seg.startTime && currentTime < seg.endTime - 0.15) {
      return seg;
    }
  }
  return null;
}

export function findSegmentAtTime(
  segments: SponsorSegment[],
  time: number,
  duration: number,
): SponsorSegment | null {
  const poiTolerance = Math.max(1, duration * 0.012);
  for (const seg of segments) {
    if (seg.actionType === 'poi') {
      if (Math.abs(time - seg.startTime) <= poiTolerance) {
        return seg;
      }
      continue;
    }
    if (time >= seg.startTime && time <= seg.endTime) {
      return seg;
    }
  }
  return null;
}

export function findHighlightSegment(
  segments: SponsorSegment[],
): SponsorSegment | null {
  return (
    segments.find(
      (seg) => seg.category === 'poi_highlight' || seg.actionType === 'poi',
    ) ?? null
  );
}
