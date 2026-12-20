import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCurrentDocument } from '../lib/popoutTarget';
import { useProject } from '../store';
import type { ScheduleRow } from '../types';
import { announce } from '../lib/a11yAnnounce';
import { rowLabel } from '../lib/a11yLabels';
import { formatDuration } from '../lib/utils';
import {
  formatScheduleDuration,
  planScheduleDurationEdit,
  staleDurationTargetReason,
  type ScheduleDurationPlan,
  type ScheduleDurationTarget,
} from '../lib/scheduleDurationEdit';
import { ScheduleDurationOverlay, type DurationCommitResult, type DurationEditMovement } from './ScheduleDurationOverlay';

export type ScheduleDurationField = 'estimatedDuration' | 'breakDuration';

export interface ScheduleDurationOpenRequest {
  rowId: string;
  field: ScheduleDurationField;
  ariaLabel: string;
}

export interface ScheduleDurationSession {
  nonce: number;
  anchorRowId: string;
  anchorField: ScheduleDurationField;
  targetField: ScheduleDurationField;
  versionId: string;
  targets: readonly ScheduleDurationTarget[];
  initialRaw: string;
  ariaLabel: string;
  sceneNumber?: string;
  pageCount?: string;
}

interface ScheduleDurationEditContextValue {
  open: (request: ScheduleDurationOpenRequest) => void;
  locked: boolean;
}

const ScheduleDurationEditContext = createContext<ScheduleDurationEditContextValue | null>(null);

export function useScheduleDurationEdit(): ScheduleDurationEditContextValue | null {
  return useContext(ScheduleDurationEditContext);
}

function fieldForRow(row: ScheduleRow): ScheduleDurationField {
  return row.type === 'BREAK' ? 'breakDuration' : 'estimatedDuration';
}

function numericValue(row: ScheduleRow, field: ScheduleDurationField): number {
  const value = Number((row as unknown as Record<string, unknown>)[field]);
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

function triggerSelector(rowId: string, field: ScheduleDurationField): string {
  const safe = rowId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `[data-row-id="${safe}"] [data-duration-anchor="${field}"]`;
}

/**
 * Stripboard duration edit session owner (RM-479). Opening snapshots the
 * selected scene rows (or only the clicked row when it is outside the
 * selection; notes/breaks/daybreaks never join a range). The overlay previews
 * transiently against those snapshots; commit re-validates presence, value
 * stability and permission lock before dispatching ONE atomic batch (one undo
 * entry) and announcing the result. Nothing but elapsed minutes is written.
 */
export function ScheduleDurationEditProvider({
  selectedRowIds,
  onNavigateRow,
  children,
}: {
  selectedRowIds: Set<string>;
  onNavigateRow?: (rowId: string) => void;
  children: React.ReactNode;
}) {
  const { state, dispatch, locked } = useProject();
  const currentDocument = useCurrentDocument();
  const [session, setSession] = useState<ScheduleDurationSession | null>(null);
  const nonceRef = useRef(0);
  const selectedRef = useRef(selectedRowIds);
  selectedRef.current = selectedRowIds;
  const projectRef = useRef(state.present);
  projectRef.current = state.present;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const sessionRef = useRef<ScheduleDurationSession | null>(session);
  sessionRef.current = session;

  const close = useCallback(() => {
    setSession(null);
  }, []);

  const open = useCallback((request: ScheduleDurationOpenRequest) => {
    if (lockedRef.current) return;
    const project = projectRef.current;
    const version = project.versions.find(v => v.id === project.activeVersionId);
    if (!version) return;
    const clicked = version.rows.find(r => r.id === request.rowId);
    if (!clicked || clicked.type === 'DAYBREAK' || clicked.pinned) return;
    const clickedField = fieldForRow(clicked);
    if (clickedField !== request.field) return;
    let targetRows: ScheduleRow[];
    if (clicked.type === 'SCENE' && selectedRef.current.has(clicked.id)) {
      const seen = new Set<string>();
      targetRows = [];
      for (const id of selectedRef.current) {
        const row = version.rows.find(r => r.id === id);
        if (!row || row.type !== 'SCENE' || seen.has(row.id)) continue;
        seen.add(row.id);
        targetRows.push(row);
      }
      if (!seen.has(clicked.id)) targetRows.unshift(clicked);
    } else {
      targetRows = [clicked];
    }
    const field = fieldForRow(clicked);
    // A selected range is scenes only; keep the session homogeneous.
    const targets: ScheduleDurationTarget[] = targetRows.map(row => ({
      key: row.id,
      value: numericValue(row, fieldForRow(row)),
    }));
    const clickedValue = numericValue(clicked, clickedField);
    const scene = clicked.type === 'SCENE'
      ? project.scenes.find(s => s.id === clicked.sceneId) ?? null
      : null;
    setSession({
      nonce: ++nonceRef.current,
      anchorRowId: clicked.id,
      anchorField: clickedField,
      targetField: field,
      versionId: version.id,
      targets,
      initialRaw: formatScheduleDuration(clickedValue),
      ariaLabel: request.ariaLabel,
      sceneNumber: scene?.sceneNumber,
      pageCount: scene?.pageCount,
    });
  }, []);

  const focusAdjacentTrigger = useCallback((current: ScheduleDurationSession, movement: DurationEditMovement) => {
    if (movement === 'stay') return;
    const doc = currentDocument;
    const anchorEl = doc.querySelector<HTMLElement>(triggerSelector(current.anchorRowId, current.anchorField));
    const triggers = Array.from(doc.querySelectorAll<HTMLElement>('[data-schedule-duration-trigger]'));
    if (triggers.length === 0) return;
    const anchorIndex = anchorEl ? triggers.indexOf(anchorEl) : -1;
    const isBackward = movement === 'shift-tab' || movement === 'prev-row';
    const nextIndex = anchorIndex < 0
      ? (isBackward ? triggers.length - 1 : 0)
      : anchorIndex + (isBackward ? -1 : 1);
    const next = triggers[nextIndex];
    const isRowMove = movement === 'prev-row' || movement === 'next-row';
    const target = next ?? (isRowMove ? anchorEl : null);
    if (!target) return;
    if (next && isRowMove) {
      const rowId = next.closest('[data-row-id]')?.getAttribute('data-row-id');
      if (rowId) onNavigateRow?.(rowId);
    }
    queueMicrotask(() => {
      if (!target.isConnected) return;
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      target.focus();
    });
  }, [currentDocument, onNavigateRow]);

  const commit = useCallback((
    current: ScheduleDurationSession,
    plan: ScheduleDurationPlan,
    movement: DurationEditMovement,
  ): DurationCommitResult => {
    if (sessionRef.current?.nonce !== current.nonce) {
      return { ok: false, message: 'This edit is no longer active.' };
    }
    if (lockedRef.current) {
      return { ok: false, message: 'This project can no longer be edited.' };
    }
    const project = projectRef.current;
    const version = project.versions.find(v => v.id === project.activeVersionId);
    if (!version || version.id !== current.versionId) {
      return { ok: false, message: 'The schedule changed while editing.' };
    }
    const currentValues: Record<string, number | undefined> = {};
    for (const target of current.targets) {
      const row = version.rows.find(r => r.id === target.key);
      if (!row || row.type === 'DAYBREAK' || row.pinned) {
        currentValues[target.key] = undefined;
      } else if (fieldForRow(row) !== current.targetField) {
        currentValues[target.key] = undefined;
      } else {
        currentValues[target.key] = numericValue(row, current.targetField);
      }
    }
    const stale = staleDurationTargetReason(current.targets, currentValues);
    if (stale) {
      return { ok: false, message: stale };
    }
    if (!plan.ok) {
      return { ok: false, message: 'Enter a valid duration or adjustment.' };
    }
    const pending = Object.entries(plan.changes);
    if (pending.length === 0) {
      close();
      focusAdjacentTrigger(current, movement);
      return { ok: true };
    }
    if (pending.length > 1) dispatch({ type: 'BATCH_START' });
    for (const [rowId, minutes] of pending) {
      dispatch({
        type: 'UPDATE_ROW',
        payload: {
          versionId: current.versionId,
          rowId,
          updates: { [current.targetField]: minutes },
        },
      });
    }
    if (pending.length > 1) dispatch({ type: 'BATCH_COMMIT' });

    if (pending.length === 1) {
      const [rowId, minutes] = pending[0];
      const row = version.rows.find(r => r.id === rowId);
      if (row) {
        announce(
          `${rowLabel(row, project.scenes)} — Duration set to ${minutes > 0 ? formatDuration(minutes) : 'not set'}.`,
          currentDocument,
        );
      }
    } else {
      announce(`Updated ${pending.length} scene durations.`, currentDocument);
    }
    close();
    focusAdjacentTrigger(current, movement);
    return { ok: true };
  }, [close, currentDocument, dispatch, focusAdjacentTrigger]);

  const contextValue = useMemo<ScheduleDurationEditContextValue>(
    () => ({ open, locked }),
    [open, locked],
  );

  const commitSession = useCallback((
    plan: ScheduleDurationPlan,
    movement: DurationEditMovement,
  ): DurationCommitResult => {
    const current = sessionRef.current;
    if (!current) return { ok: false, message: 'This edit is no longer active.' };
    return commit(current, plan, movement);
  }, [commit]);

  const cancelSession = useCallback(() => {
    close();
  }, [close]);

  return (
    <ScheduleDurationEditContext.Provider value={contextValue}>
      {children}
      {session && createPortal(
        <React.Fragment key={session.nonce}>
          <ScheduleDurationOverlay
            session={session}
            onCommit={commitSession}
            onCancel={cancelSession}
            onDismiss={(movement) => {
              close();
              focusAdjacentTrigger(session, movement);
            }}
          />
        </React.Fragment>,
        currentDocument.body,
      )}
    </ScheduleDurationEditContext.Provider>
  );
}

export default ScheduleDurationEditProvider;
