import type { DailyReport, DailyReportBaselineElement, Project } from '../types';
import type { CapturedPay, PaySettings } from './payTypes';
import type { DayView } from './dayViewModel';
import { computeElementCallChain, getCallTimeSettings } from './callTimes';
import { dayCallContext } from './dayCrew';
import { budgetPayRates } from './dailyReportRates';
import { isPaySettings, starterPayProfiles } from './payProfiles';
import { normalizeTime } from './timeUtils';

/**
 * RM-361 Wave 3 — trusted pay-term capture for a Daily Report.
 *
 * Pure, React/DOM-free and worker-safe. The store reducer calls this with the
 * folded project + live day so a report's immutable terms never come from an
 * actor payload. Sources are keyed by assignment identity (`crew:<slotId>` /
 * `cast:<key>`); project-level person settings keep `crew:<personId>` /
 * `cast:<key>`. Stage clocks are canonical snapshots from the live day — a
 * configured/missing stage is never invented or backfilled from day call.
 */

type CapturedSource = CapturedPay['sources'][string];

function cloneValue<T>(value: T): T {
  if (value == null) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function captureCurrency(project: Project): string {
  const code = project?.budget?.settings?.currency;
  return typeof code === 'string' && code.trim() ? code.trim() : 'USD';
}

function captureSettings(project: Project, report: DailyReport): PaySettings {
  const raw = project.productionInfo?.paySettings;
  if (!raw || !isPaySettings(raw)) {
    return { profiles: starterPayProfiles() };
  }
  const cloned = cloneValue(raw);
  const crew = report?.baseline?.crew || [];
  const cast = report?.baseline?.cast || [];
  const deptKeys = new Set(crew.map(member => member.dept).filter(Boolean));
  const personKeys = new Set<string>([
    ...crew.map(member => `crew:${member.personId}`),
    ...cast.map(element => `cast:${element.key}`),
  ]);
  const departments: Record<string, string> = {};
  for (const [dept, profileId] of Object.entries(cloned.departments || {})) {
    if (deptKeys.has(dept)) departments[dept] = profileId;
  }
  const people: NonNullable<PaySettings['people']> = {};
  for (const [key, assignment] of Object.entries(cloned.people || {})) {
    if (personKeys.has(key) && assignment && typeof assignment === 'object') {
      people[key] = assignment;
    }
  }
  return {
    profiles: cloned.profiles,
    ...(Object.keys(departments).length > 0 ? { departments } : {}),
    ...(Object.keys(people).length > 0 ? { people } : {}),
  };
}

function castCallOverrides(day: DayView, key: string): Record<string, string> | undefined {
  const byCategory = day?.meta?.elementCalls?.cast;
  if (!byCategory) return undefined;
  if (byCategory[key]) return byCategory[key] as Record<string, string>;
  const lower = key.toLowerCase();
  for (const candidate of Object.keys(byCategory)) {
    if (candidate.toLowerCase() === lower) return byCategory[candidate] as Record<string, string>;
  }
  return undefined;
}

function crewStages(day: DayView | undefined, member: DailyReport['baseline']['crew'][number]): Record<string, string> | undefined {
  const live = (day?.crew || []).find(entry =>
    entry.slotId === member.slotId
    && entry.person?.id === member.personId);
  if (!live || live.noCall) return undefined;
  const call = normalizeTime(String(live.resolvedCall || '').trim());
  if (!call) return undefined;
  return { call };
}

function castStages(
  project: Project,
  day: DayView | undefined,
  element: DailyReportBaselineElement,
): Record<string, string> | undefined {
  const live = (day?.cast || []).find(entry => entry.key === element.key);
  if (!live) return undefined;
  const cfg = getCallTimeSettings(project);
  const stageKeys = cfg.categoryStages?.cast || [];
  if (stageKeys.length === 0) return undefined;
  const anchor = String(live.firstCallTime || day?.callTime || '').trim();
  if (!anchor) return undefined;
  const callCtx = day
    ? dayCallContext(project, day.meta, day.callTime, ['cast'])
    : undefined;
  const chain = computeElementCallChain(
    cfg.stages,
    stageKeys,
    anchor,
    castCallOverrides(day as DayView, live.key),
    callCtx,
  );
  const stages: Record<string, string> = {};
  for (const stage of cfg.stages) {
    if (!stageKeys.includes(stage.key)) continue;
    const time = chain[stage.key]?.time;
    if (time) stages[stage.key] = time;
  }
  // Canonical pay vocabulary: crew uses `call`; cast's starter profile uses
  // `arrival`. Include the canonical arrival alias when the configured
  // call-times chain has an arrival stage (`arrive` or `arrival`). Never
  // manufacture one when the stage is absent from the chain.
  if (!stages.arrival) {
    const arrival = chain.arrival?.time || chain.arrive?.time;
    if (arrival) stages.arrival = arrival;
  }
  return Object.keys(stages).length > 0 ? stages : undefined;
}

function rateSource(
  lookup: ReturnType<typeof budgetPayRates>,
  kind: 'crew' | 'cast',
  personId: string,
  roleKey?: string,
): CapturedSource {
  const result = lookup(kind, personId, roleKey) || {};
  const source: CapturedSource = {};
  if (result.rate) source.rate = cloneValue(result.rate);
  if (typeof result.issue === 'string' && result.issue.trim()) source.issue = result.issue;
  return source;
}

/**
 * Capture the immutable pay terms for `report` from the folded `project` and
 * its live `day`. Deep-cloned so later project/settings edits never leak into
 * the stored report snapshot.
 */
export function captureReportPay(project: Project, report: DailyReport, day: DayView): CapturedPay {
  const lookup = budgetPayRates(project);
  const sources: CapturedPay['sources'] = {};

  for (const member of report?.baseline?.crew || []) {
    const key = `crew:${member.slotId}`;
    const source = rateSource(lookup, 'crew', member.personId, member.roleKey);
    const stages = crewStages(day, member);
    if (stages) source.stages = stages;
    sources[key] = source;
  }

  for (const element of report?.baseline?.cast || []) {
    const key = `cast:${element.key}`;
    const source = rateSource(lookup, 'cast', element.key);
    const stages = castStages(project, day, element);
    if (stages) source.stages = stages;
    sources[key] = source;
  }

  return {
    currency: captureCurrency(project),
    settings: captureSettings(project, report),
    sources,
  };
}

/** Deep-clone a captured pay snapshot (used by regeneration merges). */
export function cloneCapturedPay(pay: CapturedPay): CapturedPay {
  return cloneValue(pay);
}
