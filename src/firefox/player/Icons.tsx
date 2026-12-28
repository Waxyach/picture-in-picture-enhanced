import type { JSX } from 'preact';

type IconProps = JSX.SVGAttributes<SVGSVGElement> & { size?: number };

const base = (size = 18): JSX.SVGAttributes<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
});

export function PlayIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <polygon points="6 4 20 12 6 20 6 4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function PauseIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
      <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function VolumeHighIcon({ size = 18, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

export function VolumeLowIcon({ size = 18, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
    </svg>
  );
}

export function VolumeMuteIcon({ size = 18, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" stroke="none" />
      <line x1="22" y1="9" x2="16" y2="15" />
      <line x1="16" y1="9" x2="22" y2="15" />
    </svg>
  );
}

export function RepeatIcon({ size = 18, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <polyline points="17 1 21 5 17 9" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </svg>
  );
}

export function RepeatOneIcon({ size = 18, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <polyline points="17 1 21 5 17 9" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <polyline points="7 23 3 19 7 15" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
      <path d="M12.5 9.5v5" strokeWidth="2.2" />
      <path d="M11 10.7l1.5-1.2" strokeWidth="2" />
    </svg>
  );
}

export function SeekBackIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg {...base(size)} strokeWidth={1.85} {...rest}>
      <path d="M3.5 12a8.5 8.5 0 1 0 2.5-6.05L3.5 8.2" />
      <polyline points="3.5 3.8 3.5 8.2 7.9 8.2" />
      <text
        x="12"
        y="15.3"
        text-anchor="middle"
        fill="currentColor"
        stroke="none"
        font-size="8.2"
        font-weight="700"
        font-family="system-ui, -apple-system, sans-serif"
      >
        5
      </text>
    </svg>
  );
}

export function SeekForwardIcon({ size = 20, ...rest }: IconProps) {
  return (
    <svg {...base(size)} strokeWidth={1.85} {...rest}>
      <path d="M20.5 12a8.5 8.5 0 1 1-2.5-6.05L20.5 8.2" />
      <polyline points="20.5 3.8 20.5 8.2 16.1 8.2" />
      <text
        x="12"
        y="15.3"
        text-anchor="middle"
        fill="currentColor"
        stroke="none"
        font-size="8.2"
        font-weight="700"
        font-family="system-ui, -apple-system, sans-serif"
      >
        5
      </text>
    </svg>
  );
}

export function SubtitlesIcon({ size = 18, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <rect x="2" y="5" width="20" height="14" rx="2.5" />
      <path d="M10 10.2a2.2 2.2 0 1 0 0 3.6" />
      <path d="M17.5 10.2a2.2 2.2 0 1 0 0 3.6" />
    </svg>
  );
}

export function HighlightIcon({ size = 16, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <polygon
        points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

export function ReturnToTabIcon({ size = 16, ...rest }: IconProps) {
  return (
    <svg {...base(size)} {...rest}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 14l-5-5" />
      <path d="M10 14V9h5" />
    </svg>
  );
}

/** SponsorBlock-inspired shield with skip/play emblem */
export function SponsorBlockIcon({ size = 16, ...rest }: IconProps) {
  return (
    <svg {...base(size)} strokeWidth={1.8} {...rest}>
      <path d="M12 2.5L4.5 5.6v5.4c0 4.6 3.2 8.8 7.5 10.5 4.3-1.7 7.5-5.9 7.5-10.5V5.6L12 2.5z" />
      <polygon points="10,8.2 15.6,11.6 10,15" fill="currentColor" stroke="none" />
    </svg>
  );
}
