import type { JSX } from 'preact';
import type { YttPen, YttWindowPos, YttWindowStyle } from './types';

const FONT_FAMILIES: Record<number, string> = {
  0: "'Roboto', 'Arial', sans-serif",
  1: "'Courier New', Courier, monospace",
  2: "'Times New Roman', Times, serif",
  3: "'Lucida Console', Monaco, monospace",
  4: "'Roboto', 'Arial', sans-serif",
  5: "'Comic Sans MS', cursive, sans-serif",
  6: "'Monotype Corsiva', 'Apple Chancery', cursive",
  7: "'Carrois Gothic SC', 'Roboto', sans-serif",
};

export function hexToRgba(hex: string, opacity: number): string {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16) || 0;
  const g = Number.parseInt(clean.slice(2, 4), 16) || 0;
  const b = Number.parseInt(clean.slice(4, 6), 16) || 0;
  const a = Math.max(0, Math.min(1, opacity));
  return `rgba(${r}, ${g}, ${b}, ${a.toFixed(3)})`;
}

function buildTextShadow(edgeType: YttPen['edgeType'], edgeColor: string): string | undefined {
  switch (edgeType) {
    case 1: // Hard drop shadow
      return `2px 2px 0 ${edgeColor}`;
    case 2: // Raised / bevel
      return `-1px -1px 0 rgba(255,255,255,0.45), 1px 1px 1px ${edgeColor}`;
    case 3: // Uniform outline
      return [
        `-1.5px -1.5px 0 ${edgeColor}`,
        `1.5px -1.5px 0 ${edgeColor}`,
        `-1.5px 1.5px 0 ${edgeColor}`,
        `1.5px 1.5px 0 ${edgeColor}`,
        `0 -1.5px 0 ${edgeColor}`,
        `0 1.5px 0 ${edgeColor}`,
        `-1.5px 0 0 ${edgeColor}`,
        `1.5px 0 0 ${edgeColor}`,
      ].join(', ');
    case 4: // Soft drop shadow
      return `0 0 4px ${edgeColor}, 1px 1px 2px ${edgeColor}`;
    default:
      return undefined;
  }
}

export function penToCssStyle(
  pen: YttPen,
  baseFontPx: number,
  omitBackground = false,
): JSX.CSSProperties {
  const sizePx = Math.max(9, baseFontPx * (pen.fontSizePercent / 100));
  const hasBg = !omitBackground && pen.bgOpacity > 0.005;
  const style: JSX.CSSProperties = {
    color: hexToRgba(pen.fgColor, pen.fgOpacity),
    backgroundColor: hasBg ? hexToRgba(pen.bgColor, pen.bgOpacity) : 'transparent',
    fontFamily: FONT_FAMILIES[pen.fontStyle] ?? FONT_FAMILIES[4],
    fontSize: `${sizePx.toFixed(1)}px`,
    fontWeight: pen.bold ? 700 : 500,
    fontStyle: pen.italic ? 'italic' : 'normal',
    textDecoration: pen.underline ? 'underline' : 'none',
    fontVariant: pen.fontStyle === 7 ? 'small-caps' : 'normal',
    textShadow: buildTextShadow(pen.edgeType, pen.edgeColor),
    verticalAlign: pen.offset === 0 ? 'sub' : pen.offset === 2 ? 'super' : 'baseline',
    padding: hasBg ? '0.04em 0' : undefined,
  };

  if (pen.offset === 0 || pen.offset === 2) {
    style.fontSize = `${(sizePx * 0.72).toFixed(1)}px`;
  }

  return style;
}

export function windowPosToCssStyle(
  wp: YttWindowPos,
  ws: YttWindowStyle,
): JSX.CSSProperties {
  const col = wp.anchorPoint % 3; // 0=left, 1=center, 2=right
  const row = Math.floor(wp.anchorPoint / 3); // 0=top, 1=middle, 2=bottom

  const tx = col === 0 ? '0%' : col === 1 ? '-50%' : '-100%';
  const ty = row === 0 ? '0%' : row === 1 ? '-50%' : '-100%';

  // Keep subtitles comfortably inside the video frame (2%..98%)
  const left = 2 + wp.ah * 0.96;
  const top = 2 + wp.av * 0.96;

  const alignItems =
    ws.justify === 'left'
      ? 'flex-start'
      : ws.justify === 'right'
        ? 'flex-end'
        : 'center';

  return {
    left: `${left.toFixed(2)}%`,
    top: `${top.toFixed(2)}%`,
    transform: `translate(${tx}, ${ty})`,
    textAlign: ws.justify,
    alignItems,
    writingMode: ws.vertical === 'horizontal' ? 'horizontal-tb' : ws.vertical,
  };
}
