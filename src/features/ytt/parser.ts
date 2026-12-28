import {
  DEFAULT_PEN,
  DEFAULT_WINDOW_POS,
  DEFAULT_WINDOW_STYLE,
  type YttCue,
  type YttDocument,
  type YttPen,
  type YttRenderToken,
  type YttSegment,
  type YttWindowPos,
  type YttWindowStyle,
} from './types';

function parseIntAttr(el: Element, name: string, fallback: number): number {
  const raw = el.getAttribute(name);
  if (raw === null) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseColorAttr(el: Element, name: string, fallback: string): string {
  const raw = el.getAttribute(name)?.trim();
  if (!raw) return fallback;
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  if (/^[0-9a-fA-F]{6}$/.test(raw)) return `#${raw}`;
  return fallback;
}

function parseOpacityAttr(el: Element, name: string, fallback: number): number {
  const raw = el.getAttribute(name);
  if (raw === null) return fallback;
  const val = Number.parseInt(raw, 10);
  if (!Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(1, val / 255));
}

function parsePen(el: Element): YttPen {
  const id = parseIntAttr(el, 'id', 0);
  const edgeRaw = parseIntAttr(el, 'et', DEFAULT_PEN.edgeType);
  const edgeType = (edgeRaw >= 0 && edgeRaw <= 4 ? edgeRaw : 0) as YttPen['edgeType'];
  const offsetRaw = parseIntAttr(el, 'of', DEFAULT_PEN.offset);
  const offset = (offsetRaw === 0 || offsetRaw === 2 ? offsetRaw : 1) as YttPen['offset'];
  const rubyRaw = parseIntAttr(el, 'rb', 0);
  const rubyRole = (rubyRaw >= 0 && rubyRaw <= 5 ? rubyRaw : 0) as YttPen['rubyRole'];

  return {
    id,
    bold: el.getAttribute('b') === '1',
    italic: el.getAttribute('i') === '1',
    underline: el.getAttribute('u') === '1',
    fgColor: parseColorAttr(el, 'fc', DEFAULT_PEN.fgColor),
    fgOpacity: parseOpacityAttr(el, 'fo', DEFAULT_PEN.fgOpacity),
    bgColor: parseColorAttr(el, 'bc', DEFAULT_PEN.bgColor),
    bgOpacity: parseOpacityAttr(el, 'bo', DEFAULT_PEN.bgOpacity),
    edgeColor: parseColorAttr(el, 'ec', DEFAULT_PEN.edgeColor),
    edgeType,
    fontStyle: parseIntAttr(el, 'fs', DEFAULT_PEN.fontStyle),
    fontSizePercent: Math.max(25, Math.min(400, parseIntAttr(el, 'sz', 100))),
    offset,
    rubyRole,
  };
}

function parseWindowStyle(el: Element): YttWindowStyle {
  const id = parseIntAttr(el, 'id', 0);
  const ju = parseIntAttr(el, 'ju', 2);
  const justify: YttWindowStyle['justify'] =
    ju === 0 ? 'left' : ju === 1 ? 'right' : 'center';

  const pd = parseIntAttr(el, 'pd', 0);
  const vertical: YttWindowStyle['vertical'] =
    pd === 2 ? 'vertical-rl' : pd === 3 ? 'vertical-lr' : 'horizontal';

  return { id, justify, vertical };
}

function parseWindowPos(el: Element): YttWindowPos {
  const id = parseIntAttr(el, 'id', 0);
  const apRaw = parseIntAttr(el, 'ap', DEFAULT_WINDOW_POS.anchorPoint);
  const anchorPoint = apRaw >= 0 && apRaw <= 8 ? apRaw : DEFAULT_WINDOW_POS.anchorPoint;
  const ah = Math.max(0, Math.min(100, parseIntAttr(el, 'ah', DEFAULT_WINDOW_POS.ah)));
  const av = Math.max(0, Math.min(100, parseIntAttr(el, 'av', DEFAULT_WINDOW_POS.av)));
  return { id, anchorPoint, ah, av };
}

/**
 * Groups consecutive ruby segments (rb=1 base, rb=2 '(', rb=4/5 ruby text, rb=3 ')')
 * into structured YttRubyGroup tokens for native <ruby> rendering.
 */
export function buildRenderTokens(
  segments: YttSegment[],
  pens: Map<number, YttPen>,
): YttRenderToken[] {
  const tokens: YttRenderToken[] = [];
  let i = 0;

  while (i < segments.length) {
    const seg = segments[i];
    const pen = pens.get(seg.penId) ?? DEFAULT_PEN;

    if (pen.rubyRole === 1) {
      const base: YttSegment[] = [];
      const annotation: YttSegment[] = [];
      let position: 'over' | 'under' = 'over';

      while (i < segments.length) {
        const curPen = pens.get(segments[i].penId) ?? DEFAULT_PEN;
        if (curPen.rubyRole === 1) {
          base.push(segments[i]);
          i++;
        } else {
          break;
        }
      }

      // Optional opening parenthesis (rb=2)
      if (i < segments.length && (pens.get(segments[i].penId)?.rubyRole ?? 0) === 2) {
        i++;
      }

      // Ruby annotation text (rb=4 over, rb=5 under)
      while (i < segments.length) {
        const curRole = pens.get(segments[i].penId)?.rubyRole ?? 0;
        if (curRole === 4 || curRole === 5) {
          if (curRole === 5) position = 'under';
          annotation.push(segments[i]);
          i++;
        } else {
          break;
        }
      }

      // Optional closing parenthesis (rb=3)
      if (i < segments.length && (pens.get(segments[i].penId)?.rubyRole ?? 0) === 3) {
        i++;
      }

      if (annotation.length > 0) {
        tokens.push({ kind: 'ruby', base, annotation, position });
      } else {
        for (const b of base) {
          tokens.push({ kind: 'text', segment: b });
        }
      }
      continue;
    }

    tokens.push({ kind: 'text', segment: seg });
    i++;
  }

  return tokens;
}

/**
 * Parses YouTube Timed Text (.ytt / srv3) XML — with fallback support for srv1 (<text>).
 */
export function parseYttXml(xmlText: string): YttDocument {
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlText, 'text/xml');

  const pens = new Map<number, YttPen>([[0, DEFAULT_PEN]]);
  const windowStyles = new Map<number, YttWindowStyle>([[0, DEFAULT_WINDOW_STYLE]]);
  const windowPositions = new Map<number, YttWindowPos>([[0, DEFAULT_WINDOW_POS]]);
  const cues: YttCue[] = [];

  for (const penEl of Array.from(xml.getElementsByTagName('pen'))) {
    const pen = parsePen(penEl);
    pens.set(pen.id, pen);
  }

  for (const wsEl of Array.from(xml.getElementsByTagName('ws'))) {
    const ws = parseWindowStyle(wsEl);
    windowStyles.set(ws.id, ws);
  }

  for (const wpEl of Array.from(xml.getElementsByTagName('wp'))) {
    const wp = parseWindowPos(wpEl);
    windowPositions.set(wp.id, wp);
  }

  const pNodes = Array.from(xml.getElementsByTagName('p'));

  if (pNodes.length > 0) {
    pNodes.forEach((pEl, index) => {
      const startMs = parseIntAttr(pEl, 't', 0);
      const durMs = parseIntAttr(pEl, 'd', 0);
      if (durMs <= 0) return;

      const defaultPenId = parseIntAttr(pEl, 'p', 0);
      const wpId = parseIntAttr(pEl, 'wp', parseIntAttr(pEl, 'w', 0));
      const wsId = parseIntAttr(pEl, 'ws', 0);

      const segments: YttSegment[] = [];
      const sNodes = Array.from(pEl.getElementsByTagName('s'));

      if (sNodes.length > 0) {
        for (const sEl of sNodes) {
          const text = sEl.textContent ?? '';
          if (!text) continue;
          const offsetMs = parseIntAttr(sEl, 't', 0);
          const penId = parseIntAttr(sEl, 'p', defaultPenId);
          segments.push({ text, offsetMs, penId });
        }
      } else {
        const text = pEl.textContent ?? '';
        if (text.trim().length > 0) {
          segments.push({ text, offsetMs: 0, penId: defaultPenId });
        }
      }

      if (segments.length === 0) return;

      cues.push({
        id: `cue-${index}-${startMs}`,
        startMs,
        endMs: startMs + durMs,
        wpId,
        wsId,
        defaultPenId,
        segments,
        tokens: buildRenderTokens(segments, pens),
      });
    });
  } else {
    // Fallback for legacy srv1 format (<text start="1.5" dur="3.0">)
    const textNodes = Array.from(xml.getElementsByTagName('text'));
    textNodes.forEach((el, index) => {
      const startSec = Number.parseFloat(el.getAttribute('start') ?? '0');
      const durSec = Number.parseFloat(el.getAttribute('dur') ?? '0');
      const text = el.textContent ?? '';
      if (!Number.isFinite(startSec) || !Number.isFinite(durSec) || durSec <= 0 || !text) {
        return;
      }
      const startMs = Math.round(startSec * 1000);
      const endMs = Math.round((startSec + durSec) * 1000);
      const segment: YttSegment = { text, offsetMs: 0, penId: 0 };
      cues.push({
        id: `srv1-${index}-${startMs}`,
        startMs,
        endMs,
        wpId: 0,
        wsId: 0,
        defaultPenId: 0,
        segments: [segment],
        tokens: [{ kind: 'text', segment }],
      });
    });
  }

  cues.sort((a, b) => a.startMs - b.startMs);

  return {
    pens,
    windowStyles,
    windowPositions,
    cues,
  };
}

export function getActiveCues(doc: YttDocument, timeMs: number): YttCue[] {
  const active: YttCue[] = [];
  for (const cue of doc.cues) {
    if (cue.startMs > timeMs) break;
    if (timeMs >= cue.startMs && timeMs < cue.endMs) {
      active.push(cue);
    }
  }
  return active;
}
