import { useEffect, useRef } from 'react';
import { useProject } from '../store';
import { useDialog } from './Dialog';
import { onlineConflictDiscardCopy } from '../store/onlineConflict';

/**
 * Renders the shared-save conflict discard confirmation requested by the
 * provider (roadmap 383 follow-up). Lives inside ProjectDialogProvider so the
 * provider — mounted above it — can gate project-switching actions on it
 * without a second/different dialog implementation.
 */
export default function OnlineConflictGuardDialog() {
  const { conflictDiscardRequest, resolveOnlineConflictDiscard } = useProject();
  const dialog = useDialog();
  const dialogRef = useRef(dialog);
  dialogRef.current = dialog;
  const resolveRef = useRef(resolveOnlineConflictDiscard);
  resolveRef.current = resolveOnlineConflictDiscard;

  const requestId = conflictDiscardRequest?.id ?? null;
  const reason = conflictDiscardRequest?.reason ?? null;

  useEffect(() => {
    if (requestId == null || reason == null) return;
    const copy = onlineConflictDiscardCopy(reason);
    let cancelled = false;
    void dialogRef.current.confirm({ title: copy.title, message: copy.message, danger: true })
      .then(confirmed => {
        if (!cancelled) resolveRef.current(requestId, confirmed);
      });
    return () => { cancelled = true; };
  }, [requestId, reason]);

  return null;
}
