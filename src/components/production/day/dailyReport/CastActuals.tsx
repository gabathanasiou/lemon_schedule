import type { DailyReport, DailyReportActualFields, DailyReportBaselineElement } from '../../../../types';
import { plannedMealMinutes, resolveMealValue } from '../../../../lib/dailyReport';
import type { ReportPayRow } from '../../../../lib/dailyReportPay';
import { workedCells, type TimeRow } from './ReportTimesGrid';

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
export function buildCastTimeRow(
  element: DailyReportBaselineElement,
  report: DailyReport,
  pay: ReportPayRow | undefined,
  actualOverride?: DailyReportActualFields,
): TimeRow {
  const actual = actualOverride ?? report.actuals?.cast?.[element.key];
  const day = report.actuals?.day;
  const override = actual?.call?.trim() || '';
  const call = override || pay?.start || '';
  const wrap = actual?.wrap?.trim() || day?.wrap?.trim() || '';
  const meal = actual?.lunch ?? day?.lunch;
  const lunch = meal ? resolveMealValue(meal, plannedMealMinutes(report.baseline)).label : '';
  return {
    cells: {
      key: element.key,
      id: element.boardId || element.key,
      name: element.name,
      call,
      wrap,
      lunch,
      ...workedCells(pay),
    },
    target: { scope: 'cast', targetId: element.key, own: actual },
  };
}
