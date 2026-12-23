import { useLayoutEffect, useRef, useState } from 'react';

/** A portaled action group measures its own PageToolbar, including sibling
 * navigation. Remember the width needed before folding so removing commands
 * cannot immediately trigger expansion. */
export function useToolbarOverflow<const T extends string>(priority: readonly T[], compact = false) {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(0);
  useLayoutEffect(() => {
    setCount(0);
    if (compact) return;
    const group = ref.current;
    const bar = group?.closest<HTMLElement>('[data-chrome-bar="page-toolbar"]');
    const viewport = bar?.parentElement;
    const win = group?.ownerDocument.defaultView;
    if (!group || !bar || !viewport || !win) return;
    const thresholds: number[] = [];
    let frame = 0;
    const measure = () => {
      if (!viewport.clientWidth || group.querySelector('[aria-expanded="true"]')) return;
      const next = priority[thresholds.length];
      if (bar.scrollWidth > viewport.clientWidth + 1 && next) {
        const focused = group.ownerDocument.activeElement;
        if (group.contains(focused) && focused?.closest('[data-fold]')?.getAttribute('data-fold') === next) {
          group.querySelector<HTMLElement>('[data-toolbar-more]')?.focus({ preventScroll: true });
        }
        thresholds.push(bar.scrollWidth);
      } else if (thresholds.length && viewport.clientWidth >= thresholds[thresholds.length - 1]) {
        thresholds.pop();
      } else {
        return;
      }
      setCount(thresholds.length);
    };
    // Give PageToolbar a chance to dock its labels before removing actions.
    const schedule = () => {
      win.cancelAnimationFrame(frame);
      frame = win.requestAnimationFrame(measure);
    };
    const resize = new win.ResizeObserver(schedule);
    resize.observe(viewport);
    resize.observe(bar);
    resize.observe(group);
    const menu = new win.MutationObserver(schedule);
    menu.observe(group, { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
    return () => { win.cancelAnimationFrame(frame); resize.disconnect(); menu.disconnect(); };
  }, [priority, compact]);
  return { ref, folded: new Set(priority.slice(0, compact ? priority.length : count)) };
}

const managerPriority = ['copy', 'sort', 'view'] as const;
export function useManagerOverflow(narrow = false) {
  return useToolbarOverflow(managerPriority, narrow);
}
