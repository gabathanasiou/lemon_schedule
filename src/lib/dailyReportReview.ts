import type { DailyReport, DailyReportMealActual } from '../types';
import { resolveWorkedMinutes, type WorkedMinutesIssue } from './dailyReportWorked';
import { resolveReportPay, type ReportPayRow } from './dailyReportPay';
import { plannedMealMinutes, resolveReportFinishAndMeal } from './dailyReport';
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

export interface ReportReviewSnapshot {
  blocking: string[];
  warnings: string[];
  rows: ReportPayRow[];
  /** Structured review groups (newer snapshots); older snapshots may omit them. */
  issues?: ReviewIssue[];
  issueGroups?: ReviewIssueGroup[];
}

export interface ReportConfirmation {
  confirmedAt: string;
  reason?: string;
  review: ReportReviewSnapshot;
}

function rowLabel(row: ReportPayRow): string {
  const name = (row.name || '').trim() || row.role || row.key;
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

export interface ReviewIssue {
  detail?: string;
  code: string;
  groupKey: string;
  groupLabel: string;
  subject?: string;
  message: string;
  blocking: boolean;
  /** True when the issue had no structured cause key (kept in full, never dropped). */
  unclassified?: boolean;
}

export interface ReviewIssueGroup {
  key: string;
  label: string;
  blocking: boolean;
  count: number;
  subjects: string[];
  issues: ReviewIssue[];
  unclassified?: boolean;
}

export interface ReviewIssueMeta {
  detail?: string;
  code: string;
  groupKey: string;
  groupLabel: string;
  subject?: string;
  /** Identity for dedupe (row key/resource key) so same-named people are not collapsed. */
  dedupeKey?: string;
  unclassified?: boolean;
}

const TIMING_WARNING_GROUP_LABELS: Record<string, string> = {
  'missing-start': 'Missing start time',
  'missing-finish': 'Missing finish time',
  'unreported-meal': 'Meal not reported',
  'meal-duration-unknown': 'Meal duration unknown',
  'meal-unverified': 'Meal duration unverified',
  'meal-interval-incomplete': 'Meal interval incomplete',
  'extra-break-duration-unknown': 'Additional break duration unknown',
  'extra-break-unverified': 'Additional break time unverified',
  'extra-break-interval-incomplete': 'Additional break interval incomplete',
  'missed-meal': 'Meal missed',
  'short-meal': 'Meal shorter than planned',
  'interrupted-meal': 'Meal interrupted',
};

function blockingGroupLabel(reason: string): string {
  return reason.charAt(0).toUpperCase() + reason.slice(1);
}

function resourceReviewWarnings(
  report: DailyReport,
  addWarning: (message: string, meta?: ReviewIssueMeta) => void,
): void {
  for (const resource of report.baseline?.resources || []) {
    const subject = resource.name || resource.key;
    const label = `Resource "${subject}"`;
    const actual = report.actuals?.resources?.[resourceKey(resource.category, resource.key)];

    const dedupeKey = `resource:${resourceKey(resource.category, resource.key)}`;
    if (!actual?.status) {
      addWarning(`${label}: resource status not reported`, {
        code: 'resource-status',
        groupKey: 'resource-status',
        groupLabel: 'Resource status not reported',
        subject,
        dedupeKey,
      });
      continue;
    }
    if (actual.status !== 'used') continue;

    const plannedKeys = Object.keys(resource.plannedStages || {});
    const actualStages = actual.stages || {};
    const missingStages = plannedKeys.filter(stageKey => !hasClock(actualStages[stageKey]));
    if (missingStages.length > 0) {
      addWarning(`${label}: missing actual timing for ${missingStages.join(', ')}`, {
        code: 'resource-stage-timing',
        groupKey: 'resource-stage-timing',
        groupLabel: 'Resource stage timings missing',
        detail: `Missing times: ${missingStages.join(', ')}`,
        subject,
        dedupeKey,
      });
    }
    if (!hasClock(actual.released)) {
      addWarning(`${label}: release time not reported`, {
        code: 'resource-release',
        groupKey: 'resource-release',
        groupLabel: 'Resource release time not reported',
        subject,
        dedupeKey,
      });
    }
  }
}

export function reviewDailyReport(report: DailyReport): {
  blocking: string[];
  warnings: string[];
  rows: ReportPayRow[];
  issues: ReviewIssue[];
  issueGroups: ReviewIssueGroup[];
} {
  const rows = resolveReportPay(report);
  const blocking: string[] = [];
  const warnings: string[] = [];
  const issues: ReviewIssue[] = [];
  const seenBlocking = new Set<string>();
  const seenWarnings = new Set<string>();
  const addIssue = (
    message: string,
    isBlocking: boolean,
    meta?: ReviewIssueMeta,
  ) => {
    const seen = isBlocking ? seenBlocking : seenWarnings;
    const code = meta?.code || (isBlocking ? 'blocking-other' : 'other-warning');
    const dedupeKey = `${code}\u0000${meta?.dedupeKey || message}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);
    if (isBlocking) blocking.push(message);
    else warnings.push(message);
    issues.push({
      code,
      groupKey: meta?.groupKey || (isBlocking ? `blocking:${code}` : 'other-warning'),
      groupLabel: meta?.groupLabel || (isBlocking ? 'Other contradictions' : 'Other warnings'),
      ...(meta?.subject ? { subject: meta.subject } : {}),
      ...(meta?.detail ? { detail: meta.detail } : {}),
      message,
      blocking: isBlocking,
      ...(meta?.unclassified || !meta ? { unclassified: true } : {}),
    });
  };
  const addBlocking = (message: string, meta?: ReviewIssueMeta) => addIssue(message, true, meta);
  const addWarning = (message: string, meta?: ReviewIssueMeta) => addIssue(message, false, meta);

  for (const row of rows) {
    const label = rowLabel(row);
    const { meal, personalMeal } = mealContextForRow(report, row);
    const strictTiming = resolveWorkedMinutes(
      row.start,
      row.finish,
      meal,
      plannedMealMinutes(report.baseline),
      false,
      personalMeal,
    );
    const timingIssues = new Set<WorkedMinutesIssue>(strictTiming.issues);
    for (const issue of row.issues) {
      if (TIMING_CODES.has(issue)) timingIssues.add(issue as WorkedMinutesIssue);
    }

    for (const [code, reason] of BLOCKING_TIMING_ISSUES) {
      if (timingIssues.has(code)) {
        addBlocking(`${label}: ${reason}`, {
          code,
          groupKey: `blocking:${code}`,
          groupLabel: blockingGroupLabel(reason),
          subject: label,
          dedupeKey: row.key,
        });
      }
    }
    for (const [code, reason] of WARNING_TIMING_ISSUES) {
      if (timingIssues.has(code)) {
        addWarning(`${label}: ${reason}`, {
          code,
          groupKey: `timing:${code}`,
          groupLabel: TIMING_WARNING_GROUP_LABELS[code] || reason,
          subject: label,
          dedupeKey: row.key,
        });
      }
    }

    let hasPayWarning = false;
    for (const issue of row.issues) {
      if (TIMING_CODES.has(issue)) continue;
      if (issue.startsWith('Missing paid stage')) {
        addWarning(`${label}: ${issue}`, {
          code: 'pay-missing-stage',
          groupKey: 'pay-missing-stage',
          groupLabel: 'Missing paid stages',
          detail: issue,
          subject: label,
          dedupeKey: `${row.key}:${issue}`,
        });
        continue;
      }
      hasPayWarning = true;
      if (issue === 'Missing rate') {
        addWarning(`${label}: pay incomplete — missing rate (not treated as zero)`, {
          code: 'pay-missing-rate',
          groupKey: 'pay-missing-rate',
          groupLabel: 'Missing pay rates',
          subject: label,
          dedupeKey: row.key,
        });
      } else if (issue === 'Pay could not be calculated') {
        addWarning(`${label}: pay incomplete — pay could not be calculated`, {
          code: 'pay-calculation',
          groupKey: 'pay-calculation',
          groupLabel: 'Pay could not be calculated',
          subject: label,
          dedupeKey: row.key,
        });
      } else {
        addWarning(`${label}: pay incomplete — ${issue}`, {
          code: 'pay-incomplete',
          groupKey: 'pay-incomplete',
          groupLabel: 'Other pay warnings',
          detail: issue,
          subject: label,
          // Several distinct pay issues can share this display group; keep each.
          dedupeKey: `${row.key}:${issue}`,
        });
      }
    }
    if (!row.covered && row.totalCents === undefined && !hasPayWarning) {
      addWarning(`${label}: pay incomplete — cannot calculate until timing is complete`, {
        code: 'pay-timing-incomplete',
        groupKey: 'pay-timing-incomplete',
        groupLabel: 'Pay waiting on complete timing',
        subject: label,
        dedupeKey: row.key,
      });
    }
  }

  resourceReviewWarnings(report, addWarning);

  const groupMap = new Map<string, ReviewIssueGroup>();
  for (const issue of issues) {
    let group = groupMap.get(issue.groupKey);
    if (!group) {
      group = {
        key: issue.groupKey,
        label: issue.groupLabel,
        blocking: issue.blocking,
        count: 0,
        subjects: [],
        issues: [],
        ...(issue.unclassified ? { unclassified: true } : {}),
      };
      groupMap.set(issue.groupKey, group);
    }
    group.issues.push(issue);
    group.count += 1;
    if (issue.subject && !group.subjects.includes(issue.subject)) group.subjects.push(issue.subject);
  }
  const issueGroups = [...groupMap.values()];

  return { blocking, warnings, rows, issues, issueGroups };
}
