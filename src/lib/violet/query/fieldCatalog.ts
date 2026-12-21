/** Subject-scoped field catalog over the Reports Designer registry (RM-517). */
import type { ReportFieldDef } from '../../reportFields';
import { fieldValueSafe } from '../../reportLookup';
import { formatDuration } from '../../utils';
import { formatDateKey } from '../dates';
import { reportItemLabel, type ReportCtx, type ReportSceneInfo, type ReportDayInfo } from '../../reportData';
import { getFieldItems } from '../../categories';
import { isFieldDisclosed } from './disclosure';
import { scopedFieldId, type VioletQueryContext } from './context';

export type VioletSubject =
  | 'scenes' | 'days' | 'cast' | 'elements' | 'crew' | 'departments'
  | 'locations' | 'budgetLines' | 'budget' | 'production';

export interface ScopedField {
  id: string;
  scope: string;
  key: string;
  label: string;
  group: string;
  def?: ReportFieldDef;
  getDisplay: (ctx: VioletQueryContext, item: any, aux?: any) => string;
  getNumeric?: (ctx: VioletQueryContext, item: any, aux?: any) => number | null;
}

const s = (value: unknown): string => (value == null ? '' : String(value));

function fromDef(def: ReportFieldDef): ScopedField {
  return {
    id: scopedFieldId(def.scope, def.key),
    scope: def.scope,
    key: def.key,
    label: def.label,
    group: def.group,
    def,
    getDisplay: (ctx, item, aux) => fieldValueSafe(def, ctx.reportCtx, item, aux),
    getNumeric: (ctx, item, aux) => fieldNumeric(ctx.reportCtx, def, item, aux),
  };
}

function synthetic(
  scope: string,
  key: string,
  label: string,
  group: string,
  getDisplay: ScopedField['getDisplay'],
  getNumeric?: ScopedField['getNumeric'],
): ScopedField {
  return { id: scopedFieldId(scope, key), scope, key, label, group, getDisplay, getNumeric };
}

function sceneLocationName(ctx: VioletQueryContext, item: ReportSceneInfo): string {
  return String(item.scene.location || '').trim();
}

function dayLocationName(ctx: VioletQueryContext, item: ReportDayInfo): string {
  if (item.locationId) {
    const loc = (ctx.project.locations || []).find(candidate => candidate.id === item.locationId);
    if (loc?.name) return loc.name;
  }
  const names = item.sceneLocations || [];
  return names.length ? names.join(', ') : '';
}

function dayWarningsText(ctx: VioletQueryContext, item: ReportDayInfo): string {
  const list = ctx.reportCtx.sectionViolations.get(item.section.index) || [];
  return list.map(violation => violation.message).join('; ');
}

function dayConflictsCount(ctx: VioletQueryContext, item: ReportDayInfo): number {
  return (ctx.reportCtx.sectionViolations.get(item.section.index) || []).length;
}

const SYNTHETIC_FIELDS: ScopedField[] = [
  synthetic('scenes', 'location', 'Location', 'Scene Info', (ctx, item: ReportSceneInfo) => sceneLocationName(ctx, item)),
  synthetic('scenes', 'castCount', 'Cast Count', 'Breakdown',
    (ctx, item: ReportSceneInfo) => String(getFieldItems('cast', item.scene.cast, ctx.project.customCategories).length),
    (ctx, item: ReportSceneInfo) => getFieldItems('cast', item.scene.cast, ctx.project.customCategories).length),
  synthetic('days', 'hours', 'Hours', 'Shooting Span',
    (_ctx, item: ReportDayInfo) => String(item.shootMin ?? ''),
    (_ctx, item: ReportDayInfo) => item.shootMin ?? null),
  synthetic('days', 'hoursText', 'On-duty Span', 'Shooting Span',
    (_ctx, item: ReportDayInfo) => formatDuration(item.shootMin || 0)),
  synthetic('days', 'location', 'Location', 'Location',
    (ctx, item: ReportDayInfo) => dayLocationName(ctx, item)),
  synthetic('days', 'conflicts', 'Conflicts', 'Conflicts',
    (ctx, item: ReportDayInfo) => dayWarningsText(ctx, item),
    (ctx, item: ReportDayInfo) => dayConflictsCount(ctx, item)),
  synthetic('days', 'dateLabel', 'Date', 'Days',
    (_ctx, item: ReportDayInfo) => formatDateKey(item.date)),
];

const SYNTHETIC_BY_SCOPE = new Map<string, ScopedField[]>();
for (const field of SYNTHETIC_FIELDS) {
  const list = SYNTHETIC_BY_SCOPE.get(field.scope) || [];
  list.push(field);
  SYNTHETIC_BY_SCOPE.set(field.scope, list);
}

function addScope(list: ScopedField[], ctx: VioletQueryContext, scope: string): void {
  for (const def of ctx.fieldsByScope.get(scope) || []) {
    if (!isFieldDisclosed(def)) continue;
    list.push(fromDef(def));
  }
  for (const field of SYNTHETIC_BY_SCOPE.get(scope) || []) {
    if (!list.some(existing => existing.id === field.id)) list.push(field);
  }
}

/** Fields offered for one subject, scope-qualified and disclosure-filtered. */
export function fieldsForSubject(ctx: VioletQueryContext, subject: VioletSubject, category?: string): ScopedField[] {
  const list: ScopedField[] = [];
  switch (subject) {
    case 'scenes':
      addScope(list, ctx, 'scenes');
      addScope(list, ctx, 'smart');
      break;
    case 'days':
      addScope(list, ctx, 'days');
      addScope(list, ctx, 'smart');
      break;
    case 'cast':
      addScope(list, ctx, 'cast');
      addScope(list, ctx, 'elements');
      addScope(list, ctx, 'smart');
      break;
    case 'elements':
      addScope(list, ctx, 'elements');
      if (category === 'cast') addScope(list, ctx, 'cast');
      addScope(list, ctx, 'smart');
      break;
    case 'crew':
      addScope(list, ctx, 'crew');
      break;
    case 'departments':
      addScope(list, ctx, 'departments');
      break;
    case 'locations':
      addScope(list, ctx, 'locations');
      break;
    case 'budget':
    case 'budgetLines':
      addScope(list, ctx, 'budget');
      break;
    case 'production':
      addScope(list, ctx, 'production');
      addScope(list, ctx, 'project');
      break;
  }
  return list;
}

const FIELD_SYNONYMS: Record<string, string[]> = {
  pages: ['pageCount', 'smartPages'],
  'page count': ['pageCount'],
  pagecount: ['pageCount'],
  duration: ['shootTime', 'estimatedDuration'],
  length: ['shootTime'],
  location: ['location', 'locationName'],
  'call time': ['dayCallTime', 'callTime'],
  call: ['dayCallTime', 'callTime'],
  wrap: ['dayEnd', 'endTime'],
  end: ['dayEnd'],
  finish: ['dayEnd'],
  hours: ['hours', 'shootTime'],
  span: ['hoursText', 'shootTime'],
  conflicts: ['conflicts', 'dayWarnings', 'smartViolations'],
  warnings: ['conflicts', 'dayWarnings', 'smartViolationCount'],
  scenes: ['daySceneCount', 'sceneCount', 'smartSceneCount'],
  'scene count': ['daySceneCount', 'sceneCount', 'smartSceneCount'],
  cast: ['cast', 'castCount'],
  props: ['props'],
  day: ['day', 'chronoDay', 'dayNumber'],
  date: ['date', 'dayDate'],
  name: ['elementName', 'crewName', 'locationName', 'budgetAccountName', 'budgetDescription'],
  performer: ['castPerformer'],
  artiste: ['castPerformer'],
  workdays: ['totalWorkDays'],
  'work days': ['totalWorkDays'],
  unscheduled: ['unscheduledSceneCount'],
  totalpages: ['totalPages'],
  'total pages': ['totalPages'],
};

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/[?!.]+$/g, '').replace(/\s+/g, ' ');
}

/** Resolve an authored field phrase within one subject's disclosed catalog. */
export function findScopedField(ctx: VioletQueryContext, subject: VioletSubject, phrase: string, category?: string): ScopedField | null {
  const q = normalizeToken(phrase);
  if (!q) return null;
  const fields = fieldsForSubject(ctx, subject, category);
  const synonyms = FIELD_SYNONYMS[q] || [];
  for (const key of synonyms) {
    const hit = fields.find(field => field.key.toLowerCase() === key.toLowerCase());
    if (hit) return hit;
  }
  const exactKey = fields.find(field => field.key.toLowerCase() === q || field.id.toLowerCase() === q);
  if (exactKey) return exactKey;
  const compact = q.replace(/[^a-z0-9]/g, '');
  const exactLabel = fields.find(field => normalizeToken(field.label) === q
    || normalizeToken(field.label).replace(/[^a-z0-9]/g, '') === compact);
  if (exactLabel) return exactLabel;
  const loose = fields.filter(field => {
    const key = field.key.toLowerCase();
    const label = normalizeToken(field.label);
    const compactLabel = label.replace(/[^a-z0-9]/g, '');
    return key.includes(q.replace(/\s+/g, '')) || label.includes(q) || compactLabel.includes(compact) || q.includes(label);
  });
  return loose.length === 1 ? loose[0] : null;
}

/** Direct registry lookup by scope+key (collision-safe, e.g. scenes:pageCount). */
export function findScopedFieldByDef(ctx: VioletQueryContext, scope: string, key: string): ScopedField | null {
  const def = ctx.fieldByScopedId.get(scopedFieldId(scope, key));
  if (def) return fromDef(def);
  const syntheticField = (SYNTHETIC_BY_SCOPE.get(scope) || []).find(field => field.key === key);
  return syntheticField || null;
}

function minutesFromTime(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** Typed numeric value for aggregates — never parses formatted strings. */
export function fieldNumeric(ctx: ReportCtx, def: ReportFieldDef, item: any, aux?: any): number | null {
  try {
    if (def.getNumeric) {
      const value = def.getNumeric(ctx, item, aux);
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }
    const scope = def.scope;
    const key = def.key;
    if (scope === 'scenes') {
      const sceneInfo = item as ReportSceneInfo;
      if (!sceneInfo?.scene) return null;
      if (key === 'pageCount') {
        const value = Number(sceneInfo.scene.pageCountDecimal);
        return Number.isFinite(value) ? value : 0;
      }
      if (key === 'shootTime') return Number.isFinite(sceneInfo.durationMin) ? sceneInfo.durationMin : 0;
      if (key === 'cast') return getFieldItems('cast', sceneInfo.scene.cast, ctx.project.customCategories).length;
      if (key === 'day') return sceneInfo.chronoDay || null;
      return null;
    }
    if (scope === 'days') {
      const day = item as ReportDayInfo;
      if (!day?.section) return null;
      if (key === 'daySceneCount') return day.sceneCount;
      if (key === 'dayTotalPages') return day.totalPages;
      if (key === 'shootTime') return day.shootMin;
      if (key === 'breakTime') return day.breakMin;
      if (key === 'smartSceneCount') return day.sceneCount;
      if (key === 'smartPages') return day.totalPages;
      if (key === 'dayNumber') return day.chronoDay;
      if (key === 'dayCallTime') return minutesFromTime(day.callTime);
      if (key === 'dayEnd') return minutesFromTime(day.endTime);
      return null;
    }
    if (scope === 'elements' || scope === 'cast') {
      if (key === 'sceneCount' || key === 'smartSceneCount') return Number(item.sceneCount) || 0;
      if (key === 'unscheduledSceneCount') return Number(item.unscheduledSceneCount) || 0;
      if (key === 'totalPages' || key === 'smartPages') return Number(item.totalPages) || 0;
      if (key === 'totalWorkDays' || key === 'workDays') return Number(item.workDays) || 0;
      if (key === 'totalHoldDays') return Number(item.holdDays) || 0;
      if (key === 'totalTravelDays') return Number(item.travelDays) || 0;
      if (key === 'shootDayCount') return Number(item.shootDayCount) || 0;
      if (key === 'elementBoardId' || key === 'id') {
        const value = Number(item.boardId ?? item.id);
        return Number.isFinite(value) ? value : null;
      }
      return null;
    }
    if (scope === 'budget') {
      if (key === 'budgetQty') return Number(item.qty ?? item.line?.qty);
      if (key === 'budgetMultiplier') return Number(item.multiplier ?? item.line?.multiplier);
      if (key === 'budgetRate') return Number(item.rateCents ?? item.line?.rateCents);
      if (key === 'budgetLineTotal') return Number(item.totalCents ?? 0);
      if (key === 'budgetLineTotalBase') return Number(item.baseCents ?? 0);
      if (key === 'budgetGrandTotal') return ctx.budget ? ctx.budget.totals.grandTotalCents : null;
      if (key === 'budgetNet') return ctx.budget ? (ctx.budget.totals.netTotalCents ?? ctx.budget.totals.grandTotalCents) : null;
      if (key === 'budgetGrossTotal') return ctx.budget ? ctx.budget.totals.grossTotalCents : null;
      if (key === 'budgetBaseTotal') return ctx.budget ? ctx.budget.totals.baseCents : null;
      if (key === 'budgetCostPerShootDay') return ctx.budget && ctx.totals.shootDays > 0 ? Math.round(ctx.budget.totals.grandTotalCents / ctx.totals.shootDays) : null;
      return null;
    }
    if (scope === 'production') {
      if (key === 'totalShootDays') return ctx.totals.shootDays;
      if (key === 'totalScenes') return ctx.totals.scenes;
      if (key === 'schedulePages') return ctx.totals.pages;
      if (key === 'totalShootTime') return ctx.totals.shootMin;
      if (key === 'totalBreakTime') return ctx.totals.breakMin;
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

/** Human display for a scoped synthetic field, using registry definitions. */
export function displayScopedField(field: ScopedField, ctx: VioletQueryContext, item: any, aux?: any): string {
  return field.getDisplay(ctx, item, aux);
}

export function sceneItemLabel(item: ReportSceneInfo): string {
  return reportItemLabel('scenes', item);
}

export function dayItemLabel(item: ReportDayInfo): string {
  return reportItemLabel('days', item);
}
