import type { DailyReport, DailyReportMealActual } from '../types';
import { resolveWorkedMinutes, type WorkedMinutesIssue } from './dailyReportWorked';
import { resolveReportPay, type ReportPayRow } from './dailyReportPay';
import { resolveReportFinishAndMeal } from './dailyReport';
import { removedCastAssignmentKey, removedReportCast } from './dailyReportRegeneration';
import { resourceKey } from './dailyReportResources';
import { normalizeTime } from './timeUtils';

/**
 * RM-361 Waves 4–6 — pure Daily Report confirmation review.
 *
 * Contradictory times block confirmation. Missing or unverified timing,
 * incomplete resource facts and incomplete pay are surfaced as warnings for
 * explicit review, never as blockers. Missing rates are never treated as zero;
 * the resolved rows stay the canonical `resolveReportPay` output.
 */

const BLOCKING_TIMING_ISSUES: ReadonlyArray<readonly [WorkedMinutesIssue, string]> = [
  ['invalid-start', 'invalid start time'],
  ['invalid-finish', 'invalid finish time'],
  ['meal-conflict', 'meal total conflicts with its start/end interval'],
  ['extra-break-conflict', 'additional break total conflicts with its start/end interval'],
  ['meal-exceeds-shift', 'meal length exceeds the shift'],
  ['extra-break-exceeds-shift', 'additional break length exceeds the shift'],
  ['meal-outside-shift', 'meal interval falls outside the shift'],
  ['extra-break-outside-shift', 'additional break interval falls outside the shift'],
  ['meal-interval-invalid', 'meal interval has invalid times'],
  ['extra-break-interval-invalid', 'additional break interval has invalid times'],
  ['deductions-exceed-shift', 'deductible breaks exceed the shift'],
  ['interruption-exceeds-break', 'meal interruption exceeds the meal length'],
  ['invalid-planned-minutes', 'planned meal minutes are invalid'],
];

const WARNING_TIMING_ISSUES: ReadonlyArray<readonly [WorkedMinutesIssue, string]> = [
  ['missing-start', 'missing start time'],
  ['missing-finish', 'missing finish time'],
  ['unreported-meal', 'meal not reported'],
  ['meal-duration-unknown', 'meal duration unknown'],
  ['meal-unverified', 'meal duration cannot be verified against the shift'],
  ['meal-interval-incomplete', 'meal interval is incomplete'],
  ['extra-break-duration-unknown', 'additional break duration unknown'],
  ['extra-break-unverified', 'additional break cannot be verified against the shift'],
  ['extra-break-interval-incomplete', 'additional break interval is incomplete'],
  ['missed-meal', 'meal missed'],
  ['short-meal', 'meal shorter than planned'],
  ['interrupted-meal', 'meal interrupted'],
];

const TIMING_CODES = new Set<string>([
  ...BLOCKING_TIMING_ISSUES.map(([code]) => code),
  ...WARNING_TIMING_ISSUES.map(([code]) => code),
]);

const TIMING_ISSUE_LABELS = new Map<string, string>([
  ...BLOCKING_TIMING_ISSUES,
  ...WARNING_TIMING_ISSUES,
]);

/** Friendly wording for a timing code stored on a ReportPayRow. */
export function workedIssueLabel(issue: string): string {
  return TIMING_ISSUE_LABELS.get(issue) ?? issue;
}

export interface ReportConfirmation {
  confirmedAt: string;
  reason?: string;
  review: ReturnType<typeof reviewDailyReport>;
}

function rowLabel(row: ReportPayRow): string {
  const name = (row.name || '').trim() || row.key;
  return name;
}

function mealContextForRow(
  report: DailyReport,
  row: ReportPayRow,
): { meal?: DailyReportMealActual; personalMeal: boolean } {
  if (row.key.startsWith('crew:')) {
    const slotId = row.key.slice('crew:'.length);
    const crew = (report.baseline?.crew || []).find(entry => entry.slotId === slotId);
    if (!crew) return { personalMeal: false };
    const assignment = report.actuals?.assignments?.[slotId];
    const resolved = resolveReportFinishAndMeal(report, crew.dept, assignment);
    return {
      meal: resolved.lunch?.meal,
      personalMeal: resolved.lunch?.source === 'assignment',
    };
  }
  if (row.key.startsWith('cast:')) {
    const key = row.key.slice('cast:'.length);
    const actual = report.actuals?.cast?.[key]
      ?? removedReportCast(report).find(entry => removedCastAssignmentKey(entry) === row.key)?.actual;
    const day = report.actuals?.day;
    return {
      meal: actual?.lunch ?? day?.lunch,
      personalMeal: !!actual?.lunch,
    };
  }
  return { personalMeal: false };
}

function hasClock(raw: string | undefined): boolean {
  return typeof raw === 'string' && !!normalizeTime(raw.trim());
}

function resourceReviewWarnings(report: DailyReport, addWarning: (message: string) => void): void {
  for (const resource of report.baseline?.resources || []) {
    const label = `Resource "${resource.name || resource.key}"`;
    const actual = report.actuals?.resources?.[resourceKey(resource.category, resource.key)];

    if (!actual?.status) {
      addWarning(`${label}: resource status not reported`);
      continue;
    }
    if (actual.status !== 'used') continue;

    const plannedKeys = Object.keys(resource.plannedStages || {});
    const actualStages = actual.stages || {};
    const missingStages = plannedKeys.filter(stageKey => !hasClock(actualStages[stageKey]));
    if (missingStages.length > 0) {
      addWarning(`${label}: missing actual timing for ${missingStages.join(', ')}`);
    }
    if (!hasClock(actual.released)) {
      addWarning(`${label}: release time not reported`);
    }
  }
}

export function reviewDailyReport(report: DailyReport): {
  blocking: string[];
  warnings: string[];
  rows: ReportPayRow[];
} {
  const rows = resolveReportPay(report);
  const blocking: string[] = [];
  const warnings: string[] = [];
  const seenBlocking = new Set<string>();
  const seenWarnings = new Set<string>();
  const addBlocking = (message: string) => {
    if (seenBlocking.has(message)) return;
    seenBlocking.add(message);
    blocking.push(message);
  };
  const addWarning = (message: string) => {
    if (seenWarnings.has(message)) return;
    seenWarnings.add(message);
    warnings.push(message);
  };

  for (const row of rows) {
    const label = rowLabel(row);
    const { meal, personalMeal } = mealContextForRow(report, row);
    const strictTiming = resolveWorkedMinutes(
      row.start,
      row.finish,
      meal,
      report.baseline?.plannedLunchMin,
      false,
      personalMeal,
    );
    const timingIssues = new Set<WorkedMinutesIssue>(strictTiming.issues);
    for (const issue of row.issues) {
      if (TIMING_CODES.has(issue)) timingIssues.add(issue as WorkedMinutesIssue);
    }

    for (const [code, reason] of BLOCKING_TIMING_ISSUES) {
      if (timingIssues.has(code)) addBlocking(`${label}: ${reason}`);
    }
    for (const [code, reason] of WARNING_TIMING_ISSUES) {
      if (timingIssues.has(code)) addWarning(`${label}: ${reason}`);
    }

    let hasPayWarning = false;
    for (const issue of row.issues) {
      if (TIMING_CODES.has(issue)) continue;
      if (issue.startsWith('Missing paid stage')) {
        addWarning(`${label}: ${issue}`);
        continue;
      }
      hasPayWarning = true;
      if (issue === 'Missing rate') {
        addWarning(`${label}: pay incomplete — missing rate (not treated as zero)`);
      } else if (issue === 'Pay could not be calculated') {
        addWarning(`${label}: pay incomplete — pay could not be calculated`);
      } else {
        addWarning(`${label}: pay incomplete — ${issue}`);
      }
    }
    if (!row.covered && row.totalCents === undefined && !hasPayWarning) {
      addWarning(`${label}: pay incomplete — cannot calculate until timing is complete`);
    }
  }

  resourceReviewWarnings(report, addWarning);

  return { blocking, warnings, rows };
}
