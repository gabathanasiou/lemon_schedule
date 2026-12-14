import React, { useEffect, useRef, useState } from 'react';
import { useCurrentDocument, useCurrentWindow } from '../lib/popoutTarget';
import { useProject } from '../store';
import { useSaveIndicator } from './SaveIndicator';
import { A11Y_ANNOUNCE_EVENT, announce } from '../lib/a11yAnnounce';

/**
 * One persistent polite live region for the Schedule / Calendar surfaces.
 * Edit / move announcements go through `announce(message, doc)`; once the
 * store settles, the same region reports the save result via `useSaveIndicator`
 * (so the save outcome is not tooltip-only).
 */
export function LiveStatus() {
  const currentDocument = useCurrentDocument();
  const currentWindow = useCurrentWindow();
  const { state, readOnly, canEdit } = useProject();
  const save = useSaveIndicator();
  const [message, setMessage] = useState('');
  const timerRef = useRef<number | null>(null);
  const prevPresentRef = useRef(state.present);
  const pendingSaveRef = useRef(false);

  useEffect(() => {
    if (state.present === prevPresentRef.current) return;
    prevPresentRef.current = state.present;
    if (!readOnly && canEdit) pendingSaveRef.current = true;
  }, [state.present, readOnly, canEdit]);

  useEffect(() => {
    if (!pendingSaveRef.current) return;
    if (save.status === 'saved') {
      pendingSaveRef.current = false;
      announce('Saved.', currentDocument);
    } else if (save.status === 'offline') {
      pendingSaveRef.current = false;
      announce('Offline — changes are not saved.', currentDocument);
    } else if (save.status === 'viewOnly') {
      pendingSaveRef.current = false;
      announce('View only — changes are not saved.', currentDocument);
    }
  }, [save.status, currentDocument]);

  useEffect(() => {
    const onAnnounce = (event: Event) => {
      const text = (event as CustomEvent<{ message?: string }>).detail?.message?.trim();
      if (!text) return;
      setMessage('');
      if (timerRef.current !== null) currentWindow.clearTimeout(timerRef.current);
      timerRef.current = currentWindow.setTimeout(() => setMessage(text), 40);
    };
    currentDocument.addEventListener(A11Y_ANNOUNCE_EVENT, onAnnounce);
    return () => {
      currentDocument.removeEventListener(A11Y_ANNOUNCE_EVENT, onAnnounce);
      if (timerRef.current !== null) currentWindow.clearTimeout(timerRef.current);
    };
  }, [currentDocument, currentWindow]);

  return (
    <span
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-a11y-live=""
      className="sr-only"
    >
      {message}
    </span>
  );
}

export default LiveStatus;
