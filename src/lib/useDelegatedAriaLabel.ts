import { useEffect, useRef } from 'react';

/**
 * The ui-kit PickerField (used by EntityDropdown / SelectDropdown) does not
 * expose an aria-label prop yet. This stamps the label onto its inner input
 * (and re-applies if the field remounts between read-only/editable faces)
 * without copying the primitive. The host renders it on a `display: contents`
 * wrapper so layout is unchanged.
 */
export function useDelegatedAriaLabel(ariaLabel?: string) {
  const ref = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const apply = () => {
      if (!ariaLabel) return;
      root.querySelectorAll<HTMLElement>('input, textarea, [role="combobox"], button').forEach(el => {
        if (el.getAttribute('aria-label') !== ariaLabel) el.setAttribute('aria-label', ariaLabel);
      });
    };
    apply();
    const ObserverCtor = root.ownerDocument.defaultView?.MutationObserver;
    if (!ObserverCtor) return;
    const observer = new ObserverCtor(apply);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [ariaLabel]);

  return ref;
}
