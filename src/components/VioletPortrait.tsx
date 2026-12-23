import { useMemo, type CSSProperties } from 'react';

export type VioletPortraitState = 'idle' | 'thinking';

const SWAY_MS = 4000;
const THINK_MS = 800;

export default function VioletPortrait({ size = 30, state = 'idle' }: {
  size?: number;
  state?: VioletPortraitState;
}) {
  // Absolute-clock animation phases keep every portrait (toolbar, header, hero,
  // reply avatars) swaying/blinking in sync even though they mount at different times.
  const phase = useMemo<CSSProperties>(() => {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    return {
      '--v-phase': `-${((now % SWAY_MS) / 1000).toFixed(3)}s`,
      '--v-think-phase': `-${((now % THINK_MS) / 1000).toFixed(3)}s`,
    } as CSSProperties;
  }, []);
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 48 48"
      style={phase}
      className={`violet-portrait shrink-0${state === 'thinking' ? ' is-thinking' : ''}`}
    >
      <circle className="violet-portrait__halo" cx="24" cy="24" r="23" fill="#d9c6ff" />
      <path fill="#482479" d="M6 32C11 24 5 8 22 5c12-2 19 6 19 17q0 7 3 10c-5 11-31 13-38 0Z" />
      <path fill="#ffdbca" d="M13 22q8-1 13-10 3 7 11 9v3c0 8-6 13-12 13s-12-5-12-15Z" />
      <path fill="#9154cd" d="M8 24C7 11 17 2 29 6 24 6 23 20 8 24Z" />
      <g className="violet-portrait__eyes" fill="#381e57">
        <ellipse cx="20" cy="24" rx="1.6" ry="2.3" />
        <ellipse cx="31" cy="24" rx="1.6" ry="2.3" />
      </g>
      <path d="M23 30q3 2.5 6-.5" fill="none" stroke="#943e60" strokeWidth="1.6" strokeLinecap="round" />
      <path fill="#9053dc" d="M12 43q12-13 24 0a23 23 0 0 1-24 0Z" />
    </svg>
  );
}
