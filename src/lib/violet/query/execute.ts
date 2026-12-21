/** Execution + deterministic presentation for Violet's typed read queries
 * (RM-517–519). Every path is read-only: no dispatch, no project mutation. */
import type { Project } from '../../../types';
import { computeBudget } from '../../budget/calc';
import { formatPageCount, formatDuration } from '../../utils';
import { sceneLabel } from '../../a11yLabels';
import { getFieldItems } from '../../categories';
import { resolveCategoryWord, resolveElementReference, toElementReference, type ElementReference } from '../references';
import { dayHeading, displayTime, findDay, nonShootOn, snapshotSchedule, type ScheduleSnapshot } from '../project';
import { formatDateKey, resolveDate as resolveDateLazy, type DateResolution } from '../dates';
import { formatMoneyExact, formatNumber } from '../calculate';
import { classifyCastRate, formatRateValue, rateBasisLabel, rateCompareLabel } from '../castRates';
import { linksForElement, scenesByNumber, scenesForElement, daysForElement, type SceneInfo } from '../queries';
import { resolveDayNumber } from '../references';
import { turnaroundBetween, explainElementCall } from '../calls';
import { resolveDepartmentName, crewForDepartment } from '../queries';
import { compareDaysData } from '../comparisons';
import type { VioletCard, VioletTable } from '../cards';
import type { VioletReply } from '../types';
import type { VioletReadQuery } from './types';
import type { VioletQueryContext } from './context';
import type { ScopedField } from './fieldCatalog';
import { findScopedField, fieldsForSubject } from './fieldCatalog';
import {
  aggregateNumbers, applyFilter, budgetLines, canonicalCategory, countElementScenes,
  filterSceneInfos, resolveItems, subjectCategory, type SubjectKey,
} from './aggregate';
import type { ReportSceneInfo } from '../../reportData';
import { getElementsFor } from '../../reportData';

export interface ReadExecuteOptions {
  now?: Date;
  resolveDate?: (raw: string) => DateResolution;
}

export interface ReadExecutionResult {
  reply: VioletReply;
  dayDate?: string;
  sceneResult?: { ids: string[]; label: string };
  castIds?: string[];
}

const s = (value: unknown): string => (value == null ? '' : String(value));

function answer(text: string, extra: Partial<VioletReply> = {}): VioletReply {
  return { kind: 'answer', text, ...extra };
}

function clarify(text: string, choices?: string[]): VioletReply {
  return { kind: 'clarify', text, ...(choices?.length ? { choices: choices.map((label, index) => ({ id: `qchoice-${index}`, label, value: label })) } : {}) };
}

function unavailable(text: string, extra: Partial<VioletReply> = {}): VioletReply {
  return { kind: 'unavailable', text, ...extra };
}

function invalid(text: string, extra: Partial<VioletReply> = {}): VioletReply {
  return { kind: 'invalid', text, ...extra };
}

function resolveRefDate(ctx: VioletQueryContext, raw: string, options: ReadExecuteOptions): { date: string; day: any } | { reply: VioletReply } {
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
    return { reply: clarify('Which date did you mean?', resolved.options.map(option => option.label)) };
  }
  return { reply: invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day do you mean?') };
}

function resolveDateFallback(raw: string, project: Project, now?: Date): DateResolution {
  // Lazy import-free path: use dates.resolveDate via local require-free import.
  // (The session always injects its canonical resolver; this supports direct
  // headless engine tests.)
  const dayNumber = /^day\s+(\d{1,3})$/i.exec(raw.trim());
  if (dayNumber) {
    const day = resolveDayNumber(snapshotSchedule(project), Number(dayNumber[1]));
    if (!day) return { kind: 'invalid', message: `There is no Day ${dayNumber[1]} in the active schedule.` };
    return { kind: 'resolved', date: day.date };
  }
  return resolveDateLazy(raw, now || new Date());
}


function dayNoShoot(project: Project, date: string): VioletReply {
  const nonShoot = nonShootOn(project, date);
  if (nonShoot) return answer(`${formatDateKey(date)} is marked “${nonShoot.label}” and is not a shooting day.`);
  return answer(`No shoot is scheduled for ${formatDateKey(date)}.`);
}

function castRows(entries: { key: string; boardId?: string; name: string; performer?: string }[]) {
  return entries.map(entry => ({
    id: entry.key,
    cells: { id: entry.boardId || entry.key, name: entry.name, performer: entry.performer || '—' },
  }));
}

function sceneTable(infos: SceneInfo[]) {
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

function sceneInfosForTable(ctx: VioletQueryContext, infos: ReportSceneInfo[]): SceneInfo[] {
  return infos.map(info => ({
    scene: info.scene,
    ...(info.sectionIndex >= 0 && info.date ? { day: findDay(ctx.snap, info.date) } : {}),
    scheduled: info.sectionIndex >= 0 && !!info.date,
    ...(info.callTime ? { callTime: info.callTime } : {}),
  }));
}

function daySceneInfos(ctx: VioletQueryContext, day: any): SceneInfo[] {
  return day.scenes.filter((entry: any) => !!entry.scene).map((entry: any) => {
    const scene = ctx.project.scenes.find(candidate => candidate.id === entry.scene!.id) || entry.scene!;
    return { scene, day, scheduled: true, callTime: entry.callTime } as SceneInfo;
  });
}

function dayFacts(ctx: VioletQueryContext, day: any) {
  const timing = dayTimingSafe(ctx, day);
  const crewCount = day.crew.filter((entry: any) => !entry.noCall).length;
  const location = day.masterLocation?.name || (day.sceneLocations || []).join(', ') || 'Unset';
  return [
    { id: 'date', label: 'Date', value: formatDateKey(day.date) },
    { id: 'call', label: 'Call', value: displayTime(day.callTime) },
    { id: 'wrap', label: 'Wrap', value: day.wrap ? displayTime(day.wrap) : 'Missing' },
    { id: 'span', label: 'Scheduled span', value: timing || 'Missing' },
    { id: 'scenes', label: 'Scenes', value: String(day.scenes.filter((entry: any) => !!entry.scene).length) },
    { id: 'cast', label: 'Cast', value: String(day.cast.length) },
    { id: 'crew', label: 'Crew', value: String(crewCount) },
    { id: 'location', label: 'Location', value: location },
    { id: 'warnings', label: 'Rule warnings', value: day.violations?.length ? String(day.violations.length) : 'None' },
  ];
}

function dayTimingSafe(ctx: VioletQueryContext, day: any): string | null {
  const call = /^(\d{1,2}):(\d{2})/.exec(day.callTime || '');
  const wrap = /^(\d{1,2}):(\d{2})/.exec(day.wrap || '');
  if (!call || !wrap) return null;
  const start = Number(call[1]) * 60 + Number(call[2]);
  let end = Number(wrap[1]) * 60 + Number(wrap[2]);
  if (end < start) end += 1440;
  return formatDuration(end - start);
}

function contentNames(ctx: VioletQueryContext, ids: string): string {
  return ids.split(',').map(value => value.trim()).filter(Boolean)
    .map(id => {
      const member = (ctx.project.castMembers || []).find(candidate => String(candidate.id) === id);
      return member ? `${member.id}. ${member.name}` : id;
    }).join(', ');
}

function sceneRecordResult(ctx: VioletQueryContext, sceneId: string, label: string): ReadExecutionResult {
  const info = ctx.sceneInfoById.get(sceneId);
  if (!info) return { reply: unavailable('That scene is no longer in the project.') };
  const day = info.sectionIndex >= 0 && info.date ? findDay(ctx.snap, info.date) : undefined;
  const facts = [
    { id: 'scene', label: 'Scene', value: sceneLabel(info.scene) },
    { id: 'description', label: 'Description', value: info.scene.description || '—' },
    { id: 'intExt', label: 'I/E', value: s(info.scene.intExt) || '—' },
    { id: 'dayNight', label: 'D/N', value: s(info.scene.dayNight) || '—' },
    { id: 'set', label: 'Set', value: s(info.scene.set) || 'Not set' },
    { id: 'location', label: 'Location', value: s(info.scene.location) || 'Not set' },
    { id: 'pages', label: 'Pages', value: formatPageCount(Number(info.scene.pageCountDecimal) || 0) },
    { id: 'cast', label: 'Cast', value: contentNames(ctx, info.scene.cast || '') || 'None' },
    { id: 'day', label: 'Shoot day', value: day ? dayHeading(day) : 'Unplaced (Boneyard)' },
    { id: 'call', label: 'Call', value: day && info.callTime ? displayTime(info.callTime) : '—' },
  ];
  const text = `${sceneLabel(info.scene)} — ${s(info.scene.intExt) || '—'} ${s(info.scene.dayNight) || '—'} · ${s(info.scene.set) || 'no set'} · ${s(info.scene.location) || 'no location'} · ${formatPageCount(Number(info.scene.pageCountDecimal) || 0)} pages${day ? ` on ${dayHeading(day)}` : ' (unplaced in the Boneyard)'}.`;
  return {
    reply: answer(text, {
      source: day ? `Breakdown / Schedule › ${ctx.snap.versionName} · ${dayHeading(day)}` : `Breakdown › Scene ${info.scene.sceneNumber}`,
      card: { kind: 'record', title: sceneLabel(info.scene), facts },
    }),
    ...(day ? { dayDate: day.date } : {}),
    sceneResult: { ids: [sceneId], label: label || sceneLabel(info.scene) },
  };
}

function sceneAttrResult(ctx: VioletQueryContext, sceneId: string, attr: string): ReadExecutionResult {
  const info = ctx.sceneInfoById.get(sceneId);
  if (!info) return { reply: unavailable('That scene is no longer in the project.') };
  const day = info.sectionIndex >= 0 && info.date ? findDay(ctx.snap, info.date) : undefined;
  const label = sceneLabel(info.scene);
  if (attr === 'cast') {
    const castIds = getFieldItems('cast', info.scene.cast, ctx.project.customCategories);
    const members = ctx.project.castMembers || [];
    const rows = castIds.map(id => {
      const member = members.find(candidate => String(candidate.id) === String(id));
      return { id: String(id), cells: { id: String(id), name: member?.name || 'Unknown cast', performer: member?.performer || '—' } };
    });
    return {
      reply: answer(rows.length ? `${rows.length} cast member${rows.length === 1 ? '' : 's'} tagged in ${label}.` : `No cast is tagged in ${label}.`, {
        source: `Breakdown › Scene ${info.scene.sceneNumber}`,
        card: {
          kind: 'collection', title: `${label} · Cast`,
          table: {
            columns: [{ key: 'id', label: 'Board ID', width: 70, align: 'center' }, { key: 'name', label: 'Cast', width: 190 }, { key: 'performer', label: 'Performer', width: 170 }],
            rows, total: rows.length, offset: 0, empty: 'No cast is tagged in this scene.',
          },
          notes: [...(info.scene.description ? [info.scene.description] : []), day ? `Scheduled: ${dayHeading(day)}` : 'Unplaced on the stripboard'],
        },
      }),
      ...(day ? { dayDate: day.date } : {}),
      sceneResult: { ids: [sceneId], label: `${label} · Cast` },
      castIds,
    };
  }
  if (attr === 'props') {
    const raw = s(info.scene.props).trim();
    return {
      reply: answer(raw ? `${label} props: ${raw}.` : `${label} has no props tagged.`, {
        source: `Breakdown › Scene ${info.scene.sceneNumber}`,
        card: { kind: 'record', title: `${label} · Props`, facts: [{ id: 'props', label: 'Props', value: raw || 'None' }] },
      }),
      ...(day ? { dayDate: day.date } : {}),
      sceneResult: { ids: [sceneId], label: `${label} · Props` },
    };
  }
  const map: Record<string, { key: string; label: string; value: string }> = {
    location: { key: 'location', label: 'Location', value: s(info.scene.location) || 'Not set' },
    set: { key: 'set', label: 'Set', value: s(info.scene.set) || 'Not set' },
    pages: { key: 'pages', label: 'Pages', value: formatPageCount(Number(info.scene.pageCountDecimal) || 0) },
    'page count': { key: 'pages', label: 'Pages', value: formatPageCount(Number(info.scene.pageCountDecimal) || 0) },
    description: { key: 'description', label: 'Description', value: s(info.scene.description) || '—' },
    day: { key: 'day', label: 'Shoot day', value: day ? dayHeading(day) : 'Unplaced (Boneyard)' },
    date: { key: 'date', label: 'Date', value: day ? formatDateKey(day.date) : 'Unplaced (Boneyard)' },
    call: { key: 'call', label: 'Call time', value: day && info.callTime ? displayTime(info.callTime) : 'Not scheduled' },
    duration: { key: 'duration', label: 'Duration', value: info.durationMin ? formatDuration(info.durationMin) : 'Not set' },
  };
  const hit = map[attr] || map.location;
  return {
    reply: answer(`${label} ${hit.label.toLowerCase()} is ${hit.value}.`, {
      source: `Breakdown › Scene ${info.scene.sceneNumber}`,
      card: { kind: 'record', title: `${label} · ${hit.label}`, facts: [{ id: hit.key, label: hit.label, value: hit.value }] },
    }),
    ...(day ? { dayDate: day.date } : {}),
    sceneResult: { ids: [sceneId], label },
  };
}

function roleResult(ctx: VioletQueryContext, rolePhrase: string, dateRef: string | undefined, options: ReadExecuteOptions): ReadExecutionResult {
  const phrase = rolePhrase.trim().replace(/^the\s+/i, '').toLowerCase();
  const roles = ctx.project.crewRoles || [];
  const compact = phrase.replace(/[^a-z0-9]/g, '');
  const exact = roles.filter(role => role.label.trim().toLowerCase() === phrase || role.key.toLowerCase() === phrase || role.key.toLowerCase() === compact);
  if (exact.length > 1) return { reply: unavailable(`“${rolePhrase}” matches more than one crew role.`, { details: exact.map(role => role.label) }) };
  if (exact.length === 0) {
    const available = roles.slice(0, 8).map(role => role.label);
    return { reply: unavailable(`No crew role matches “${rolePhrase}”.`, available.length ? { details: [`Known roles: ${available.join(', ')}.`] } : {}) };
  }
  const role = exact[0];
  let day: any;
  if (dateRef) {
    const resolved = resolveRefDate(ctx, dateRef, options);
    if ('reply' in resolved) return { reply: resolved.reply };
    if (!resolved.day) return { reply: dayNoShoot(ctx.project, resolved.date), dayDate: resolved.date };
    day = resolved.day;
  }
  const scheduledIds = day ? new Set(day.crew.map((entry: any) => entry.person.id)) : null;
  const people = (ctx.project.crew?.[role.key] || []).filter(person => !scheduledIds || scheduledIds.has(person.id));
  const names = people.map(person => person.name).join(', ');
  return {
    reply: answer(people.length ? `${role.label}${day ? ` on ${dayHeading(day)}` : ''}: ${names}.` : `No crew is assigned to ${role.label}${day ? ` on ${dayHeading(day)}` : ''}.`, {
      source: `Crew › ${ctx.project.title || 'project'}${day ? ` · ${dayHeading(day)}` : ''}`,
      card: {
        kind: 'record', title: `${role.label}${day ? ` · ${dayHeading(day)}` : ''}`,
        facts: [
          { id: 'role', label: 'Role', value: role.label },
          { id: 'crew', label: 'Crew', value: names || 'None' },
          ...(day ? [{ id: 'date', label: 'Date', value: formatDateKey(day.date) }] : []),
        ],
      },
    }),
    ...(day ? { dayDate: day.date } : {}),
  };
}

function departmentResult(ctx: VioletQueryContext, departmentPhrase: string, dateRef: string | undefined, options: ReadExecuteOptions): ReadExecutionResult {
  if (/^(?:the\s+)?cast$/i.test(departmentPhrase.trim())) {
    const roster = ctx.project.castMembers || [];
    const rows = roster.map(member => ({ id: String(member.id), cells: { id: String(member.id), name: member.name || '—', performer: member.performer || '—' } }));
    return {
      reply: answer(roster.length ? `${roster.length} cast member${roster.length === 1 ? '' : 's'} on the roster.` : 'No cast members are on the roster.', {
        source: `Breakdown › Cast › ${ctx.project.title || 'project'}`,
        card: {
          kind: 'collection', title: 'Cast roster',
          table: {
            columns: [{ key: 'id', label: 'Board ID', width: 70, align: 'center' }, { key: 'name', label: 'Cast', width: 190 }, { key: 'performer', label: 'Performer', width: 170 }],
            rows, total: rows.length, offset: 0, empty: 'No cast members are on the roster.',
          },
          notes: ['“Cast” is the element category; “Casting” is the crew department.'],
        },
      }),
      castIds: roster.map(member => String(member.id)),
    };
  }
  const resolution = resolveDepartmentName(ctx.project, departmentPhrase);
  if (resolution.kind === 'ambiguous') return { reply: unavailable(`“${departmentPhrase}” matches more than one crew department.`, { details: resolution.matches }) };
  if (resolution.kind === 'not_found') return { reply: unavailable(`No crew department matches “${departmentPhrase}”.`) };
  let day: any;
  if (dateRef) {
    const resolved = resolveRefDate(ctx, dateRef, options);
    if ('reply' in resolved) return { reply: resolved.reply };
    if (!resolved.day) return { reply: dayNoShoot(ctx.project, resolved.date), dayDate: resolved.date };
    day = resolved.day;
  }
  const department = resolution.name;
  const allCrew = crewForDepartment(ctx.project, department);
  const scheduledIds = day ? new Set(day.crew.map((entry: any) => entry.person.id)) : null;
  const crew = scheduledIds ? allCrew.filter(entry => scheduledIds.has(entry.personId)) : allCrew;
  const rows = crew.map(entry => ({ id: entry.personId, cells: { role: entry.role, name: entry.name } }));
  return {
    reply: answer(crew.length
      ? `${crew.length} crew member${crew.length === 1 ? '' : 's'} in ${department}${day ? ` on ${dayHeading(day)}` : ''}: ${crew.map(entry => entry.name).join(', ')}.`
      : `No ${department} crew are assigned${day ? ` on ${dayHeading(day)}` : ''}.`, {
      source: `Crew › ${ctx.project.title || 'project'}${day ? ` · ${dayHeading(day)}` : ''}`,
      card: {
        kind: 'collection', title: `${department} · Crew${day ? ` · ${dayHeading(day)}` : ''}`,
        table: {
          columns: [{ key: 'role', label: 'Role', width: 190 }, { key: 'name', label: 'Crew', width: 190 }],
          rows, total: rows.length, offset: 0, empty: 'No crew are assigned to this department.',
        },
        notes: [
          ...(day ? [`Day scope: ${dayHeading(day)}; showing only ${department} crew scheduled that day.`] : []),
          'Department tags on elements are associations and do not propagate into scenes.',
        ],
      },
    }),
    ...(day ? { dayDate: day.date } : {}),
  };
}

function executeDay(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'daySummary' | 'dayAttr' }>, options: ReadExecuteOptions): ReadExecutionResult {
  const resolved = resolveRefDate(ctx, query.dateRef, options);
  if ('reply' in resolved) return { reply: resolved.reply };
  if (!resolved.day) return { reply: dayNoShoot(ctx.project, resolved.date), dayDate: resolved.date };
  const day = resolved.day;
  const attr = query.kind === 'daySummary' ? undefined : query.attr;
  if (!attr) {
    const facts = dayFacts(ctx, day);
    const warnings = (day.violations || []).map((violation: any) => violation.message);
    return {
      reply: answer(`${dayHeading(day)}: ${displayTime(day.callTime)} call, ${day.wrap ? displayTime(day.wrap) : 'no wrap'} wrap, ${day.scenes.filter((entry: any) => !!entry.scene).length} scenes, ${day.cast.length} cast, ${day.crew.filter((entry: any) => !entry.noCall).length} crew, ${day.violations?.length ? `${day.violations.length} rule warning${day.violations.length === 1 ? '' : 's'}` : 'no rule warnings'}.`, {
        source: `Production › Day Manager › ${dayHeading(day)} · Schedule ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
        card: {
          kind: 'record', title: dayHeading(day), facts,
          notes: [day.masterLocation?.name ? `Master location: ${day.masterLocation.name}.` : 'Master location: unset.',
            `Scenes: ${day.scenes.map((entry: any) => entry.scene ? sceneLabel(entry.scene) : '').filter(Boolean).join(', ') || 'None'}`,
            `Cast: ${day.cast.map((entry: any) => entry.name).join(', ') || 'None'}`],
          ...(warnings.length ? { warnings } : {}),
        },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'call') {
    return {
      reply: answer(`${dayHeading(day)} starts at ${displayTime(day.callTime)}.`, {
        details: [`Date: ${formatDateKey(day.date)}`, `Scenes scheduled: ${day.scenes.length}`],
        source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.snap.versionName}`,
        card: { kind: 'record', title: dayHeading(day), facts: [{ id: 'date', label: 'Date', value: formatDateKey(day.date) }, { id: 'call', label: 'Day call', value: displayTime(day.callTime) }, { id: 'scenes', label: 'Scenes scheduled', value: String(day.scenes.length) }] },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'wrap') {
    const facts = [
      { id: 'call', label: 'Call', value: displayTime(day.callTime) },
      { id: 'wrap', label: 'Wrap', value: day.wrap ? displayTime(day.wrap) : 'Missing' },
      { id: 'span', label: 'Scheduled span', value: dayTimingSafe(ctx, day) || 'Missing' },
    ];
    return {
      reply: answer(day.wrap ? `${dayHeading(day)} wraps at ${displayTime(day.wrap)}.` : `${dayHeading(day)} has no scheduled wrap.`, {
        source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.snap.versionName}`,
        card: { kind: 'record', title: dayHeading(day), facts },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'hours') {
    const span = dayTimingSafe(ctx, day);
    return {
      reply: answer(span ? `${dayHeading(day)} is scheduled for ${span}.` : `${dayHeading(day)} has missing call/wrap timing.`, {
        source: `Production › Day Manager › ${dayHeading(day)}`,
        card: { kind: 'record', title: dayHeading(day), facts: [{ id: 'span', label: 'Scheduled span', value: span || 'Missing' }, { id: 'call', label: 'Call', value: displayTime(day.callTime) }, { id: 'wrap', label: 'Wrap', value: day.wrap ? displayTime(day.wrap) : 'Missing' }] },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'location') {
    const master = day.masterLocation?.name || '';
    const sceneLocations = day.sceneLocations || [];
    const facts = [
      { id: 'master', label: 'Master location', value: master || 'Unset' },
      { id: 'scene', label: 'Scene locations', value: sceneLocations.join(', ') || 'None' },
    ];
    return {
      reply: answer(master ? `Master location for ${dayHeading(day)} is ${master}.` : `No master location is set for ${dayHeading(day)}${sceneLocations.length ? `; scene locations: ${sceneLocations.join(', ')}.` : '.'}`, {
        source: `Production › Day Manager › ${dayHeading(day)} · Locations`,
        card: { kind: 'record', title: `${dayHeading(day)} · Location`, facts },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'conflicts') {
    const violations = day.violations || [];
    return {
      reply: answer(violations.length ? `${violations.length} rule warning${violations.length === 1 ? '' : 's'} on ${dayHeading(day)}.` : `No rule warnings on ${dayHeading(day)}.`, {
        source: `Schedule ${ctx.snap.versionName} · Rule warnings`,
        result: { value: violations.length, display: String(violations.length) },
        card: {
          kind: 'checklist', title: `Conflicts · ${dayHeading(day)}`,
          items: violations.length
            ? violations.map((violation: any, index: number) => ({ id: `${day.date}:${index}`, label: violation.ruleType || 'Rule warning', detail: violation.message, ok: false }))
            : [{ id: 'clear', label: 'No rule warnings', ok: true }],
        },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'budget') {
    if (!ctx.project.budget) return { reply: unavailable('This project has no budget yet.'), dayDate: day.date };
    const model = computeBudget(ctx.project);
    if (!model) return { reply: unavailable('This project has no budget version to read.'), dayDate: day.date };
    const net = formatMoneyExact(model.totals.netTotalCents, model.settings);
    const gross = formatMoneyExact(model.totals.grossTotalCents, model.settings);
    const facts = [
      { id: 'net', label: 'Net estimate', value: net },
      { id: 'gross', label: 'Gross estimate', value: gross },
      { id: 'allocation', label: 'Day allocation', value: 'Not allocated per day' },
      ...(model.totalsIncomplete ? [{ id: 'status', label: 'Status', value: 'Totals incomplete (formula errors)' }] : []),
    ];
    return {
      reply: answer(`Budget is tracked by version, not allocated per day; ${dayHeading(day)} has no inferred day budget. Current net estimate is ${net}.`, {
        source: `Budget › ${model.version.name} · project estimate`,
        details: [`Gross estimate: ${gross}`, 'No per-day budget allocation is inferred from the active version.'],
        card: { kind: 'record', title: `Budget overview · ${dayHeading(day)}`, facts, notes: ['Violet shows the active budget totals only; it never invents a per-day allocation.'] },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'cast') {
    const entries = day.cast.map((entry: any) => ({ key: entry.key, boardId: entry.boardId, name: entry.name, performer: entry.performer }));
    const rows = castRows(entries);
    return {
      reply: answer(entries.length ? `${entries.length} cast member${entries.length === 1 ? '' : 's'} scheduled on ${dayHeading(day)}.` : `No cast are scheduled on ${dayHeading(day)}.`, {
        source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.project.title || 'project'}`,
        card: {
          kind: 'collection', title: `Cast · ${dayHeading(day)}`,
          table: {
            columns: [{ key: 'id', label: 'Board ID', width: 70, align: 'center' }, { key: 'name', label: 'Cast', width: 190 }, { key: 'performer', label: 'Performer', width: 170 }],
            rows, total: rows.length, offset: 0, empty: 'No cast are scheduled for this day.',
          },
        },
      }),
      dayDate: day.date,
      castIds: entries.map((entry: any) => entry.key),
    };
  }
  if (attr === 'crew') {
    const crew = day.crew.filter((entry: any) => !entry.noCall);
    const roleLabels = new Map((ctx.project.crewRoles || []).map(role => [role.key, role.label]));
    const rows = crew.map((entry: any) => ({
      id: entry.slotId,
      cells: { role: roleLabels.get(entry.role) || entry.dept || entry.role, name: entry.person.name, call: entry.resolvedCall ? displayTime(entry.resolvedCall) : '—' },
    }));
    return {
      reply: answer(crew.length ? `${crew.length} crew member${crew.length === 1 ? '' : 's'} scheduled on ${dayHeading(day)}.` : `No crew are scheduled on ${dayHeading(day)}.`, {
        source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.project.title || 'project'}`,
        card: {
          kind: 'collection', title: `Crew · ${dayHeading(day)}`,
          table: {
            columns: [{ key: 'role', label: 'Role', width: 170 }, { key: 'name', label: 'Crew', width: 190 }, { key: 'call', label: 'Call', width: 100, align: 'center' }],
            rows, total: rows.length, offset: 0, empty: 'No crew are scheduled for this day.',
          },
        },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'roster') {
    const roleLabels = new Map((ctx.project.crewRoles || []).map(role => [role.key, role.label]));
    const crew = day.crew.filter((entry: any) => !entry.noCall)
      .map((entry: any) => `${entry.person.name} (${roleLabels.get(entry.role) || entry.dept || entry.role})`);
    const cast = day.cast.map((entry: any) => entry.name);
    return {
      reply: answer(`${cast.length} cast · ${crew.length} crew\n${dayHeading(day)}`, {
        details: [
          crew.length ? `Crew (${crew.length}): ${crew.join(', ')}` : 'Crew: none assigned',
          cast.length ? `Cast (${cast.length}): ${cast.join(', ')}` : 'Cast: none scheduled',
        ],
        source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.project.title || 'project'}`,
        card: {
          kind: 'collection', title: dayHeading(day),
          table: {
            columns: [{ key: 'group', label: 'Group', width: 100 }, { key: 'names', label: 'Assigned', width: 340 }],
            rows: [
              { id: 'crew', cells: { group: `Crew · ${crew.length}`, names: crew.join(', ') || 'None assigned' } },
              { id: 'cast', cells: { group: `Cast · ${cast.length}`, names: cast.join(', ') || 'None scheduled' } },
            ],
            total: 2, offset: 0, empty: '',
          },
        },
      }),
      dayDate: day.date,
      castIds: day.cast.map((entry: any) => entry.key),
    };
  }
  // scenes
  const infos = daySceneInfos(ctx, day);
  return {
    reply: answer(`${dayHeading(day)} has ${infos.length} scene${infos.length === 1 ? '' : 's'} scheduled.`, {
      source: `Schedule › ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
      card: {
        kind: 'collection', title: dayHeading(day),
        table: { ...sceneTable(infos), total: infos.length, offset: 0, empty: 'No scenes are scheduled for this day.' },
      },
    }),
    dayDate: day.date,
    sceneResult: { ids: infos.map(info => info.scene.id), label: dayHeading(day) },
  };
}

function executeCast(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'castRecord' }>, options: ReadExecuteOptions): ReadExecutionResult {
  const member = (ctx.project.castMembers || []).find(candidate => String(candidate.id) === String(query.id));
  if (!member) return { reply: unavailable(`No cast member is numbered ${query.id}.`) };
  const label = `${member.id}. ${member.name || 'Cast'}`;
  const ref: ElementReference = toElementReference(ctx.project, 'cast', member as any);
  const scenes = scenesForElement(ctx.project, ctx.snap, ref);
  const days = daysForElement(ctx.project, ctx.snap, ref);
  if (!query.attr) {
    const classification = classifyCastRate(ctx.project, member);
    const rateText = classification.state === 'known'
      ? rateCompareLabel(classification.term)
      : classification.state === 'redacted'
        ? 'Redacted'
        : classification.state === 'missing'
          ? 'Not recorded'
          : classification.reason;
    const unplaced = scenes.filter(info => !info.scheduled).length;
    return {
      reply: answer(`${label} — ${member.performer ? `played by ${member.performer}; ` : ''}rate ${rateText}; ${scenes.length} scene${scenes.length === 1 ? '' : 's'} (${unplaced} unplaced) across ${days.length} shoot day${days.length === 1 ? '' : 's'}.`, {
        source: `Breakdown › Cast › ${ctx.project.title || 'project'}`,
        card: {
          kind: 'record', title: `${label} · Cast`,
          facts: [
            { id: 'boardId', label: 'Board ID', value: String(member.id) },
            { id: 'name', label: 'Cast', value: member.name || '—' },
            { id: 'performer', label: 'Performer', value: member.performer || 'Not recorded' },
            { id: 'rate', label: 'Rate', value: rateText },
            { id: 'scenes', label: 'Scenes', value: `${scenes.length} (${unplaced} unplaced)` },
            { id: 'days', label: 'Shoot days', value: String(days.length) },
          ],
        },
      }),
      castIds: [String(member.id)],
      sceneResult: { ids: scenes.map(info => info.scene.id), label: `${label} · Scenes` },
    };
  }
  if (query.attr === 'scenes') {
    const infos = scenes;
    const unplaced = infos.filter(info => !info.scheduled).length;
    return {
      reply: answer(infos.length ? `${label} appears in ${infos.length} scene${infos.length === 1 ? '' : 's'}${unplaced ? ` (${unplaced} unplaced in the Boneyard)` : ''}.` : `No scene includes ${label}.`, {
        source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
        card: {
          kind: 'collection', title: `${label} · Scenes`,
          table: { ...sceneTable(infos), total: infos.length, offset: 0, empty: 'No scenes include this cast member.' },
          notes: unplaced ? [`${unplaced} of these scene${unplaced === 1 ? ' is' : 's are'} unplaced on the stripboard.`] : [],
        },
      }),
      castIds: [String(member.id)],
      sceneResult: { ids: infos.map(info => info.scene.id), label: `${label} · Scenes` },
    };
  }
  if (query.attr === 'days') {
    const rows = days.map(day => ({
      id: `${day.sectionIndex}:${day.date}`,
      cells: { day: dayHeading(day), call: displayTime(day.callTime), scenes: String(day.scenes.length) },
    }));
    return {
      reply: answer(days.length ? `${label} works on ${days.length} shoot day${days.length === 1 ? '' : 's'}.` : `${label} is not scheduled on any shoot day.`, {
        source: `Schedule › ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
        card: {
          kind: 'collection', title: `${label} · Shooting days`,
          table: {
            columns: [{ key: 'day', label: 'Shoot day', width: 260 }, { key: 'call', label: 'Call', width: 110, align: 'center' }, { key: 'scenes', label: 'Scenes', width: 80, align: 'right' }],
            rows, total: days.length, offset: 0, empty: 'No shoot days include this cast member.',
          },
        },
      }),
      castIds: [String(member.id)],
    };
  }
  if (query.attr === 'performer') {
    const performer = String(member.performer || '').trim();
    return {
      reply: answer(performer ? `${label} is played by ${performer}.` : `No performer is recorded for ${label}.`, {
        source: 'Breakdown › Cast',
        card: { kind: 'record', title: `${label} · Performer`, facts: [{ id: 'cast', label: 'Cast', value: label }, { id: 'performer', label: 'Performer', value: performer || 'Not recorded' }] },
      }),
      castIds: [String(member.id)],
    };
  }
  if (query.attr === 'rate') {
    const classification = classifyCastRate(ctx.project, member);
    if (classification.state === 'known') {
      return {
        reply: answer(`${label}: ${rateCompareLabel(classification.term)}${classification.term.assumedProjectCurrency ? ' (assumed project base currency)' : ''}.`, {
          source: `Cast bookings › ${ctx.project.title || 'project'}`,
          card: {
            kind: 'record', title: `${label} · Rate`,
            facts: [
              { id: 'rate', label: 'Rate', value: `${classification.term.currency} ${formatRateValue(classification.term.value)}` },
              { id: 'basis', label: 'Basis', value: rateBasisLabel(classification.term.unit) },
              { id: 'source', label: 'Source', value: classification.term.source === 'structured' ? 'Structured' : 'Booking' },
            ],
            notes: ['Read-only booking rate; no pay is posted.'],
          },
        }),
        castIds: [String(member.id)],
      };
    }
    return {
      reply: answer(classification.state === 'redacted' ? `${label}: booking rate is redacted or hidden.` : `${label}: ${classification.reason}`, {
        source: `Cast bookings › ${ctx.project.title || 'project'}`,
        card: { kind: 'record', title: `${label} · Rate`, facts: [{ id: 'rate', label: 'Rate', value: classification.state === 'missing' ? 'Not recorded' : 'Unavailable' }, { id: 'reason', label: 'Reason', value: classification.reason }] },
      }),
      castIds: [String(member.id)],
    };
  }
  // call
  if (!query.dateRef) return { reply: clarify(`Which day should I check ${label}'s call on?`, ['Day 1', 'Day 2']) };
  const resolved = resolveRefDate(ctx, query.dateRef, options);
  if ('reply' in resolved) return { reply: resolved.reply };
  if (!resolved.day) return { reply: dayNoShoot(ctx.project, resolved.date), dayDate: resolved.date };
  const explanation = explainElementCall(ctx.project, resolved.day, ref);
  if ('message' in explanation) return { reply: unavailable(`${dayHeading(resolved.day)}: ${explanation.message}`), dayDate: resolved.day.date };
  const steps = [
    `Anchor: first scene call ${displayTime(explanation.anchor)}${explanation.added ? ' (added to the day)' : ''}`,
    ...explanation.stages.map(stage => `${stage.label}: ${stage.time ? displayTime(stage.time) : 'Missing'}${stage.source === 'override' ? ` · override ${stage.expr || ''}` : ' · computed'}`),
    `Day base call: ${displayTime(resolved.day.callTime)}`,
  ];
  return {
    reply: answer(explanation.earliest ? `${label} starts at ${displayTime(explanation.earliest)} on ${dayHeading(resolved.day)}.` : `${label} has no resolved call stages on ${dayHeading(resolved.day)}.`, {
      details: steps,
      source: `Call Times › ${dayHeading(resolved.day)}`,
      card: {
        kind: 'record', title: `${label} · Call · ${dayHeading(resolved.day)}`,
        facts: [
          { id: 'cast', label: 'Cast', value: label },
          { id: 'day', label: 'Day', value: dayHeading(resolved.day) },
          { id: 'call', label: 'Earliest call', value: explanation.earliest ? displayTime(explanation.earliest) : 'Missing' },
        ],
        notes: ['Scheduled calls only; captured actual hours come from Daily Reports and are not changed here.'],
      },
    }),
    dayDate: resolved.day.date,
    castIds: [String(member.id)],
  };
}

function executeElement(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'elementRecord' }>): ReadExecutionResult {
  const category = resolveCategoryWord(ctx.project, query.category) || query.category;
  const resolved = resolveElementReference(ctx.project, query.token, { category });
  if (resolved.kind === 'ambiguous') return { reply: unavailable(`“${query.token}” matches more than one ${category}.`, { details: resolved.options.map(option => option.label) }) };
  if (resolved.kind === 'not_found') return { reply: unavailable(resolved.message) };
  const ref = resolved.ref;
  const infos = scenesForElement(ctx.project, ctx.snap, ref);
  const days = daysForElement(ctx.project, ctx.snap, ref);
  const links = linksForElement(ctx.project, ref);
  if (query.attr === 'scenes') {
    const unplaced = infos.filter(info => !info.scheduled).length;
    return {
      reply: answer(infos.length ? `${ref.label} appears in ${infos.length} scene${infos.length === 1 ? '' : 's'}${unplaced ? ` (${unplaced} unplaced)` : ''}.` : `No scene includes ${ref.label}.`, {
        source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
        card: { kind: 'collection', title: `${ref.label} · Scenes`, table: { ...sceneTable(infos), total: infos.length, offset: 0, empty: 'No scenes include this element.' }, ...(unplaced ? { notes: [`${unplaced} unplaced on the stripboard.`] } : {}) },
      }),
      sceneResult: { ids: infos.map(info => info.scene.id), label: `${ref.label} · Scenes` },
    };
  }
  if (query.attr === 'days') {
    const rows = days.map(day => ({ id: `${day.sectionIndex}:${day.date}`, cells: { day: dayHeading(day), call: displayTime(day.callTime), scenes: String(day.scenes.length) } }));
    return {
      reply: answer(days.length ? `${ref.label} works on ${days.length} shoot day${days.length === 1 ? '' : 's'}.` : `${ref.label} is not scheduled on any shoot day.`, {
        source: `Schedule › ${ctx.snap.versionName}`,
        card: { kind: 'collection', title: `${ref.label} · Shooting days`, table: { columns: [{ key: 'day', label: 'Shoot day', width: 260 }, { key: 'call', label: 'Call', width: 110, align: 'center' }, { key: 'scenes', label: 'Scenes', width: 80, align: 'right' }], rows, total: rows.length, offset: 0, empty: 'No shoot days include this element.' } },
      }),
    };
  }
  if (query.attr === 'links') {
    const rows = links.map(row => ({ id: row.id + row.direction, cells: { direction: row.direction === 'out' ? 'Outgoing' : 'Incoming', target: row.target, kind: row.kind, effect: row.propagation ? 'Propagates' : 'Association' } }));
    return {
      reply: answer(links.length ? `${ref.label} has ${links.filter(row => row.direction === 'out').length} outgoing and ${links.filter(row => row.direction === 'in').length} incoming link${links.length === 1 ? '' : 's'}.` : `${ref.label} has no links.`, {
        source: `Links › ${ctx.project.title || 'project'}`,
        card: { kind: 'collection', title: `${ref.label} · Links`, table: { columns: [{ key: 'direction', label: 'Direction', width: 85 }, { key: 'target', label: 'Linked record', width: 245 }, { key: 'kind', label: 'Kind', width: 95 }, { key: 'effect', label: 'Effect', width: 115 }], rows, total: rows.length, offset: 0, empty: 'No links are recorded for this element.' }, notes: ['Only element → element links propagate into scenes.'], ...(links.some(row => row.dangling) ? { warnings: links.filter(row => row.dangling).map(row => `Dangling link target: ${row.target}`) } : {}) },
      }),
    };
  }
  const unplaced = infos.filter(info => !info.scheduled).length;
  return {
    reply: answer(`${ref.label} — ${ref.categoryLabel}; ${infos.length} scene${infos.length === 1 ? '' : 's'} (${unplaced} unplaced) across ${days.length} shoot day${days.length === 1 ? '' : 's'}; ${links.length} link${links.length === 1 ? '' : 's'}.`, {
      source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
      card: {
        kind: 'record', title: `${ref.label} · ${ref.categoryLabel}`,
        facts: [
          { id: 'name', label: 'Name', value: ref.name || '—' },
          { id: 'category', label: 'Category', value: ref.categoryLabel },
          { id: 'boardId', label: 'Board ID', value: ref.boardId || 'Not numbered' },
          { id: 'scenes', label: 'Scenes', value: `${infos.length} (${unplaced} unplaced)` },
          { id: 'days', label: 'Shoot days', value: String(days.length) },
          { id: 'links', label: 'Links', value: String(links.length) },
        ],
      },
    }),
    sceneResult: { ids: infos.map(info => info.scene.id), label: ref.label },
  };
}

function executeBudgetSummary(ctx: VioletQueryContext): ReadExecutionResult {
  if (!ctx.project.budget) return { reply: unavailable('This project has no budget yet.') };
  const model = computeBudget(ctx.project);
  if (!model) return { reply: unavailable('This project has no budget version to read.') };
  const net = formatMoneyExact(model.totals.netTotalCents, model.settings);
  const gross = formatMoneyExact(model.totals.grossTotalCents, model.settings);
  const incentive = formatMoneyExact(model.totals.estimatedIncentiveCents, model.settings);
  const details = [
    `Gross estimate: ${gross}`,
    `Estimated incentives: ${incentive}`,
    `Net estimate: ${net}`,
    ...(model.totalsIncomplete ? ['Totals are incomplete: some formula cells have errors.'] : []),
  ];
  return {
    reply: answer(`The net budget estimate is ${net}.`, {
      details,
      source: `Budget › ${model.version.name} · net estimate${model.totalsIncomplete ? ' (incomplete — formula errors exist)' : ''}`,
      result: { value: model.totals.netTotalCents, display: net },
      card: {
        kind: 'value', title: 'Net estimate', display: net, steps: details,
        ...(model.totalsIncomplete ? { warnings: ['Totals are incomplete: some formula cells have errors.'] } : {}),
      },
    }),
  };
}

function executeCount(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'count' }>, options: ReadExecuteOptions): ReadExecutionResult {
  let subject = query.subject.toLowerCase();
  let filter = query.filter;
  if (subject === 'scenes') {
    let infos = ctx.allSceneInfos;
    if (filter?.dayRef) {
      const resolved = resolveRefDate(ctx, filter.dayRef, options);
      if ('reply' in resolved) return { reply: resolved.reply };
      if (!resolved.day) return { reply: dayNoShoot(ctx.project, resolved.date), dayDate: resolved.date };
      filter = { ...filter, dayDate: resolved.day.date };
    }
    if (filter) infos = filterSceneInfos(ctx, infos, filter);
    const scheduled = infos.filter(info => info.sectionIndex >= 0 && !!info.date).length;
    const unplaced = infos.length - scheduled;
    const scopeNote = [
      filter?.element ? `with ${filter.element}` : '',
      filter?.excludeElement ? `without ${filter.excludeElement}` : '',
      filter?.missingLocation ? 'missing location' : '',
      filter?.missingSet ? 'missing set' : '',
      filter?.dayDate ? `on ${formatDateKey(filter.dayDate)}` : '',
      filter?.intExt || '',
      filter?.dayNight ? filter.dayNight.toLowerCase() : '',
    ].filter(Boolean).join(', ');
    return {
      reply: answer(`${infos.length} scene${infos.length === 1 ? '' : 's'}${scopeNote ? ` (${scopeNote})` : ''}${filter ? '' : ' in the project'}.`, {
        source: filter?.dayDate ? `Schedule › ${ctx.snap.versionName} · ${formatDateKey(filter.dayDate)}` : `Breakdown / Schedule › ${ctx.snap.versionName}`,
        result: { value: infos.length, display: String(infos.length) },
        card: {
          kind: 'value', title: 'Scene count', display: String(infos.length),
          steps: [`${scheduled} scheduled on a shoot day`, `${unplaced} unplaced / in the Boneyard`],
          notes: ['Project-wide counts include scenes in the Boneyard; reports-based scene collections are scheduled-only.'],
        },
      }),
    };
  }
  if (subject === 'days') {
    const count = ctx.snap.days.length;
    return {
      reply: answer(`${count} shoot day${count === 1 ? '' : 's'} in ${ctx.snap.versionName}.`, {
        source: `Schedule › ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
        result: { value: count, display: String(count) },
        card: { kind: 'value', title: 'Shoot days', display: String(count), steps: ctx.snap.days.map(day => dayHeading(day)) },
      }),
    };
  }
  if (subject === 'crew') {
    const people = new Map<string, string>();
    for (const peopleList of Object.values(ctx.project.crew || {})) {
      for (const person of Array.isArray(peopleList) ? peopleList : []) people.set(person.id, person.name);
    }
    const count = people.size;
    return {
      reply: answer(`${count} crew member${count === 1 ? '' : 's'} in the roster.`, {
        source: `Crew › ${ctx.project.title || 'project'}`,
        result: { value: count, display: String(count) },
        card: { kind: 'value', title: 'Crew roster', display: String(count), steps: [...people.values()] },
      }),
    };
  }
  const category = query.category || subjectCategory(ctx.project, subject);
  if (subject === 'cast' || category === 'cast') {
    const items = resolveItems(ctx, 'cast');
    const count = items.length;
    return {
      reply: answer(`${count} cast member${count === 1 ? '' : 's'} in the roster.`, {
        source: `Breakdown › Cast › ${ctx.project.title || 'project'}`,
        result: { value: count, display: String(count) },
        card: { kind: 'value', title: 'Cast count', display: String(count), steps: items.map(item => `${item.boardId}. ${item.name}`) },
      }),
    };
  }
  const items = resolveItems(ctx, subject, category);
  const canonical = category || subject;
  const label = canonicalCategory(ctx.project, canonical) || canonical;
  const count = items.length;
  if (count === 0 && !resolveCategoryWord(ctx.project, canonical) && canonical !== 'elements' && canonical !== 'element') {
    return { reply: unavailable(`I don’t recognise “${query.subject}” as an element category.`) };
  }
  return {
    reply: answer(`${count} ${label} element${count === 1 ? '' : 's'} in the project.`, {
      source: `Breakdown › ${label} › ${ctx.project.title || 'project'}`,
      result: { value: count, display: String(count) },
      card: { kind: 'value', title: `${label} count`, display: String(count), steps: items.slice(0, 12).map(item => `${item.boardId ? `${item.boardId}. ` : ''}${item.name}`), ...(count > 12 ? { notes: [`Showing the first 12 of ${count} elements.`] } : {}) },
    }),
  };
}

function formatAggregateValue(fieldId: string, value: number, ctx: VioletQueryContext): string {
  if (fieldId.startsWith('budget:') && /Total|Rate/.test(fieldId) && ctx.reportCtx.budget) {
    return formatMoneyExact(Math.round(value), ctx.reportCtx.budget.settings);
  }
  if (fieldId === 'scenes:pageCount' || fieldId === 'days:dayTotalPages' || fieldId === 'elements:totalPages' || fieldId === 'cast:totalPages') {
    return formatPageCount(value);
  }
  if (fieldId === 'scenes:shootTime' || fieldId === 'days:shootTime' || fieldId === 'days:hours' || fieldId === 'days:hoursText' || fieldId === 'days:breakTime') {
    return formatDuration(Math.round(value));
  }
  if (fieldId === 'days:dayCallTime' || fieldId === 'days:dayEnd') {
    const h = Math.floor(value / 60); const m = Math.round(value % 60);
    return displayTime(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
  return formatNumber(value);
}

function executeAggregate(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'aggregate' }>, options: ReadExecuteOptions): ReadExecutionResult {
  let filter = query.filter;
  if (filter?.dayRef) {
    const resolved = resolveRefDate(ctx, filter.dayRef, options);
    if ('reply' in resolved) return { reply: resolved.reply };
    if (!resolved.day) return { reply: dayNoShoot(ctx.project, resolved.date), dayDate: resolved.date };
    filter = { ...filter, dayDate: resolved.day.date };
  }
  const items = applyFilter(ctx, query.subject, resolveItems(ctx, query.subject), filter);
  const field = findScopedField(ctx, normalizeSubject(query.subject, ctx), query.field);
  if (!field || !field.getNumeric) {
    return { reply: unavailable(`No disclosed numeric field “${query.field}” is available for ${query.subject}.`) };
  }
  const values = items.map(item => field.getNumeric!(ctx, item));
  const agg = aggregateNumbers(values, query.op);
  if (agg.value == null) {
    return { reply: answer(`No numeric ${field.label} values are available for ${query.subject}.`, { source: `Reports schema › ${field.scope}:${field.key}` }) };
  }
  const display = formatAggregateValue(field.id, agg.value, ctx);
  const opLabel = query.op === 'avg' ? 'average' : query.op;
  const notes = [
    `Computed from ${agg.contributors} ${query.subject} item${agg.contributors === 1 ? '' : 's'}${agg.missing ? `; ${agg.missing} had no numeric value` : ''}.`,
    ...(query.subject === 'scenes' ? ['Project-wide scene totals include Boneyard/unplaced scenes.'] : []),
  ];
  return {
    reply: answer(`${field.label} ${opLabel} across ${items.length} ${query.subject}: ${display}.`, {
      source: `Reports schema › ${field.scope}:${field.key}`,
      result: { value: agg.value, display },
      card: { kind: 'value', title: `${field.label} · ${opLabel}`, display, steps: notes },
    }),
  };
}

function normalizeSubject(subject: string, ctx: VioletQueryContext): any {
  const key = subject.toLowerCase();
  if (key === 'scenes' || key === 'days' || key === 'cast' || key === 'elements' || key === 'crew' || key === 'departments' || key === 'locations' || key === 'budgetlines') return key;
  if (key === 'props') return 'elements';
  return subjectCategory(ctx.project, subject) ? 'elements' : key;
}

function executeOrdinal(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'ordinal' }>): ReadExecutionResult {
  const infos = query.filter ? filterSceneInfos(ctx, ctx.allSceneInfos, query.filter) : ctx.allSceneInfos;
  // Stripboard order: scheduled scenes in report/ctx order; Boneyard excluded
  // from ordinal ordering and disclosed.
  const scheduled = infos.filter(info => info.sectionIndex >= 0 && !!info.date);
  const pool = scheduled;
  if (!pool.length) {
    return { reply: unavailable('No scheduled scenes are on the stripboard' + (infos.some(info => info.sectionIndex < 0) ? '; only unplaced Boneyard scenes exist.' : '.')) };
  }
  let index: number;
  if (query.which === 'first') index = 0;
  else if (query.which === 'last') index = pool.length - 1;
  else {
    index = query.which - 1;
    if (!Number.isInteger(index) || index < 0 || index >= pool.length) {
      return { reply: invalid(`There are only ${pool.length} scheduled scenes; ordinal ${query.which} is out of range.`) };
    }
  }
  const info = pool[index];
  const day = info.date ? findDay(ctx.snap, info.date) : undefined;
  const ordinalLabel = query.which === 'first' ? 'first' : query.which === 'last' ? 'last' : `${query.which}${query.which === 1 ? 'st' : query.which === 2 ? 'nd' : query.which === 3 ? 'rd' : 'th'}`;
  const local = sceneRecordResult(ctx, info.scene.id, sceneLabel(info.scene));
  const facts = local.reply.card?.kind === 'record' ? local.reply.card.facts : [];
  return {
    reply: answer(`${sceneLabel(info.scene)} is the ${ordinalLabel} scheduled scene in stripboard order${day ? ` (${dayHeading(day)})` : ''}.`, {
      source: `Schedule › ${ctx.snap.versionName}`,
      card: {
        kind: 'record', title: `${ordinalLabel} scheduled scene · ${sceneLabel(info.scene)}`,
        facts,
        notes: ['Ordered by stripboard position; Boneyard/unplaced scenes are excluded and disclosed.'],
      },
    }),
    ...(day ? { dayDate: day.date } : {}),
    sceneResult: { ids: [info.scene.id], label: `${ordinalLabel} scene` },
  };
}

function executeMost(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'most' }>): ReadExecutionResult {
  const subject = normalizeSubject(query.subject, ctx);
  const items = resolveItems(ctx, query.subject);
  const field = findScopedField(ctx, subject, query.field);
  if (!field || !field.getNumeric) return { reply: unavailable(`No disclosed numeric field “${query.field}” is available for ${query.subject}.`) };
  const scored = items.map(item => ({ item, value: field.getNumeric!(ctx, item) })).filter((entry): entry is { item: any; value: number } => entry.value != null && Number.isFinite(entry.value));
  if (!scored.length) return { reply: unavailable(`No numeric ${field.label} values are available.`) };
  const extreme = query.order === 'fewest' ? Math.min(...scored.map(entry => entry.value)) : Math.max(...scored.map(entry => entry.value));
  const tied = scored.filter(entry => entry.value === extreme);
  const labels = tied.map(entry => {
    if (subject === 'scenes') return sceneLabel(entry.item.scene);
    if (subject === 'days') return dayHeading(entry.item);
    return `${entry.item.boardId ? `${entry.item.boardId}. ` : ''}${entry.item.name || entry.item.label || entry.item.id}`;
  });
  const display = formatAggregateValue(field.id, extreme, ctx);
  return {
    reply: answer(tied.length === 1 ? `${labels[0]} has the ${query.order} ${field.label}: ${display}.` : `${tied.length} items tie for the ${query.order} ${field.label} with ${display}: ${labels.join(', ')}.`, {
      source: `Reports schema › ${field.scope}:${field.key}`,
      card: { kind: 'value', title: `${query.order === 'most' ? 'Most' : 'Fewest'} · ${field.label}`, display, steps: labels.map(label => `${label}: ${display}`) },
    }),
  };
}

function executeGroupCount(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'groupCount' }>): ReadExecutionResult {
  const ref = resolveElementReference(ctx.project, query.element);
  if (ref.kind !== 'resolved') return { reply: unavailable(ref.kind === 'ambiguous' ? `“${query.element}” matches more than one element.` : ref.message) };
  const infos = scenesForElement(ctx.project, ctx.snap, ref.ref);
  const byDay = new Map<string, number>();
  let unplaced = 0;
  for (const info of infos) {
    if (!info.scheduled || !info.day) { unplaced += 1; continue; }
    byDay.set(info.day.date, (byDay.get(info.day.date) || 0) + 1);
  }
  const days = ctx.snap.days.filter(day => byDay.has(day.date));
  const rows = days.map(day => ({ id: day.date, cells: { day: dayHeading(day), scenes: String(byDay.get(day.date) || 0) } }));
  if (unplaced > 0) rows.push({ id: 'unplaced', cells: { day: 'Unplaced / Boneyard', scenes: String(unplaced) } });
  const total = infos.length;
  return {
    reply: answer(`${ref.ref.label} has ${total} scene${total === 1 ? '' : 's'} across ${days.length} shoot day${days.length === 1 ? '' : 's'}${unplaced ? ` plus ${unplaced} unplaced` : ''}.`, {
      source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
      card: {
        kind: 'collection', title: `${ref.ref.label} · Scenes per day`,
        table: {
          columns: [{ key: 'day', label: 'Shoot day', width: 250 }, { key: 'scenes', label: 'Scenes', width: 80, align: 'right' }],
          rows, total: rows.length, offset: 0, empty: 'No scenes include this element.',
        },
        notes: unplaced ? [`${unplaced} scene${unplaced === 1 ? ' is' : 's are'} unplaced on the stripboard and shown separately.`] : [],
      },
    }),
    sceneResult: { ids: infos.map(info => info.scene.id), label: `${ref.ref.label} · Scenes` },
  };
}

function executeTurnaround(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'turnaround' }>, options: ReadExecuteOptions): ReadExecutionResult {
  const from = resolveRefDate(ctx, query.fromRef, options);
  if ('reply' in from) return { reply: from.reply };
  if (!from.day) return { reply: dayNoShoot(ctx.project, from.date), dayDate: from.date };
  const first = from.day;
  let second: any;
  if (query.toRef) {
    const to = resolveRefDate(ctx, query.toRef, options);
    if ('reply' in to) return { reply: to.reply };
    if (!to.day) return { reply: dayNoShoot(ctx.project, to.date), dayDate: to.date };
    second = to.day;
    if (second.date === first.date) return { reply: unavailable('Choose two different shoot days to measure turnaround.'), dayDate: first.date };
  } else {
    const index = ctx.snap.days.findIndex(day => day.date === first.date);
    second = ctx.snap.days[index + 1];
    if (!second) return { reply: unavailable(`No shoot day follows ${dayHeading(first)} in the active schedule.`), dayDate: first.date };
  }
  const result = turnaroundBetween(first, second);
  if ('message' in result) return { reply: unavailable(result.message), dayDate: first.date };
  const firstIndex = ctx.snap.days.findIndex(day => day.date === first.date);
  const secondIndex = ctx.snap.days.findIndex(day => day.date === second.date);
  const intervening = secondIndex > firstIndex + 1
    ? ctx.snap.days.slice(firstIndex + 1, secondIndex).map(day => dayHeading(day))
    : [];
  const notes = [
    'Scheduled wrap and call only; no minimum-rest policy is evaluated here.',
    ...(intervening.length
      ? [`Intervening shoot day${intervening.length === 1 ? '' : 's'} between them: ${intervening.join(', ')} — this elapsed interval is not uninterrupted rest.`]
      : ['No intervening shoot days fall between these endpoints.']),
  ];
  return {
    reply: answer(`${dayHeading(first)} wraps at ${displayTime(first.wrap)} → ${dayHeading(second)} calls at ${displayTime(second.callTime)} = ${result.label} turnaround.${intervening.length ? ` Intervening shoot day${intervening.length === 1 ? '' : 's'}: ${intervening.join(', ')} (not uninterrupted rest).` : ''}`, {
      details: notes,
      source: `Schedule › ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
      card: {
        kind: 'record', title: `Turnaround · ${dayHeading(first)} → ${dayHeading(second)}`,
        facts: [
          { id: 'from', label: 'From wrap', value: result.from },
          { id: 'to', label: 'To call', value: result.to },
          { id: 'turnaround', label: 'Turnaround', value: result.label },
          { id: 'basis', label: 'Basis', value: 'Scheduled wrap and call only' },
          ...(intervening.length ? [{ id: 'intervening', label: 'Intervening shoot days', value: intervening.join(', ') }] : []),
        ],
        notes,
      },
    }),
    dayDate: second.date,
  };
}

function executeDayElements(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'dayElements' }>, options: ReadExecuteOptions): ReadExecutionResult {
  const resolved = resolveRefDate(ctx, query.dateRef, options);
  if ('reply' in resolved) return { reply: resolved.reply };
  if (!resolved.day) return { reply: dayNoShoot(ctx.project, resolved.date), dayDate: resolved.date };
  const day = resolved.day;
  const category = resolveCategoryWord(ctx.project, query.category) || query.category;
  const entries = (day.elements?.[category] || []) as any[];
  const label = canonicalCategory(ctx.project, category) || category;
  const rows = entries.map(entry => ({
    id: entry.key,
    cells: { id: entry.boardId || entry.key, name: entry.name || entry.key, category: entry.category || label, firstScene: entry.firstScene == null ? '—' : `Scene ${entry.firstScene}`, call: entry.firstCallTime ? displayTime(entry.firstCallTime) : '—' },
  }));
  return {
    reply: answer(entries.length ? `${entries.length} ${label} element${entries.length === 1 ? '' : 's'} on ${dayHeading(day)}: ${entries.map(entry => entry.boardId ? `${entry.boardId}. ${entry.name || entry.key}` : (entry.name || entry.key)).join(', ')}.` : `No ${label} elements are on ${dayHeading(day)}.`, {
      source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.snap.versionName}`,
      card: {
        kind: 'collection', title: `${label[0]?.toUpperCase()}${label.slice(1)} · ${dayHeading(day)}`,
        table: {
          columns: [{ key: 'id', label: 'Board ID', width: 70, align: 'center' }, { key: 'name', label: 'Element', width: 190 }, { key: 'firstScene', label: 'First scene', width: 90, align: 'center' }, { key: 'call', label: 'Call', width: 90, align: 'center' }],
          rows, total: rows.length, offset: 0, empty: 'No elements of this category are on the day.',
        },
      },
    }),
    dayDate: day.date,
  };
}

export function executeReadQuery(ctx: VioletQueryContext, query: VioletReadQuery, options: ReadExecuteOptions = {}): ReadExecutionResult {
  switch (query.kind) {
    case 'daySummary':
    case 'dayAttr':
      return executeDay(ctx, query, options);
    case 'turnaround':
      return executeTurnaround(ctx, query, options);
    case 'sceneRecord': {
      const matches = scenesByNumber(ctx.project, query.number);
      if (matches.length === 0) return { reply: unavailable(`I could not find scene ${query.number} in this project.`) };
      if (matches.length > 1) {
        return { reply: unavailable(`More than one scene is numbered ${query.number}. I will not guess which one.`, { details: matches.map(scene => `${sceneLabel(scene)} — ${scene.description || 'no description'}`) }) };
      }
      const scene = matches[0];
      return query.attr ? sceneAttrResult(ctx, scene.id, query.attr) : sceneRecordResult(ctx, scene.id, sceneLabel(scene));
    }
    case 'castRecord':
      return executeCast(ctx, query, options);
    case 'elementRecord':
      return executeElement(ctx, query);
    case 'roleLookup':
      return roleResult(ctx, query.role, query.dateRef, options);
    case 'departmentRoster':
      return departmentResult(ctx, query.department, query.dateRef, options);
    case 'budgetSummary':
      return executeBudgetSummary(ctx);
    case 'dayElements':
      return executeDayElements(ctx, query, options);
    case 'count':
      return executeCount(ctx, query, options);
    case 'aggregate':
      return executeAggregate(ctx, query, options);
    case 'ordinal':
      return executeOrdinal(ctx, query);
    case 'most':
      return executeMost(ctx, query);
    case 'groupCount':
      return executeGroupCount(ctx, query);
    case 'compareDays': {
      const ra = resolveRefDate(ctx, query.aRef, options);
      if ('reply' in ra) return { reply: ra.reply };
      const rb = resolveRefDate(ctx, query.bRef, options);
      if ('reply' in rb) return { reply: rb.reply };
      const a = ra.day;
      const b = rb.day;
      if (!a) return { reply: dayNoShoot(ctx.project, ra.date), dayDate: ra.date };
      if (!b) return { reply: dayNoShoot(ctx.project, rb.date), dayDate: rb.date };
      if (a.date === b.date) return { reply: unavailable('Choose two different shoot days to compare.'), dayDate: a.date };
      const rows = compareDaysData(ctx.project, a, b);
      return {
        reply: answer(`Compared ${dayHeading(a)} and ${dayHeading(b)} on the active calendar (${ctx.snap.calendarVersionName}).`, {
          source: `Day Manager › ${dayHeading(a)} / ${dayHeading(b)}`,
          card: {
            kind: 'collection', title: `${dayHeading(a)} vs ${dayHeading(b)}`,
            table: {
              columns: [{ key: 'metric', label: 'Metric', width: 120 }, { key: 'a', label: dayHeading(a), width: 190 }, { key: 'b', label: dayHeading(b), width: 190 }, { key: 'change', label: 'Change', width: 150 }],
              rows: rows.map((row, index) => ({ id: String(index), cells: { metric: row.metric, a: row.a, b: row.b, change: row.change } })),
              total: rows.length, offset: 0, empty: 'No comparison rows.',
            },
            notes: [`Basis: active schedule version ${ctx.snap.versionName} and calendar ${ctx.snap.calendarVersionName}.`, 'Scheduled values are compared unless a Daily Report captured actual exists.'],
          },
        }),
        dayDate: b.date,
      };
    }
    case 'compareEntities': {
      const first = resolveElementReference(ctx.project, query.a);
      const second = resolveElementReference(ctx.project, query.b);
      if (first.kind !== 'resolved') return { reply: unavailable(first.kind === 'ambiguous' ? `“${query.a}” matches more than one element.` : first.message) };
      if (second.kind !== 'resolved') return { reply: unavailable(second.kind === 'ambiguous' ? `“${query.b}” matches more than one element.` : second.message) };
      const firstInfos = scenesForElement(ctx.project, ctx.snap, first.ref);
      const secondInfos = scenesForElement(ctx.project, ctx.snap, second.ref);
      const diff = firstInfos.length - secondInfos.length;
      const text = diff === 0
        ? `${first.ref.label} and ${second.ref.label} each appear in ${firstInfos.length} scene${firstInfos.length === 1 ? '' : 's'}.`
        : diff > 0
          ? `${first.ref.label} has ${diff} more scene${diff === 1 ? '' : 's'} than ${second.ref.label} (${firstInfos.length} vs ${secondInfos.length}).`
          : `${second.ref.label} has ${-diff} more scene${diff === -1 ? '' : 's'} than ${first.ref.label} (${secondInfos.length} vs ${firstInfos.length}).`;
      return {
        reply: answer(text, {
          source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
          card: {
            kind: 'record', title: `${first.ref.label} vs ${second.ref.label}`,
            facts: [
              { id: 'a', label: first.ref.label, value: `${firstInfos.length} scenes (${firstInfos.filter(info => !info.scheduled).length} unplaced)` },
              { id: 'b', label: second.ref.label, value: `${secondInfos.length} scenes (${secondInfos.filter(info => !info.scheduled).length} unplaced)` },
            ],
          },
        }),
      };
    }
    case 'clarify':
      return { reply: clarify(query.message, query.choices) };
    case 'recovery':
      return { reply: clarify(query.message) };
  }
}

export function executeReadQueryMeta(ctx: VioletQueryContext, query: VioletReadQuery): { fields: ScopedField[] } {
  // Small helper for tests/callers that want the subject's disclosed catalog.
  const subject = query.kind === 'daySummary' || query.kind === 'dayAttr' || query.kind === 'dayElements'
    ? 'days'
    : query.kind === 'castRecord' ? 'cast'
      : query.kind === 'sceneRecord' || query.kind === 'ordinal' || query.kind === 'aggregate' || query.kind === 'most'
        ? 'scenes' : 'production';
  const key = query.kind === 'aggregate' || query.kind === 'most' ? normalizeSubject(query.subject, ctx) : subject;
  return { fields: fieldsForSubject(ctx, key as SubjectKey) };
}

export type { ScopedField } from './fieldCatalog';
