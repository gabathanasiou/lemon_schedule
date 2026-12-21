import { useEffect, useRef, type RefObject } from 'react';

/** Portalled or overlaid surfaces that belong to a Glide interaction rather
 *  than to the page background. Clicks inside them keep the grid selection. */
const OWNED_SURFACE_SELECTOR = [
  '[role="menu"]',
  '[data-radix-menu-content]',
  '[data-radix-popper-content-wrapper]',
  '[data-context-menu]',
  '[data-search-panel]',
  '.click-outside-ignore',
  '[data-glide-overlay-layer]',
  '[role="dialog"]',
  '[data-modal-stack]',
].join(', ');

/** Chrome controls and navigation. Clicking a tab or a toolbar action is a
 *  navigation/action, not a click on the page background: keep selection memory
 *  for a view switch and let the action run normally. */
const INTERACTIVE_SELECTOR = [
  'button',
  'a[href]',
  'input',
  'textarea',
  'select',
  'label',
  '[role="tab"]',
  '[role="button"]',
  '[role="menuitem"]',
  '[role="option"]',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[data-presence-anchor^="nav:"]',
].join(', ');

/** True when a pointer target should not count as an outside-grid click. */
export function isGlideOwnedOutsideTarget(
  target: Element,
  root?: Element | null,
  isOwnedTarget?: (target: Element) => boolean,
): boolean {
  if (root?.contains(target)) return true;
  if (isOwnedTarget?.(target)) return true;
  if (target.closest(OWNED_SURFACE_SELECTOR)) return true;
  return !!target.closest(INTERACTIVE_SELECTOR);
}

export interface GlideOutsideDeselectOptions {
  /** The grid wrapper (or a broader host root that owns its chrome). */
  rootRef: RefObject<HTMLElement | null>;
  /** Owner document — supports popped-out windows. */
  document?: Document | null;
  /** Host-specific owned elements (toolbar portal slot, inspector, …). */
  isOwnedTarget?: (target: Element) => boolean;
  /** True while this grid has an editor/menu open. An outside click then lets
   *  Glide commit or cancel first; we clear only if the overlay actually
   *  closes (invalid input keeps the editor open and the selection intact). */
  overlayOpen?: boolean;
  /** Clear the grid's selection, cache and presence. */
  onClear: () => void;
  enabled?: boolean;
}

/**
 * Roadmap 464 — a genuine primary click on the page background or another grid
 * clears this grid's selection. Selection memory survives tab/view switches;
 * a deliberate outside click replaces the cached selection with the empty one
 * so returning to the view cannot resurrect it. Focus loss, scrolling and
 * drag-out are intentionally ignored.
 */
export function useGlideOutsideDeselect({
  rootRef,
  document: ownerDocument,
  isOwnedTarget,
  overlayOpen = false,
  onClear,
  enabled = true,
}: GlideOutsideDeselectOptions): void {
  const pendingRef = useRef(false);
  const overlayOpenRef = useRef(overlayOpen);
  overlayOpenRef.current = overlayOpen;
  const clearRef = useRef(onClear);
  clearRef.current = onClear;
  const ownedRef = useRef(isOwnedTarget);
  ownedRef.current = isOwnedTarget;

  // An outside pointerdown that started while an editor/menu was open clears
  // once that overlay has finished closing. Invalid drafts keep it open, so
  // the pending clear is never applied over uncommitted input.
  useEffect(() => {
    if (overlayOpen || !pendingRef.current) return;
    pendingRef.current = false;
    clearRef.current();
  }, [overlayOpen]);

  useEffect(() => {
    if (!enabled) return;
    const doc = ownerDocument
      ?? rootRef.current?.ownerDocument
      ?? (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const target = event.target instanceof Element
        ? event.target
        : (event.target as Node | null)?.parentElement ?? null;
      if (!target) return;
      if (isGlideOwnedOutsideTarget(target, rootRef.current, ownedRef.current)) {
        pendingRef.current = false;
        return;
      }
      if (overlayOpenRef.current) {
        pendingRef.current = true;
        return;
      }
      clearRef.current();
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    return () => doc.removeEventListener('pointerdown', onPointerDown, true);
  }, [enabled, ownerDocument, rootRef]);
}
