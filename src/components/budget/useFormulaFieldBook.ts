import React from 'react';
import type { FormulaInputHandle } from '@gabriel/ui-kit';
import { findFormulaFieldInput, ownerDocActiveElement } from './formulaFieldDom';

/** Host-owned formula-book open/close flow for `FormulaField`: capture the
 *  caret, suspend editing while the shared book modal is open, then restore
 *  focus + caret (re-asserting after Radix's focus restore). */
export function useFormulaFieldBook({
  readOnly, wrapperRef, formulaRef, inlineDoneRef, savedCaretRef, setFocused,
}: {
  readOnly?: boolean;
  wrapperRef: React.RefObject<HTMLDivElement | null>;
  formulaRef: React.RefObject<FormulaInputHandle | null>;
  inlineDoneRef: React.RefObject<boolean>;
  savedCaretRef: React.RefObject<number>;
  setFocused: React.Dispatch<React.SetStateAction<boolean>>;
}): {
  bookOpen: boolean;
  bookOpenRef: React.RefObject<boolean>;
  openBook(): void;
  closeBook(): void;
} {
  const [bookOpen, setBookOpen] = React.useState(false);
  const bookOpenRef = React.useRef(false);

  React.useEffect(() => {
    if (!readOnly) return;
    bookOpenRef.current = false;
    setBookOpen(false);
  }, [readOnly]);

  const openBook = () => {
    if (readOnly) return;
    const h = formulaRef.current;
    const sel = h?.getSelection();
    savedCaretRef.current = sel?.start ?? h?.getDraft().length ?? savedCaretRef.current;
    bookOpenRef.current = true;
    setBookOpen(true);
  };

  const closeBook = () => {
    bookOpenRef.current = false;
    setBookOpen(false);
    const position = savedCaretRef.current;
    const restore = () => {
      if (inlineDoneRef.current) return;
      const h = formulaRef.current;
      if (!h) return;
      const at = Math.max(0, Math.min(position, h.getDraft().length));
      h.focusAt(at, at);
      setFocused(true);
    };
    requestAnimationFrame(restore);
    const ownerDoc = wrapperRef.current?.ownerDocument ?? null;
    const win = ownerDoc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    if (!win) return;
    win.setTimeout(() => {
      if (inlineDoneRef.current) return;
      const h = formulaRef.current;
      if (!h) return;
      const el = findFormulaFieldInput(wrapperRef.current);
      if (!el) return;
      if (ownerDocActiveElement(el) !== el) {
        const at = Math.max(0, Math.min(position, h.getDraft().length));
        h.focusAt(at, at);
        setFocused(true);
      }
    }, 0);
  };

  return { bookOpen, bookOpenRef, openBook, closeBook };
}
