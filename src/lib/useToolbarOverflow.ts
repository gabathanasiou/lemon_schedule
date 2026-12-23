import { useLayoutEffect, useRef, useState } from 'react';

/** A portaled action group measures its own PageToolbar, including sibling
 * navigation. Remember the width needed before folding so removing commands
 * cannot immediately trigger expansion. */
export function useToolbarOverflow() {
  const ref = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  useLayoutEffect(() => {
    const group = ref.current;
    const bar = group?.closest<HTMLElement>('[data-chrome-bar="page-toolbar"]');
    const viewport = bar?.parentElement;
    if (!group || !bar || !viewport) return;
    let restoreAt = 0;
    const measure = () => {
      if (!viewport.clientWidth || group.querySelector('[aria-expanded="true"]')) return;
      if (restoreAt) {
        if (viewport.clientWidth < restoreAt) return;
        restoreAt = 0;
        setFolded(false);
      } else if (bar.scrollWidth > viewport.clientWidth + 1) {
        restoreAt = bar.scrollWidth;
        setFolded(true);
      }
    };
    const resize = new ResizeObserver(measure);
    resize.observe(viewport);
    resize.observe(bar);
    const menu = new MutationObserver(measure);
    menu.observe(group, { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
    return () => { resize.disconnect(); menu.disconnect(); };
  }, []);
  return { ref, folded };
}
