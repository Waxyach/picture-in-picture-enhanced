export interface YttPen {
  id: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  fgColor: string;
  fgOpacity: number; // 0..1
  bgColor: string;
  bgOpacity: number; // 0..1
  edgeColor: string;
  edgeType: 0 | 1 | 2 | 3 | 4;
  fontStyle: number; // 0..7
  fontSizePercent: number; // 100 = 1x
  offset: 0 | 1 | 2; // 0=sub, 1=normal, 2=super
  rubyRole: 0 | 1 | 2 | 3 | 4 | 5;
}

export interface YttWindowStyle {
  id: number;
  justify: 'left' | 'right' | 'center';
  vertical: 'horizontal' | 'vertical-rl' | 'vertical-lr';
}

export interface YttWindowPos {
  id: number;
  anchorPoint: number; // 0..8
  ah: number; // 0..100 horizontal %
  av: number; // 0..100 vertical %
}

export interface YttSegment {
  text: string;
  offsetMs: number; // relative to cue.startMs (karaoke timing)
  penId: number;
}

export interface YttRubyGroup {
  kind: 'ruby';
  base: YttSegment[];
  annotation: YttSegment[];
  position: 'over' | 'under';
}

export interface YttTextToken {
  kind: 'text';
  segment: YttSegment;
}

export type YttRenderToken = YttTextToken | YttRubyGroup;

export interface YttCue {
  id: string;
  startMs: number;
  endMs: number;
  wpId: number;
  wsId: number;
  defaultPenId: number;
  segments: YttSegment[];
  tokens: YttRenderToken[];
}

export interface YttDocument {
  pens: Map<number, YttPen>;
  windowStyles: Map<number, YttWindowStyle>;
  windowPositions: Map<number, YttWindowPos>;
  cues: YttCue[];
}

export const DEFAULT_PEN: YttPen = {
  id: 0,
  bold: false,
  italic: false,
  underline: false,
  fgColor: '#FFFFFF',
  fgOpacity: 1,
  bgColor: '#080808',
  bgOpacity: 0.75,
  edgeColor: '#000000',
  edgeType: 0,
  fontStyle: 4,
  fontSizePercent: 100,
  offset: 1,
  rubyRole: 0,
};

export const DEFAULT_WINDOW_STYLE: YttWindowStyle = {
  id: 0,
  justify: 'center',
  vertical: 'horizontal',
};

export const DEFAULT_WINDOW_POS: YttWindowPos = {
  id: 0,
  anchorPoint: 7, // bottom-center
  ah: 50,
  av: 94,
};
