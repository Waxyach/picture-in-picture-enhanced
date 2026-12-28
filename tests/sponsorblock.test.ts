import { describe, expect, it } from 'vitest';
import {
  computeHashPrefix,
  parseSponsorBlockResponse,
} from '@/features/sponsorblock/client';
import {
  parseSponsorBlockBackup,
  resolveSponsorBlockColor,
} from '@/features/sponsorblock/importer';
import {
  findActiveSegment,
  findHighlightSegment,
  findSegmentAtTime,
  type SponsorSegment,
} from '@/features/sponsorblock/types';

describe('SponsorBlock client & helpers', () => {
  it('computes 4-character lowercase SHA-256 prefix', async () => {
    const prefix = await computeHashPrefix('dQw4w9WgXcQ');
    expect(prefix).toMatch(/^[0-9a-f]{4}$/);
    expect(prefix).toBe('5f6b');
  });

  it('parses and sorts segments for matching videoID only', () => {
    const parsed = parseSponsorBlockResponse(
      [
        {
          videoID: 'otherId',
          segments: [
            { UUID: 'x', category: 'sponsor', actionType: 'skip', segment: [0, 10] },
          ],
        },
        {
          videoID: 'targetId',
          segments: [
            { UUID: 'b', category: 'outro', actionType: 'skip', segment: [100, 120] },
            { UUID: 'a', category: 'sponsor', actionType: 'skip', segment: [15, 45] },
          ],
        },
      ],
      'targetId',
    );

    expect(parsed).toHaveLength(2);
    expect(parsed[0].uuid).toBe('a');
    expect(parsed[1].uuid).toBe('b');
  });

  it('detects active skippable segment and highlight', () => {
    const segments: SponsorSegment[] = [
      {
        uuid: 's1',
        category: 'sponsor',
        actionType: 'skip',
        startTime: 10,
        endTime: 30,
      },
      {
        uuid: 'p1',
        category: 'poi_highlight',
        actionType: 'poi',
        startTime: 60,
        endTime: 60,
      },
    ];

    expect(findActiveSegment(segments, 5)).toBeNull();
    expect(findActiveSegment(segments, 15)?.uuid).toBe('s1');
    expect(findActiveSegment(segments, 29.95)).toBeNull();
    expect(findHighlightSegment(segments)?.uuid).toBe('p1');
    expect(findSegmentAtTime(segments, 60.5, 120)?.uuid).toBe('p1');
  });

  it('imports SponsorBlock JSON backup (categorySelections + barTypes)', () => {
    const backup = JSON.stringify({
      categorySelections: [
        { name: 'sponsor', option: 2 },
        { name: 'selfpromo', option: 1 },
        { name: 'interaction', option: 2 },
        { name: 'poi_highlight', option: 2 },
        { name: 'unknown_cat', option: 2 },
      ],
      barTypes: {
        sponsor: { color: '#11cc22', opacity: '0.7' },
        poi_highlight: { color: '#ff00aa', opacity: '0.8' },
        intro: { color: 'javascript:alert(1)' },
      },
    });

    const res = parseSponsorBlockBackup(backup);
    expect(res.hasCategorySelections).toBe(true);
    expect(res.hasBarTypes).toBe(true);
    expect(res.autoSkip).toEqual(['sponsor', 'interaction']);
    expect(res.colors).toEqual({
      sponsor: '#11cc22',
      poi_highlight: '#ff00aa',
    });
    expect(res.importedAutoSkipCount).toBe(2);
    expect(res.importedColorCount).toBe(2);
  });

  it('resolves category color with page sync priority and fallbacks', () => {
    expect(
      resolveSponsorBlockColor(
        'sponsor',
        { sponsor: '#112233' },
        { sponsor: '#abcdef' },
        true,
      ),
    ).toBe('#abcdef');

    expect(
      resolveSponsorBlockColor(
        'sponsor',
        { sponsor: '#112233' },
        { sponsor: '#abcdef' },
        false,
      ),
    ).toBe('#112233');

    expect(resolveSponsorBlockColor('sponsor', {}, {}, true)).toBe('#00d400');
  });
});
