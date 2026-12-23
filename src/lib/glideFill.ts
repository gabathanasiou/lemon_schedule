import { useEffect, useRef, useState, type RefObject } from 'react';

/** Fill-height sheets scroll vertically. Allow for the 10px overlay
 * scrollbar and keep two clear pixels beyond the last cell. */
export const GLIDE_SCROLL_GUTTER = 12;

/** Only round the selection where an overflow clip actually meets the canvas.
 * Measure with the container, never during hover or canvas paint. */
function clippedCorners(el: HTMLElement, rect: DOMRect) {
  let left = 0;
  let right = 0;
  for (let parent: HTMLElement | null = el; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.overflowY === 'visible') continue;
    const bl = parseFloat(style.borderBottomLeftRadius);
    const br = parseFloat(style.borderBottomRightRadius);
    if (!bl && !br) continue;
    const bounds = parent.getBoundingClientRect();
    const bottom = bounds.bottom - rect.bottom;
    if (bottom < -1 || bottom > Math.max(bl, br)) continue;
    const x = rect.left - bounds.left;
    const end = bounds.right - rect.right;
    if (x >= -1) left = Math.max(left, bl - Math.max(x, bottom));
    if (end >= -1) right = Math.max(right, br - Math.max(end, bottom));
  }
  return { left, right };
}

/**
 * Measures a glide grid's container so the DataEditor can be given explicit
 * `width`/`height`. glide-data-grid sizes itself to its CONTENT (the summed
 * column widths) when width/height are omitted, so a sparse grid (few columns)
 * shrinks instead of extending across the container. Both the breakdown glide
 * and the GlideGridShell (crew / locations / future DBs) wrap their grid in a
 * full-width flex div and feed this size back to the DataEditor.
 *
 * Pass an existing container ref (e.g. one already used for event handling) to
 * observe it; otherwise the returned `ref` is attached to the wrapper.
 */
export function useGlideFill<T extends HTMLElement>(existingRef?: RefObject<T | null>) {
  const ownRef = useRef<T>(null);
  const ref = existingRef ?? ownRef;
  const [size, setSize] = useState({ width: 0, height: 0, corners: { left: 0, right: 0 } });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = (entries?: ResizeObserverEntry[]) => {
      // Modal transforms change the visual rect without firing ResizeObserver
      // when the animation ends. Size the canvas in untransformed CSS pixels.
      const box = entries?.[0]?.borderBoxSize?.[0];
      const width = box?.inlineSize ?? el.offsetWidth;
      const height = box?.blockSize ?? el.offsetHeight;
      const corners = clippedCorners(el, el.getBoundingClientRect());
      setSize(prev =>
        prev.width === width && prev.height === height && prev.corners.left === corners.left && prev.corners.right === corners.right
          ? prev : { width, height, corners },
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el, { box: 'border-box' });
    return () => ro.disconnect();
  }, [ref]);

  return {
    ref,
    corners: size.corners,
    /** `undefined` until the first measure (pass straight through to DataEditor). */
    width: size.width || undefined,
    height: size.height || undefined,
  };
}
