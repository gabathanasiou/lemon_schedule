import type { DailyReport, DailyReportActualFields, DailyReportBaselineElement } from '../../../../types';
import { clockSpanMinutes, resolveMealValue } from '../../../../lib/dailyReport';
import { resolveReportPay } from '../../../../lib/dailyReportPay';
import { formatDuration } from '../../../../lib/utils';
import type { TimeRow } from './ReportTimesGrid';

/**
 * RM-361 Wave 3 — cast timing rows.
 *
 * Paid start comes from the shared report pay resolver: an individual reported
 * start (actuals.cast[key].call) wins; otherwise the captured profile stage
 * (`arrival` for the starter Cast profile). Cast has no day-call fallback, so
 * a missing captured stage stays blank/Not reported rather than borrowing the
 * general call or first call. Finish and break inherit own field → day field
 * only (cast has no department).
 */
export function castPaidStarts(report: DailyReport | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!report) return out;
  for (const row of resolveReportPay(report)) {
    if (!row.key.startsWith('cast:')) continue;
    out.set(row.key, row.start || '');
    if (!row.key.startsWith('cast:removed:')) out.set(row.key.slice('cast:'.length), row.start || '');
  }
  return out;
}

export function buildCastTimeRow(
  element: DailyReportBaselineElement,
  report: DailyReport,
  paidStart: string | undefined,
  actualOverride?: DailyReportActualFields,
): TimeRow {
  const actual = actualOverride ?? report.actuals?.cast?.[element.key];
  const day = report.actuals?.day;
  const override = actual?.call?.trim() || '';
  const call = override || (paidStart || '');
  const wrap = actual?.wrap?.trim() || day?.wrap?.trim() || '';
  const meal = actual?.lunch ?? day?.lunch;
  const lunch = meal ? resolveMealValue(meal, report.baseline.plannedLunchMin).label : '';
  const span = clockSpanMinutes(call, wrap);
  return {
    cells: {
      key: element.key,
      id: element.boardId || element.key,
      name: element.name,
      call,
      wrap,
      lunch,
      span: span == null ? '' : formatDuration(span),
    },
    target: { scope: 'cast', targetId: element.key, own: actual },
  };
}
