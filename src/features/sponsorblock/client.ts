import type { SponsorBlockCategory } from '@/shared/types';
import {
  ALL_SPONSORBLOCK_CATEGORIES,
  type SponsorActionType,
  type SponsorSegment,
} from './types';

const API_BASE = 'https://sponsor.ajay.app/api/skipSegments';
const CACHE_TTL_MS = 10 * 60 * 1000;

interface RawSegment {
  UUID: string;
  category: SponsorBlockCategory;
  actionType: SponsorActionType;
  segment: [number, number];
  videoDuration?: number;
}

interface RawVideoEntry {
  videoID: string;
  segments: RawSegment[];
}

interface CacheEntry {
  segments: SponsorSegment[];
  fetchedAt: number;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<SponsorSegment[]>>();

/**
 * Computes the 4-char lowercase hex SHA-256 prefix for k-anonymity SponsorBlock lookups.
 */
export async function computeHashPrefix(videoId: string): Promise<string> {
  const data = new TextEncoder().encode(videoId);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(digest);
  const hex =
    bytes[0].toString(16).padStart(2, '0') + bytes[1].toString(16).padStart(2, '0');
  return hex;
}

export function parseSponsorBlockResponse(
  entries: RawVideoEntry[],
  videoId: string,
): SponsorSegment[] {
  const matched = entries.find((entry) => entry.videoID === videoId);
  if (!matched || !Array.isArray(matched.segments)) return [];

  return matched.segments
    .filter(
      (seg) =>
        Array.isArray(seg.segment) &&
        seg.segment.length === 2 &&
        Number.isFinite(seg.segment[0]) &&
        Number.isFinite(seg.segment[1]),
    )
    .map((seg) => ({
      uuid: seg.UUID,
      category: seg.category,
      actionType: seg.actionType ?? 'skip',
      startTime: Math.max(0, seg.segment[0]),
      endTime: Math.max(0, seg.segment[1]),
      videoDuration: seg.videoDuration,
    }))
    .sort((a, b) => a.startTime - b.startTime);
}

export type SponsorJsonFetcher = (
  url: string,
) => Promise<{ status: number; data: unknown }>;

export async function fetchSponsorSegments(
  videoId: string,
  fetcher?: SponsorJsonFetcher,
): Promise<SponsorSegment[]> {
  if (!videoId) return [];

  const cached = cache.get(videoId);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.segments;
  }

  const existingRequest = inFlight.get(videoId);
  if (existingRequest) {
    return existingRequest;
  }

  const requestPromise = (async () => {
    try {
      const prefix = await computeHashPrefix(videoId);
      const params = new URLSearchParams({
        categories: JSON.stringify(ALL_SPONSORBLOCK_CATEGORIES),
        actionTypes: JSON.stringify(['skip', 'mute', 'poi']),
      });
      const url = `${API_BASE}/${prefix}?${params.toString()}`;

      let status = 0;
      let rawData: unknown = null;

      if (fetcher) {
        const res = await fetcher(url);
        status = res.status;
        rawData = res.data;
      } else {
        const response = await fetch(url);
        status = response.status;
        if (response.ok) {
          rawData = await response.json();
        }
      }

      if (status === 404) {
        cache.set(videoId, { segments: [], fetchedAt: Date.now() });
        return [];
      }

      if (status < 200 || status >= 300 || !Array.isArray(rawData)) {
        return [];
      }

      const segments = parseSponsorBlockResponse(rawData as RawVideoEntry[], videoId);
      cache.set(videoId, { segments, fetchedAt: Date.now() });
      return segments;
    } catch {
      return [];
    } finally {
      inFlight.delete(videoId);
    }
  })();

  inFlight.set(videoId, requestPromise);
  return requestPromise;
}

export function clearSponsorBlockCache(): void {
  cache.clear();
}
