import { describe, expect, it } from 'vitest';
import { getActiveCues, parseYttXml } from '@/features/ytt/parser';
import { penToCssStyle, windowPosToCssStyle } from '@/features/ytt/styles';

const SAMPLE_YTT = `<?xml version="1.0" encoding="utf-8"?>
<timedtext format="3">
  <head>
    <pen id="0" />
    <pen id="1" b="1" fc="#FF5500" fo="255" bc="#000000" bo="0" et="3" ec="#112233" sz="120" />
    <pen id="2" rb="1" fc="#FFFFFF" fo="255" bo="0" />
    <pen id="3" rb="2" />
    <pen id="4" rb="4" fc="#FFEE00" fo="255" bo="0" />
    <pen id="5" rb="3" />
    <ws id="0" ju="2" pd="0" />
    <wp id="1" ap="1" ah="50" av="10" />
  </head>
  <body>
    <p t="1000" d="3000" wp="1" ws="0" p="1">
      <s p="1">Hello </s><s t="500" p="1">World</s>
    </p>
    <p t="5000" d="2500" wp="0" ws="0">
      <s p="2">漢字</s><s p="3">(</s><s p="4">かんじ</s><s p="5">)</s>
    </p>
  </body>
</timedtext>`;

describe('YouTube Timed Text (.ytt / srv3) parser', () => {
  it('parses pens, window positions, and karaoke segment offsets', () => {
    const doc = parseYttXml(SAMPLE_YTT);

    const pen1 = doc.pens.get(1);
    expect(pen1?.bold).toBe(true);
    expect(pen1?.fgColor).toBe('#FF5500');
    expect(pen1?.bgOpacity).toBe(0);
    expect(pen1?.edgeType).toBe(3);
    expect(pen1?.fontSizePercent).toBe(120);

    const wp1 = doc.windowPositions.get(1);
    expect(wp1).toEqual({ id: 1, anchorPoint: 1, ah: 50, av: 10 });

    const activeAt1200 = getActiveCues(doc, 1200);
    expect(activeAt1200).toHaveLength(1);
    expect(activeAt1200[0].segments).toHaveLength(2);
    expect(activeAt1200[0].segments[1].offsetMs).toBe(500);
  });

  it('groups ruby/furigana segments into ruby tokens', () => {
    const doc = parseYttXml(SAMPLE_YTT);
    const activeAt5500 = getActiveCues(doc, 5500);
    expect(activeAt5500).toHaveLength(1);

    const [token] = activeAt5500[0].tokens;
    expect(token.kind).toBe('ruby');
    if (token.kind === 'ruby') {
      expect(token.base.map((s) => s.text).join('')).toBe('漢字');
      expect(token.annotation.map((s) => s.text).join('')).toBe('かんじ');
      expect(token.position).toBe('over');
    }
  });

  it('generates CSS styles for outlines and anchor points', () => {
    const doc = parseYttXml(SAMPLE_YTT);
    const css = penToCssStyle(doc.pens.get(1)!, 20);
    expect(css.fontWeight).toBe(700);
    expect(css.backgroundColor).toBe('transparent');
    expect(String(css.textShadow)).toContain('#112233');

    const posCss = windowPosToCssStyle(
      doc.windowPositions.get(1)!,
      doc.windowStyles.get(0)!,
    );
    expect(posCss.transform).toBe('translate(-50%, 0%)');
  });
});
