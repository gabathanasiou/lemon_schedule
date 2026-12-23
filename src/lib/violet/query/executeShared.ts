/** Shared helpers for typed read-query execution (RM-517–519). */
import type { Project } from '../../../types';
import { formatPageCount, formatDuration } from '../../utils';
import { sceneLabel } from '../../a11yLabels';
import { getFieldItems } from '../../categories';
import { dayHeading, displayTime, findDay, nonShootOn } from '../project';
import { formatDateKey, resolveDate as resolveDateLazy, type DateResolution } from '../dates';
import { formatMoneyExact, formatNumber } from '../calculate';
import { resolveDayNumber } from '../references';
import { dayTiming } from '../calls';
import type { VioletReply } from '../types';
import type { VioletQueryContext } from './context';
import type { ScopedField } from './fieldCatalog';
import type { FilterRefError } from './aggregate';
import type { SceneInfo } from '../queries';
import type { VioletReadQuery } from './types';

export interface ReadExecuteOptions {
  now?: Date;
  resolveDate?: (raw: string) => DateResolution;
}

export type ReadClarificationField =
  | 'dateRef' | 'fromRef' | 'toRef' | 'aRef' | 'bRef' | 'filter.dayRef' | 'castCallDate'
  | 'elementRecordToken' | 'castRecordId';

export interface ReadClarificationOption {
  label: string;
  value: string;
}

export interface ReadClarification {
  field: ReadClarificationField;
  question: string;
  options: ReadClarificationOption[];
}

export interface ReadExecutionResult {
  reply: VioletReply;
  /** Session-owned clarification data (choices are issued by the session). */
  clarification?: ReadClarification;
  dayDate?: string;
  sceneResult?: { ids: string[]; label: string };
  castIds?: string[];
  /** Canonical element resolved by this read (session remembers it for follow-ups). */
  elementRef?: { category: string; key: string };
  /** Follow-up actions for the answer (session issues button ids); clicking
   *  sends `prompt` as a normal user message. */
  followUps?: { label: string; prompt: string; query: VioletReadQuery }[];
}

export const s = (value: unknown): string => (value == null ? '' : String(value));

export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function ordinalSuffix(value: number): string {
  const abs = Math.abs(value);
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  if (abs % 10 === 1) return `${value}st`;
  if (abs % 10 === 2) return `${value}nd`;
  if (abs % 10 === 3) return `${value}rd`;
  return `${value}th`;
}

export function answer(text: string, extra: Partial<VioletReply> = {}): VioletReply {
  return { kind: 'answer', text, ...extra };
}

export function clarifyReply(text: string): VioletReply {
  return { kind: 'clarify', text };
}

export function clarifyResult(text: string, field: ReadClarificationField, options: ReadClarificationOption[]): ReadExecutionResult {
  return {
    reply: clarifyReply(text),
    clarification: { field, question: text, options },
  };
}

export function unavailable(text: string, extra: Partial<VioletReply> = {}): VioletReply {
  return { kind: 'unavailable', text, ...extra };
}

export function invalid(text: string, extra: Partial<VioletReply> = {}): VioletReply {
  return { kind: 'invalid', text, ...extra };
}

export function fromRefError(resolved: { reply: VioletReply; clarification?: ReadClarification }): ReadExecutionResult {
  return {
    reply: resolved.reply,
    ...(resolved.clarification ? { clarification: resolved.clarification } : {}),
  };
}

export function resolveRefDate(
  ctx: VioletQueryContext,
  raw: string,
  options: ReadExecuteOptions,
  field: ReadClarificationField,
): { date: string; day: any } | { reply: VioletReply; clarification?: ReadClarification } {
  const text = raw.trim();
  const dayNumber = /^day\s+(\d{1,3})$/i.exec(text);
  if (dayNumber) {
    const day = resolveDayNumber(ctx.snap, Number(dayNumber[1]));
    if (!day) return { reply: invalid(`There is no Day ${dayNumber[1]} in the active schedule.`) };
    return { date: day.date, day };
  }
  const resolved = options.resolveDate
    ? options.resolveDate(text)
    : resolveDateFallback(text, ctx.project, options.now);
  if (resolved.kind === 'resolved') {
    return { date: resolved.date, day: findDay(ctx.snap, resolved.date) };
  }
  if (resolved.kind === 'ambiguous') {
    const question = 'Which date did you mean?';
    const choices = resolved.options.map(option => ({ label: option.label, value: option.date }));
    return { reply: clarifyReply(question), clarification: { field, question, options: choices } };
  }
  return { reply: invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day do you mean?') };
}

function resolveDateFallback(raw: string, project: Project, now?: Date): DateResolution {
  return resolveDateLazy(raw, now || new Date());
}

export function dayNoShoot(ctx: VioletQueryContext, date: string): VioletReply {
  const nonShoot = nonShootOn(ctx.project, date);
  if (nonShoot) return answer(`${formatDateKey(date)} is marked “${nonShoot.label}” and is not a shooting day.`);
  return answer(`No shoot is scheduled for ${formatDateKey(date)}.`);
}

export function filterErrorResult(error: FilterRefError): ReadExecutionResult {
  return {
    reply: unavailable(error.message, error.options?.length ? { details: error.options } : {}),
  };
}

export function castRows(entries: { key: string; boardId?: string; name: string; performer?: string }[]) {
  return entries.map(entry => ({
    id: entry.key,
    cells: { id: entry.boardId || entry.key, name: entry.name, performer: entry.performer || '—' },
  }));
}

export function sceneTable(infos: SceneInfo[]) {
  return {
    columns: [
      { key: 'scene', label: 'Scene', width: 190 },
      { key: 'day', label: 'Shoot day', width: 190 },
      { key: 'intExt', label: 'I/E', width: 55, align: 'center' as const },
      { key: 'dayNight', label: 'D/N', width: 75, align: 'center' as const },
      { key: 'location', label: 'Location', width: 135 },
    ],
    rows: infos.map(info => ({
      id: info.scene.id,
      cells: {
        scene: sceneLabel(info.scene),
        day: info.day ? dayHeading(info.day) : 'Unplaced',
        intExt: String(info.scene.intExt || '—'),
        dayNight: String(info.scene.dayNight || '—'),
        location: String(info.scene.location || '—').trim() || '—',
      },
    })),
  };
}

export function sceneInfosForDay(ctx: VioletQueryContext, day: any): SceneInfo[] {
  return day.scenes.filter((entry: any) => !!entry.scene).map((entry: any) => {
    const scene = ctx.project.scenes.find(candidate => candidate.id === entry.scene!.id) || entry.scene!;
    return { scene, day, scheduled: true, callTime: entry.callTime } as SceneInfo;
  });
}

export function contentNames(ctx: VioletQueryContext, ids: string): string {
  return ids.split(',').map(value => value.trim()).filter(Boolean)
    .map(id => {
      const member = (ctx.project.castMembers || []).find(candidate => String(candidate.id) === id);
      return member ? `${member.id}. ${member.name}` : id;
    }).join(', ');
}

export interface DayTimingSummary {
  span: string | null;
  call: string;
  wrap: string;
  notes: string[];
  actualFacts: { id: string; label: string; value: string }[];
}

/** Canonical scheduled vs captured timing (dayTiming is the one owner). */
export function dayTimingSummary(ctx: VioletQueryContext, day: any): DayTimingSummary {
  const timing = dayTiming(ctx.project, day);
  const actual = timing.actual;
  const notes: string[] = [];
  const actualFacts: { id: string; label: string; value: string }[] = [];
  if (actual) {
    const actualCall = actual.call ? displayTime(actual.call) : 'Missing';
    const actualWrap = actual.wrap ? displayTime(actual.wrap) : 'Missing';
    const actualSpan = actual.spanLabel || 'Missing';
    actualFacts.push(
      { id: 'actualCall', label: 'Captured actual call', value: actualCall },
      { id: 'actualWrap', label: 'Captured actual wrap', value: actualWrap },
      { id: 'actualSpan', label: 'Captured actual span', value: actualSpan },
      { id: 'actualStatus', label: 'Daily Report status', value: `${actual.status} · revision ${actual.revision}` },
    );
    notes.push(`Captured Daily Report actuals (${actual.status}, rev ${actual.revision}): call ${actualCall}, wrap ${actualWrap}, span ${actualSpan}. These are reported separately from scheduled times.`);
  } else {
    notes.push('Scheduled timing only; no captured Daily Report actual exists for this day.');
  }
  return {
    span: timing.scheduledLabel,
    call: timing.call || day.callTime,
    wrap: timing.wrap || day.wrap,
    notes,
    actualFacts,
  };
}

export function formatAggregateValue(field: ScopedField, value: number, ctx: VioletQueryContext): string {
  const def = field.def;
  if ((def?.money || (field.scope === 'budget' && /budget(?:Grand|Base|Net|Gross|Atl|Btl|Post|Contingency|Estimated|Cost|Rate|LineTotal|Fringe)/i.test(field.key))) && ctx.reportCtx.budget) {
    return formatMoneyExact(Math.round(value), ctx.reportCtx.budget.settings);
  }
  if (/page/i.test(field.key) || field.key === 'dayTotalPages') return formatPageCount(value);
  if (field.key === 'shootTime' || field.key === 'hours' || field.key === 'hoursText' || field.key === 'breakTime' || field.scope === 'smart' && field.key === 'shootTime') {
    return formatDuration(Math.round(value));
  }
  if (field.key === 'dayCallTime' || field.key === 'dayEnd') {
    const total = ((Math.round(value) % 1440) + 1440) % 1440;
    const h = Math.floor(total / 60);
    const m = total % 60;
    return displayTime(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
  if (field.key === 'budgetPercentOfGrand') return formatNumber(Math.round(value * 10) / 10);
  return formatNumber(value);
}

export function hasActiveFilter(filter: Record<string, unknown> | undefined): boolean {
  return !!filter && Object.values(filter).some(value => value !== undefined && value !== false && value !== '');
}

export { formatDateKey, displayTime };

/** Labels for element categories in count/aggregate prose. */
export function categoryCountNoun(label: string): string {
  const lower = label.toLowerCase();
  return /s$/.test(lower) ? lower : `${lower} items`;
}

/** Icon token for a card: built-in category key or custom category icon name. */
export function categoryCardIcon(project: Project, category: string | undefined): string | undefined {
  if (!category) return undefined;
  const custom = (project.customCategories || []).find(item => item.key === category);
  if (custom) return custom.icon || 'Tag';
  return category;
}
