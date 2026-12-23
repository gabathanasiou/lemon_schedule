import { overlayMorphOptIn } from '../../lib/overlayMotion';

export interface VioletBox { left: number; top: number; width: number; height: number; }

export const PORTRAIT_FLIGHT_MS = 360;
export const PORTRAIT_EASE_IN = 'cubic-bezier(.16, 1, .3, 1)';
export const PORTRAIT_EASE_OUT = 'cubic-bezier(.4, 0, .2, 1)';

/** Viewport box of an element as plain numbers (safe to keep after it unmounts). */
export function violetBox(el: Element | null): VioletBox | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
}

/** Continuity flight is decorative — skip it with reduced motion or the modal-motion opt-out. */
export function violetMotionOn(): boolean {
  return overlayMorphOptIn() && typeof window !== 'undefined'
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Fly a cloned portrait between two boxes (transform-only, fixed overlay).
 *  Returns a cancel function that removes the ghost immediately. */
export function flyVioletPortrait({ from, to, svg, size, easing = PORTRAIT_EASE_IN, onLand }: {
  from: VioletBox; to: VioletBox; svg: SVGElement; size: number; easing?: string; onLand: () => void;
}): () => void {
  const ghostSvg = svg.cloneNode(true) as SVGElement;
  ghostSvg.style.visibility = '';
  ghostSvg.setAttribute('width', String(size));
  ghostSvg.setAttribute('height', String(size));
  const wrap = document.createElement('div');
  wrap.className = 'violet-portrait-flight';
  wrap.setAttribute('aria-hidden', 'true');
  wrap.style.left = `${from.left}px`;
  wrap.style.top = `${from.top}px`;
  wrap.append(ghostSvg);
  if (typeof wrap.animate !== 'function') {
    onLand();
    return () => {};
  }
  document.body.appendChild(wrap);
  const animation = wrap.animate([
    { transform: `translate(0px, 0px) scale(${from.width / size})` },
    { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / size})` },
  ], { duration: PORTRAIT_FLIGHT_MS, easing, fill: 'both' });
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    window.clearTimeout(timer);
    animation.cancel();
    wrap.remove();
    onLand();
  };
  const timer = window.setTimeout(finish, PORTRAIT_FLIGHT_MS);
  return finish;
}
