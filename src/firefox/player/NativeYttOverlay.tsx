import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { getActiveCues } from '@/features/ytt/parser';
import { hexToRgba, penToCssStyle, windowPosToCssStyle } from '@/features/ytt/styles';
import {
  DEFAULT_PEN,
  DEFAULT_WINDOW_POS,
  DEFAULT_WINDOW_STYLE,
  type YttCue,
  type YttDocument,
  type YttSegment,
} from '@/features/ytt/types';

export interface NativeYttOverlayProps {
  pipWindow: Window;
  currentTime: number;
  videoWidth: number;
  videoHeight: number;
  document: YttDocument | null;
  visible: boolean;
  fontScale: number;
}

interface VideoFrameBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface CueGroup {
  key: string;
  wpId: number;
  wsId: number;
  cues: YttCue[];
}

function computeContainedBox(
  containerW: number,
  containerH: number,
  videoW: number,
  videoH: number,
): VideoFrameBox {
  if (containerW <= 0 || containerH <= 0) {
    return { left: 0, top: 0, width: 0, height: 0 };
  }
  const vw = videoW > 0 ? videoW : 16;
  const vh = videoH > 0 ? videoH : 9;
  const containerRatio = containerW / containerH;
  const videoRatio = vw / vh;

  if (containerRatio > videoRatio) {
    const height = containerH;
    const width = height * videoRatio;
    return { left: (containerW - width) / 2, top: 0, width, height };
  }
  const width = containerW;
  const height = width / videoRatio;
  return { left: 0, top: (containerH - height) / 2, width, height };
}

function getUniformLineBg(cue: YttCue, yttDoc: YttDocument): string | undefined {
  let bg: string | undefined;
  for (const seg of cue.segments) {
    if (!seg.text.trim()) continue;
    const pen = yttDoc.pens.get(seg.penId) ?? DEFAULT_PEN;
    if (pen.bgOpacity <= 0) return undefined;
    const rgba = hexToRgba(pen.bgColor, pen.bgOpacity);
    if (!bg) {
      bg = rgba;
    } else if (bg !== rgba) {
      return undefined;
    }
  }
  return bg;
}

function renderCueSegments(
  cue: YttCue,
  yttDoc: YttDocument,
  currentMs: number,
  baseFontPx: number,
  useLineBg: boolean,
) {
  const nodes: preact.JSX.Element[] = [];
  let i = 0;

  while (i < cue.segments.length) {
    const seg = cue.segments[i];
    const segStart = cue.startMs + seg.offsetMs;
    const isRevealed = currentMs >= segStart;
    const pen = yttDoc.pens.get(seg.penId) ?? DEFAULT_PEN;

    if (pen.rubyRole === 2 && i + 1 < cue.segments.length) {
      const nextSeg: YttSegment = cue.segments[i + 1];
      const nextPen = yttDoc.pens.get(nextSeg.penId) ?? DEFAULT_PEN;
      if (nextPen.rubyRole === 4 || nextPen.rubyRole === 5) {
        const baseStyle = penToCssStyle(pen, baseFontPx, !useLineBg);
        const rtStyle = penToCssStyle(nextPen, baseFontPx * 0.56, false);
        nodes.push(
          <ruby
            key={`ruby-${i}`}
            class={`pip-ytt-ruby ${nextPen.rubyRole === 5 ? 'under' : ''}`}
            style={{
              ...baseStyle,
              opacity: isRevealed ? 1 : 0.25,
            }}
          >
            {seg.text}
            <rt style={rtStyle}>{nextSeg.text}</rt>
          </ruby>,
        );
        i += 2;
        continue;
      }
    }

    const style = penToCssStyle(pen, baseFontPx, !useLineBg);
    nodes.push(
      <span
        key={`seg-${i}`}
        style={{
          ...style,
          opacity: isRevealed ? 1 : 0.25,
        }}
      >
        {seg.text}
      </span>,
    );
    i += 1;
  }

  return nodes;
}

export function NativeYttOverlay({
  pipWindow,
  currentTime,
  videoWidth,
  videoHeight,
  document: yttDoc,
  visible,
  fontScale,
}: NativeYttOverlayProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<VideoFrameBox>({ left: 0, top: 0, width: 0, height: 0 });

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;

    const updateBox = () => {
      const rect = layer.getBoundingClientRect();
      setBox(computeContainedBox(rect.width, rect.height, videoWidth, videoHeight));
    };

    updateBox();
    pipWindow.addEventListener('resize', updateBox);
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(updateBox)
        : null;
    ro?.observe(layer);

    return () => {
      pipWindow.removeEventListener('resize', updateBox);
      ro?.disconnect();
    };
  }, [pipWindow, videoWidth, videoHeight]);

  const currentMs = Math.round(currentTime * 1000);

  const activeGroups = useMemo<CueGroup[]>(() => {
    if (!visible || !yttDoc) return [];
    const active = getActiveCues(yttDoc, currentMs);
    const groups = new Map<string, CueGroup>();

    for (const cue of active) {
      const key = `${cue.wpId}:${cue.wsId}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          wpId: cue.wpId,
          wsId: cue.wsId,
          cues: [],
        };
        groups.set(key, group);
      }
      group.cues.push(cue);
    }

    return Array.from(groups.values());
  }, [visible, yttDoc, currentMs]);

  if (!visible || !yttDoc || activeGroups.length === 0) {
    return <div ref={layerRef} class="pip-subtitle-layer" />;
  }

  const baseFontPx = Math.max(11, Math.min(34, box.height * 0.052 * fontScale));

  return (
    <div ref={layerRef} class="pip-subtitle-layer">
      <div
        class="pip-ytt-frame"
        style={{
          left: `${box.left}px`,
          top: `${box.top}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
        }}
      >
        {activeGroups.map((group) => {
          const wp = yttDoc.windowPositions.get(group.wpId) ?? DEFAULT_WINDOW_POS;
          const ws = yttDoc.windowStyles.get(group.wsId) ?? DEFAULT_WINDOW_STYLE;
          const posStyle = windowPosToCssStyle(wp, ws);

          return (
            <div key={group.key} class="pip-ytt-window" style={posStyle}>
              {group.cues.map((cue, idx) => {
                const uniformBg = getUniformLineBg(cue, yttDoc);
                return (
                  <div
                    key={`${cue.startMs}-${idx}`}
                    class={`pip-ytt-cue-line ${uniformBg ? 'has-bg' : ''}`}
                    style={uniformBg ? { backgroundColor: uniformBg } : undefined}
                  >
                    {renderCueSegments(
                      cue,
                      yttDoc,
                      currentMs,
                      baseFontPx,
                      Boolean(uniformBg),
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
