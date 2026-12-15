import type { DailyReport } from '../../types';
import type { Action, State } from '../reducer';
import type { ApplyChange } from './budget';
import { applyDailyReportActual } from '../../lib/dailyReport';

/**
 * RM-361 Daily Production Report store cases (Wave 0 prototype).
 *
 * Both cases are pure and DOM-free so the room worker folds the same reducer.
 * IDs and timestamps arrive in the action payloads from the actor; nothing
 * here calls Date.now()/generateUUID(). Sparse actual writes patch only the
 * targeted scope so concurrent edits to separate people never replace the
 * whole day's actuals.
 */

function withDailyReports(state: State, applyChange: ApplyChange, fn: (list: DailyReport[]) => DailyReport[]): State {
  const list = state.present.dailyReports || [];
  const next = fn(list);
  if (next === list) return state;
  return applyChange({ ...state.present, dailyReports: next });
}

export function caseStartDailyReport(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'START_DAILY_REPORT') return state;
  const report = action.payload?.report;
  if (!report?.id || !report.source || !report.baseline) return state;
  return withDailyReports(state, applyChange, list => {
    const duplicate = list.some(r =>
      r.id === report.id
      || (!!r.source?.governingRowId && !!report.source.governingRowId
        && r.source.governingRowId === report.source.governingRowId
        && r.source.date === report.source.date));
    if (duplicate) return list;
    const started: DailyReport = {
      ...report,
      status: 'draft',
      revision: report.revision || 1,
      actuals: report.actuals || {},
    };
    return [...list, started];
  });
}

export function caseSetDailyReportActual(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_DAILY_REPORT_ACTUAL') return state;
  const { reportId, scope, targetId, field, value } = action.payload || ({} as any);
  if (!reportId || !scope || !field) return state;
  const list = state.present.dailyReports || [];
  const index = list.findIndex(r => r.id === reportId);
  if (index < 0) return state;
  const report = list[index];
  const { actuals, changed } = applyDailyReportActual(report.actuals, scope, targetId, field, value);
  if (!changed) return state;
  const next = list.slice();
  next[index] = { ...report, actuals };
  return applyChange({ ...state.present, dailyReports: next });
}
