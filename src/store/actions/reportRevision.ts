import { reviewDailyReport } from '../../lib/dailyReportReview';
import { projectsEqual } from '../../lib/rooms/projectCompare';
import type { DailyReport } from '../../types';
import type { Action, State } from '../reducer';
import type { ApplyChange } from './budget';

export function caseReportRevision(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'CONFIRM_DAILY_REPORT' && action.type !== 'CORRECT_DAILY_REPORT') return state;
  const expected = action.payload?.expectedReport;
  if (!expected?.id) return state;
  const reports = state.present.dailyReports ?? [];
  const index = reports.findIndex(r => r.id === expected.id);
  const current = reports[index];
  // A peer can edit the draft without changing its revision number.
  if (!current || !projectsEqual(current, expected)) return state;
  let next: DailyReport;
  if (action.type === 'CONFIRM_DAILY_REPORT') {
    const { confirmedAt, acknowledged } = action.payload;
    if (current.status !== 'draft' || acknowledged !== true || typeof confirmedAt !== 'string'
      || !Number.isFinite(Date.parse(confirmedAt)) || new Date(confirmedAt).toISOString() !== confirmedAt) return state;
    const review = reviewDailyReport(current);
    if (review.blocking.length) return state;
    const { correctionReason, ...confirmedDraft } = current;
    next = {
      ...confirmedDraft, status: 'confirmed',
      confirmation: { confirmedAt, review, ...(correctionReason && { reason: correctionReason }) },
    };
    delete next.correctionReason;
  } else {
    const { reason } = action.payload;
    if (current.status !== 'confirmed' || !current.confirmation || typeof reason !== 'string' || !reason.trim()) return state;
    const { history = [], ...previous } = current;
    const { confirmation, ...draft } = previous;
    next = {
      ...draft, status: 'draft', revision: current.revision + 1,
      correctionReason: reason.trim(), history: [...history, previous],
    };
  }
  const dailyReports = reports.slice();
  dailyReports[index] = next;
  // Undo restores whole project snapshots. A confirmation boundary must not
  // restore a mutable draft, even when a caller wrapped the action in a batch.
  const changed = applyChange({ ...state.present, dailyReports });
  return {
    ...changed, past: [], future: [],
    ...(changed._batchDepth > 0 && { _batchBase: changed.present }),
  };
}
