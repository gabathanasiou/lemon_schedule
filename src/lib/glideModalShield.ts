import { useEffect } from 'react';
import { useCurrentDocument } from './popoutTarget';

/**
 * Mark modal portals `click-outside-ignore` while a Glide cell picker has a
 * picker-launched editor modal open (roadmap 449). Glide's overlay wraps the
 * cell editor in ClickOutsideContainer; clicking inside the modal would
 * otherwise finish/cancel the underlying cell edit. Also covers portals that
 * mount a commit later via MutationObserver, and removes the marker on close.
 */
export function useGlideModalShield(active: boolean): void {
  const currentDocument = useCurrentDocument();
  useEffect(() => {
    if (!active) return;
    const ownerDoc = currentDocument ?? (typeof document !== 'undefined' ? document : null);
    const body = ownerDoc?.body;
    if (!ownerDoc || !body) return;
    const marked: HTMLElement[] = [];
    const mark = () => {
      for (const el of Array.from(ownerDoc.querySelectorAll<HTMLElement>('[data-modal-stack], .ui-modal-overlay'))) {
        if (el.classList.contains('click-outside-ignore')) continue;
        el.classList.add('click-outside-ignore');
        marked.push(el);
      }
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const el of marked) el.classList.remove('click-outside-ignore');
    };
  }, [active, currentDocument]);
}
