import type { DailyReport } from '../types';
import { resolveReportPay, type ReportPayRow } from './dailyReportPay';

/**
 * RM-361 Wave 4 — pure helpers for confirmed report revisions.
 *
 * A confirmed report's reported pay is its frozen confirmation snapshot; it is
 * never recomputed from current actuals, terms or live plan data. A draft
 * correction moves the prior confirmed revision into flat history, so the
 * latest confirmed revision is still discoverable while the correction is open.
 */

function revisionNumber(report: DailyReport): number {
  return typeof report.revision === 'number' && Number.isFinite(report.revision)
    ? report.revision
    : Number.NEGATIVE_INFINITY;
}

/**
 * Latest confirmed revision, including the current report when confirmed and
 * prior confirmed entries in flat history while a draft correction is open.
 * Returns the stored entry itself; callers must not mutate it.
 */
export function latestConfirmedReport(report: DailyReport): DailyReport | undefined {
  const candidates: DailyReport[] = [report];
  if (Array.isArray(report.history)) {
    for (const entry of report.history) {
      if (entry) candidates.push(entry);
    }
  }

  let latest: DailyReport | undefined;
  for (const candidate of candidates) {
    if (candidate.status !== 'confirmed') continue;
    if (!latest || revisionNumber(candidate) > revisionNumber(latest)) {
      latest = candidate;
    }
  }
  return latest;
}

/**
 * Pay rows that should be reported for this revision:
 * - confirmed: frozen `confirmation.review.rows` verbatim (never recomputed;
 *   missing/malformed frozen data yields no reported rows)
 * - otherwise: resolve the current revision with `resolveReportPay`
 */
export function reportedPayRows(report: DailyReport): ReportPayRow[] {
  if (report.status !== 'confirmed') return resolveReportPay(report);

  const rows = report.confirmation?.review?.rows;
  return Array.isArray(rows) ? rows : [];
}
