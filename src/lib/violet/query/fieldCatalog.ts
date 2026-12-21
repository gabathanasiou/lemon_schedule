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
    (_ctx, item: ReportDayInfo) => finiteOrNull(item.shootMin)),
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

function budgetFieldAppliesToSubject(def: ReportFieldDef, subject: VioletSubject): boolean {
  if (subject === 'budget') {
    return !def.budgetKinds || !!def.budgetDocument;
  }
  if (subject === 'budgetLines') {
    return !!def.budgetKinds?.includes('line');
  }
  return true;
}

function addScope(list: ScopedField[], ctx: VioletQueryContext, scope: string, subject?: VioletSubject): void {
  for (const def of ctx.fieldsByScope.get(scope) || []) {
    if (!isFieldDisclosed(def)) continue;
    if (scope === 'budget' && subject && !budgetFieldAppliesToSubject(def, subject)) continue;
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
      addScope(list, ctx, 'budget', subject);
      break;
    case 'production':
      addScope(list, ctx, 'production');
      addScope(list, ctx, 'project');
      break;
  }
  return list;
}

const FIELD_SYNONYMS: Record<string, string[]> = {
  pages: ['pageCount', 'dayTotalPages', 'totalPages', 'smartPages'],
  'page count': ['pageCount', 'dayTotalPages', 'totalPages'],
  pagecount: ['pageCount', 'dayTotalPages', 'totalPages'],
  totalpages: ['totalPages', 'dayTotalPages', 'pageCount'],
  'total pages': ['totalPages', 'dayTotalPages', 'pageCount'],
  duration: ['shootTime', 'durationMin', 'estimatedDuration', 'hours', 'hoursText'],
  length: ['shootTime', 'durationMin', 'hours'],
  hours: ['hours', 'shootTime', 'shootMin'],
  span: ['hoursText', 'hours', 'shootTime'],
  location: ['location', 'locationName'],
  'call time': ['dayCallTime', 'callTime'],
  call: ['dayCallTime', 'callTime'],
  wrap: ['dayEnd', 'endTime'],
  end: ['dayEnd'],
  finish: ['dayEnd'],
  conflicts: ['conflicts', 'dayWarnings', 'smartViolationCount'],
  warnings: ['conflicts', 'dayWarnings', 'smartViolationCount'],
  scenes: ['daySceneCount', 'sceneCount', 'smartSceneCount'],
  'scene count': ['daySceneCount', 'sceneCount', 'smartSceneCount'],
  cast: ['castCount', 'cast'],
  'cast count': ['castCount', 'cast'],
  props: ['props'],
  day: ['day', 'chronoDay', 'dayNumber'],
  date: ['date', 'dayDate'],
  name: ['elementName', 'crewName', 'locationName', 'budgetAccountName', 'budgetDescription'],
  performer: ['castPerformer'],
  artiste: ['castPerformer'],
  workdays: ['totalWorkDays'],
  'work days': ['totalWorkDays'],
  shootdays: ['shootDayCount'],
  'shoot days': ['shootDayCount'],
  unscheduled: ['unscheduledSceneCount'],
  total: ['budgetLineTotal'],
  'line total': ['budgetLineTotal'],
  net: ['budgetNet', 'budgetLineTotal'],
  qty: ['budgetQty'],
  quantity: ['budgetQty'],
  rate: ['budgetRate'],
  multiplier: ['budgetMultiplier'],
  grand: ['budgetGrandTotal'],
  'grand total': ['budgetGrandTotal'],
};

function normalizeToken(value: string): string {
  return value.trim().toLowerCase().replace(/[?!.]+$/g, '').replace(/\s+/g, ' ');
}

/** Resolve an authored field phrase within one subject's disclosed catalog. */
export function findScopedField(ctx: VioletQueryContext, subject: VioletSubject, phrase: string, category?: string): ScopedField | null {
  const q = normalizeToken(phrase);
  if (!q) return null;
  const fields = fieldsForSubject(ctx, subject, category);
  // Scan fields (own subject scopes precede smart) so a subject's canonical
  // field wins over a synthetic smart duplicate.
  const synonyms = FIELD_SYNONYMS[q] || [q];
  for (const field of fields) {
    if (synonyms.some(key => field.key.toLowerCase() === key.toLowerCase())) return field;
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

/** Direct registry lookup by scope+key (collision-safe, e.g. scenes:pageCount).
 * Disclosure is enforced on every lookup. */
export function findScopedFieldByDef(ctx: VioletQueryContext, scope: string, key: string): ScopedField | null {
  const def = ctx.fieldByScopedId.get(scopedFieldId(scope, key));
  if (def) return isFieldDisclosed(def) ? fromDef(def) : null;
  const syntheticField = (SYNTHETIC_BY_SCOPE.get(scope) || []).find(field => field.key === key);
  return syntheticField || null;
}

function minutesFromTime(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

function finiteOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function scenePages(info: ReportSceneInfo): number | null {
  return finiteOrNull(info?.scene?.pageCountDecimal);
}

function elementMetric(ctx: ReportCtx, item: any, key: 'sceneCount' | 'totalPages' | 'shootTime'): number | null {
  if (key === 'sceneCount') {
    if (item?.projectSceneCount != null) return finiteOrNull(item.projectSceneCount);
    return finiteOrNull(item?.sceneCount);
  }
  if (key === 'totalPages') {
    if (item?.projectTotalPages != null) return finiteOrNull(item.projectTotalPages);
    return finiteOrNull(item?.totalPages);
  }
  if (Array.isArray(item?.sceneIds)) {
    let total = 0;
    let known = 0;
    for (const si of ctx.sceneInfos) {
      if (!item.sceneIds.includes(si.scene.id)) continue;
      const value = finiteOrNull(si.durationMin);
      if (value != null) { total += value; known += 1; }
    }
    return known > 0 || item.sceneIds.length === 0 ? total : null;
  }
  return null;
}

/** Typed numeric value for aggregates — never parses formatted strings and
 * returns null for missing/unknown values (never coerces to zero). */
export function fieldNumeric(ctx: ReportCtx, def: ReportFieldDef, item: any, aux?: any): number | null {
  try {
    if (def.getNumeric) {
      const value = def.getNumeric(ctx, item, aux);
      return finiteOrNull(value);
    }
    const scope = def.scope;
    const key = def.key;
    if (scope === 'scenes') {
      const sceneInfo = item as ReportSceneInfo;
      if (!sceneInfo?.scene) return null;
      if (key === 'pageCount') return scenePages(sceneInfo);
      if (key === 'shootTime') return finiteOrNull(sceneInfo.durationMin);
      if (key === 'cast') return getFieldItems('cast', sceneInfo.scene.cast, ctx.project.customCategories).length;
      if (key === 'day') return sceneInfo.chronoDay || null;
      return null;
    }
    if (scope === 'days') {
      const day = item as ReportDayInfo;
      if (!day?.section) return null;
      if (key === 'daySceneCount' || key === 'smartSceneCount') return finiteOrNull(day.sceneCount);
      if (key === 'dayTotalPages' || key === 'smartPages') return finiteOrNull(day.totalPages);
      if (key === 'shootTime') return finiteOrNull(day.shootMin);
      if (key === 'breakTime') return finiteOrNull(day.breakMin);
      if (key === 'dayNumber') return finiteOrNull(day.chronoDay);
      if (key === 'dayCallTime') return minutesFromTime(day.callTime);
      if (key === 'dayEnd') return minutesFromTime(day.endTime);
      return null;
    }
    if (scope === 'elements' || scope === 'cast') {
      if (key === 'sceneCount' || key === 'smartSceneCount') return elementMetric(ctx, item, 'sceneCount');
      if (key === 'unscheduledSceneCount') return finiteOrNull(item?.unscheduledSceneCount);
      if (key === 'totalPages' || key === 'smartPages') return elementMetric(ctx, item, 'totalPages');
      if (key === 'totalWorkDays' || key === 'workDays') return finiteOrNull(item?.workDays);
      if (key === 'totalHoldDays') return finiteOrNull(item?.holdDays);
      if (key === 'totalTravelDays') return finiteOrNull(item?.travelDays);
      if (key === 'shootDayCount') return finiteOrNull(item?.shootDayCount);
      if (key === 'elementBoardId' || key === 'id') {
        const value = Number(item?.boardId ?? item?.id);
        return Number.isFinite(value) ? value : null;
      }
      return null;
    }
    if (scope === 'smart') {
      if (key === 'shootTime') {
        if (item?.scene) return finiteOrNull(item.durationMin);
        if (item?.section) return finiteOrNull(item.shootMin);
        if (item?.projectSceneCount != null || item?.sceneIds) return elementMetric(ctx, item, 'shootTime');
        return finiteOrNull(ctx.totals.shootMin);
      }
      if (key === 'breakTime') {
        if (item?.section) return finiteOrNull(item.breakMin);
        return finiteOrNull(ctx.totals.breakMin);
      }
      if (key === 'smartPages') {
        if (item?.scene) return scenePages(item);
        if (item?.section) return finiteOrNull(item.totalPages);
        if (item?.projectTotalPages != null) return finiteOrNull(item.projectTotalPages);
        if (item?.totalPages != null) return finiteOrNull(item.totalPages);
        return finiteOrNull(ctx.totals.pages);
      }
      if (key === 'smartSceneCount') {
        if (item?.scene) return 1;
        if (item?.section) return finiteOrNull(item.sceneCount);
        if (item?.projectSceneCount != null) return finiteOrNull(item.projectSceneCount);
        if (item?.sceneCount != null) return finiteOrNull(item.sceneCount);
        return finiteOrNull(ctx.totals.scenes);
      }
      if (key === 'breakTime' || key === 'smartViolationCount') {
        if (key === 'smartViolationCount') {
          if (item?.scene) return (ctx.sceneViolations.get(item.scene.id) || []).length;
          if (item?.section) return (ctx.sectionViolations.get(item.section.index) || []).length;
        }
      }
      return null;
    }
    if (scope === 'budget') {
      if (item?.included === false && /^budget(?:Line|Qty|Rate|Multiplier)/.test(key)) return null;
      if (key === 'budgetQty') return finiteOrNull(item?.qty ?? item?.line?.qty);
      if (key === 'budgetMultiplier') return finiteOrNull(item?.multiplier ?? item?.line?.multiplier);
      if (key === 'budgetRate') return finiteOrNull(item?.rateCents ?? item?.line?.rateCents);
      if (key === 'budgetLineTotal') return finiteOrNull(item?.totalCents);
      if (key === 'budgetLineTotalBase') return finiteOrNull(item?.baseCents);
      if (key === 'budgetFringeTotal') return finiteOrNull(item?.fringeCents);
      if (!ctx.budget) return null;
      if (key === 'budgetGrandTotal') return finiteOrNull(ctx.budget.totals.grandTotalCents);
      if (key === 'budgetNet') return finiteOrNull(ctx.budget.totals.netTotalCents ?? ctx.budget.totals.grandTotalCents);
      if (key === 'budgetGrossTotal') return finiteOrNull(ctx.budget.totals.grossTotalCents);
      if (key === 'budgetBaseTotal') return finiteOrNull(ctx.budget.totals.baseCents);
      if (key === 'budgetAtl') return finiteOrNull(ctx.budget.totals.byGroup.atl);
      if (key === 'budgetBtl') return finiteOrNull(ctx.budget.totals.byGroup.btl);
      if (key === 'budgetPost') return finiteOrNull(ctx.budget.totals.byGroup.post);
      if (key === 'budgetContingency') return finiteOrNull(ctx.budget.totals.ordinaryAdjustmentCents ?? ctx.budget.totals.markupCents);
      if (key === 'budgetEstimatedIncentives') return finiteOrNull(ctx.budget.totals.estimatedIncentiveCents);
      if (key === 'budgetCostPerShootDay') return ctx.totals.shootDays > 0 ? Math.round(ctx.budget.totals.grandTotalCents / ctx.totals.shootDays) : null;
      if (key === 'budgetPercentOfGrand') {
        const grand = ctx.budget.totals.grandTotalCents || 0;
        if (!item || item.totalCents == null) return null;
        return grand === 0 ? 0 : (Number(item.totalCents) / grand) * 100;
      }
      return null;
    }
    if (scope === 'production') {
      if (key === 'totalShootDays') return finiteOrNull(ctx.totals.shootDays);
      if (key === 'totalScenes') return finiteOrNull(ctx.totals.scenes);
      if (key === 'schedulePages') return finiteOrNull(ctx.totals.pages);
      if (key === 'totalShootTime') return finiteOrNull(ctx.totals.shootMin);
      if (key === 'totalBreakTime') return finiteOrNull(ctx.totals.breakMin);
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

/** Human display for a scoped synthetic field, using registry definitions.
 * Denied registry fields never display through this helper. */
export function displayScopedField(field: ScopedField, ctx: VioletQueryContext, item: any, aux?: any): string {
  if (field.def && !isFieldDisclosed(field.def)) return '';
  return field.getDisplay(ctx, item, aux);
}

export function sceneItemLabel(item: ReportSceneInfo): string {
  return reportItemLabel('scenes', item);
}

export function dayItemLabel(item: ReportDayInfo): string {
  return reportItemLabel('days', item);
}
