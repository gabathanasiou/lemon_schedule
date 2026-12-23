import type { DailyReport, DailyReportActualFields, DailyReportBaselineCrew, DailyReportBaselineElement } from '../types';
import type { CapturedPay, PayAssignment, PayProfile, PayRate } from './payTypes';
import { calculateAssignmentPay } from './budget/assignmentPay';
import { starterPayProfiles } from './payProfiles';
import { resolveWorkedMinutes } from './dailyReportWorked';
import { normalizeClockInput, plannedMealMinutes, resolveReportFinishAndMeal } from './dailyReport';
import { removedCastAssignmentKey, removedReportCast, removedReportCrew } from './dailyReportRegeneration';

/** Explicit issue for a Covered disposition that has no separately paid peer. */
export const COVERED_WITHOUT_PAYER_ISSUE = 'Covered assignment needs another separately paid assignment';

/**
 * RM-361 Wave 3 — resolve Daily Report pay rows from the captured report only
 * (plan §§5/7). Pure and framework-free: never reads the live project,
 * Budget, crew catalog or call chains. Missing facts become issues; they never
 * fall back to planning data or silently become zero pay.
 */

export interface ReportPayRow {
  key: string;
  personKey: string;
  name: string;
  role: string;
  dept: string;
  profile: PayProfile;
  profileSource: string;
  rate?: PayRate;
  rateSource: string;
  start?: string;
  finish?: string;
  workedMinutes?: number;
  deductedMinutes?: number;
  otMinutes?: number;
  otCents?: number;
  totalCents?: number;
  issues: string[];
  covered: boolean;
}

type PayKind = 'crew' | 'cast';

interface RowDescriptor {
  kind: PayKind;
  key: string;
  personKey: string;
  name: string;
  role: string;
  dept: string;
  plannedCall: string;
  assignment: DailyReportActualFields | undefined;
  /** Cast resolves lunch from its own actual then the day (no department). */
  castActual?: DailyReportActualFields;
}

function pushIssue(issues: string[], issue: string | undefined): void {
  const text = (issue || '').trim();
  if (text && !issues.includes(text)) issues.push(text);
}

function profileMap(pay: CapturedPay | undefined): Map<string, PayProfile> {
  const map = new Map<string, PayProfile>();
  for (const profile of starterPayProfiles()) map.set(profile.id, profile);
  for (const profile of pay?.settings?.profiles || []) {
    if (profile && typeof profile.id === 'string' && profile.id) map.set(profile.id, profile);
  }
  return map;
}

function resolveProfile(
  kind: PayKind,
  dept: string,
  personKey: string,
  assignmentKey: string,
  pay: CapturedPay | undefined,
  overrides: Record<string, PayAssignment> | undefined,
  profiles: Map<string, PayProfile>,
  issues: string[],
): { profile: PayProfile; source: string } {
  const starter = starterPayProfiles();
  const defaultProfile = profiles.get(kind)
    || starter.find(p => p.id === kind)
    || starter[kind === 'crew' ? 0 : 1];
  let profile = defaultProfile;
  let source = 'default';

  const candidates: { id: string | undefined; source: string }[] = [];
  if (kind === 'crew') {
    candidates.push({ id: pay?.settings?.departments?.[dept], source: 'department' });
  }
  candidates.push({ id: pay?.settings?.people?.[personKey]?.profileId, source: 'individual' });
  candidates.push({ id: overrides?.[assignmentKey]?.profileId, source: 'day' });

  for (const candidate of candidates) {
    if (!candidate.id) continue;
    const next = profiles.get(candidate.id);
    if (next) {
      profile = next;
      source = candidate.source;
    } else {
      pushIssue(issues, `Unknown pay profile: ${candidate.id}`);
    }
  }
  return { profile, source };
}

function resolveRate(
  personKey: string,
  assignmentKey: string,
  pay: CapturedPay | undefined,
  overrides: Record<string, PayAssignment> | undefined,
): { rate?: PayRate; source: string; issue?: string } {
  const dayRate = overrides?.[assignmentKey]?.rate;
  if (dayRate) return { rate: dayRate, source: 'day' };
  const individualRate = pay?.settings?.people?.[personKey]?.rate;
  if (individualRate) return { rate: individualRate, source: 'individual' };
  const captured = pay?.sources?.[assignmentKey];
  if (captured?.rate) return { rate: captured.rate, source: 'budget' };
  return { rate: undefined, source: 'missing', issue: captured?.issue };
}

function resolveDisposition(
  personKey: string,
  assignmentKey: string,
  pay: CapturedPay | undefined,
  overrides: Record<string, PayAssignment> | undefined,
): PayAssignment['disposition'] {
  return overrides?.[assignmentKey]?.disposition
    ?? pay?.settings?.people?.[personKey]?.disposition;
}

function crewDescriptors(report: DailyReport, crew: DailyReportBaselineCrew): RowDescriptor {
  return {
    kind: 'crew',
    key: `crew:${crew.slotId}`,
    personKey: `crew:${crew.personId}`,
    name: crew.name,
    role: crew.roleLabel || crew.roleKey,
    dept: crew.dept,
    plannedCall: crew.plannedCall,
    assignment: report.actuals?.assignments?.[crew.slotId],
  };
}

function castDescriptors(report: DailyReport, element: DailyReportBaselineElement): RowDescriptor {
  const actual = report.actuals?.cast?.[element.key];
  return {
    kind: 'cast',
    key: `cast:${element.key}`,
    personKey: `cast:${element.key}`,
    name: element.name,
    role: 'Cast',
    dept: 'Cast',
    plannedCall: element.plannedCall,
    assignment: actual,
    castActual: actual,
  };
}

function removedCastDescriptors(report: DailyReport): RowDescriptor[] {
  return removedReportCast(report).map(element => {
    const key = removedCastAssignmentKey(element);
    return {
      kind: 'cast',
      key,
      personKey: key,
      name: element.name,
      role: 'Cast',
      dept: 'Cast',
      plannedCall: element.plannedCall,
      assignment: element.actual,
      castActual: element.actual,
    };
  });
}

function resolveStart(
  descriptor: RowDescriptor,
  profile: PayProfile,
  pay: CapturedPay | undefined,
  issues: string[],
): string | undefined {
  const reportedCall = normalizeClockInput(descriptor.assignment?.call);
  if (reportedCall) return reportedCall;

  const stages = pay?.sources?.[descriptor.key]?.stages;
  const stageTime = normalizeClockInput(stages?.[profile.startStage]);
  if (stageTime) return stageTime;

  // Crew's captured slot call already includes any precall; the default crew
  // profile's `call` stage maps to it. Cast's planned call is first call, not
  // the configured arrival stage, so a missing arrival stage must be asked for.
  const plannedFallback = profile.startStage === 'call'
    || (descriptor.kind === 'crew' && profile.startStage === 'precall');
  if (plannedFallback) {
    const planned = normalizeClockInput(descriptor.plannedCall);
    if (planned) return planned;
  }
  pushIssue(issues, `Missing paid stage: ${profile.startStage}`);
  return undefined;
}

function resolveFinishAndMeal(
  report: DailyReport,
  descriptor: RowDescriptor,
): { finish?: string; meal?: DailyReportActualFields['lunch']; personalMeal: boolean } {
  if (descriptor.kind === 'crew') {
    const resolved = resolveReportFinishAndMeal(report, descriptor.dept, descriptor.assignment);
    return {
      finish: normalizeClockInput(resolved.wrapTime),
      meal: resolved.lunch?.meal,
      personalMeal: resolved.lunch?.source === 'assignment',
    };
  }
  const actual = descriptor.castActual;
  const day = report.actuals?.day;
  return {
    finish: normalizeClockInput(actual?.wrap) || normalizeClockInput(day?.wrap),
    meal: actual?.lunch ?? day?.lunch,
    personalMeal: !!actual?.lunch,
  };
}

export function resolveReportPay(report: DailyReport): ReportPayRow[] {
  const pay = report.pay;
  const overrides = report.payOverrides;
  const profiles = profileMap(pay);

  const descriptors: RowDescriptor[] = [
    ...(report.baseline?.crew || []).map(crew => crewDescriptors(report, crew)),
    // Retained "No longer scheduled" crew with recorded work stay in pay
    // totals once under their stable removed assignment key.
    ...removedReportCrew(report).map(crew => crewDescriptors(report, crew)),
    ...(report.baseline?.cast || []).map(cast => castDescriptors(report, cast)),
    // Retained removed cast with recorded work stay in pay totals once under
    // their synthetic key, isolated from a recycled live Board ID.
    ...removedCastDescriptors(report),
  ];

  const personCounts = new Map<string, number>();
  for (const descriptor of descriptors) {
    personCounts.set(descriptor.personKey, (personCounts.get(descriptor.personKey) || 0) + 1);
  }
  const dispositions = descriptors.map(descriptor =>
    resolveDisposition(descriptor.personKey, descriptor.key, pay, overrides));

  return descriptors.map((descriptor, descriptorIndex) => {
    const issues: string[] = [];
    const { profile, source: profileSource } = resolveProfile(
      descriptor.kind,
      descriptor.dept,
      descriptor.personKey,
      descriptor.key,
      pay,
      overrides,
      profiles,
      issues,
    );

    const disposition = dispositions[descriptorIndex];
    const duplicate = (personCounts.get(descriptor.personKey) || 0) > 1;
    let covered = false;
    let ambiguous = false;
    if (disposition === 'covered') {
      // "Covered" is only valid when another assignment for the same person on
      // this report is actually paid separately. A sole or all-covered set is
      // unresolved, not silently zero.
      const hasPaidPeer = descriptors.some((other, otherIndex) =>
        otherIndex !== descriptorIndex
        && other.personKey === descriptor.personKey
        && dispositions[otherIndex] === 'separate');
      if (hasPaidPeer) {
        covered = true;
      } else {
        ambiguous = true;
        pushIssue(issues, COVERED_WITHOUT_PAYER_ISSUE);
      }
    } else if (duplicate && disposition !== 'separate') {
      ambiguous = true;
      pushIssue(issues, 'Ambiguous duplicate assignment');
    }

    const start = resolveStart(descriptor, profile, pay, issues);
    const { finish, meal, personalMeal } = resolveFinishAndMeal(report, descriptor);
    // A missing wrap makes resolveWorkedMinutes emit `missing-finish` and
    // withhold workedMinutes; never fall back to the planned wrap.
    const worked = resolveWorkedMinutes(
      start,
      finish,
      meal,
      plannedMealMinutes(report.baseline),
      profile.paidBreaks,
      personalMeal,
    );
    for (const issue of worked.issues || []) pushIssue(issues, issue);

    const workedMinutes = start && finish ? worked.workedMinutes : undefined;
    const deductedMinutes = workedMinutes !== undefined ? worked.deductedMinutes : undefined;

    const rateInfo = resolveRate(descriptor.personKey, descriptor.key, pay, overrides);
    if (!covered && !ambiguous) {
      if (rateInfo.issue) pushIssue(issues, rateInfo.issue);
      else if (!rateInfo.rate) pushIssue(issues, 'Missing rate');
    }

    let otMinutes: number | undefined;
    let otCents: number | undefined;
    let totalCents: number | undefined;
    if (!covered && !ambiguous && rateInfo.rate && workedMinutes !== undefined) {
      const calculation = calculateAssignmentPay(workedMinutes, profile, rateInfo.rate);
      if (calculation) {
        otMinutes = calculation.otMinutes;
        otCents = calculation.otCents;
        totalCents = calculation.totalCents;
      } else {
        pushIssue(issues, 'Pay could not be calculated');
      }
    }

    const row: ReportPayRow = {
      key: descriptor.key,
      personKey: descriptor.personKey,
      name: descriptor.name,
      role: descriptor.role,
      dept: descriptor.dept,
      profile,
      profileSource,
      rateSource: rateInfo.source,
      issues,
      covered,
    };
    if (rateInfo.rate) row.rate = rateInfo.rate;
    if (start) row.start = start;
    if (finish) row.finish = finish;
    if (workedMinutes !== undefined) row.workedMinutes = workedMinutes;
    if (deductedMinutes !== undefined) row.deductedMinutes = deductedMinutes;
    if (otMinutes !== undefined) row.otMinutes = otMinutes;
    if (otCents !== undefined) row.otCents = otCents;
    if (totalCents !== undefined) row.totalCents = totalCents;
    return row;
  });
}
