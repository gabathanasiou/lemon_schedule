/** Record-style reads: scenes, cast, elements, roles, departments and typed
 * mention records (RM-517–519). */
import { formatPageCount, formatDuration } from '../../utils';
import { sceneLabel } from '../../a11yLabels';
import { getFieldItems } from '../../categories';
import { computeBudget, flatBudgetLines } from '../../budget/calc';
import { formatMoneyExact, formatNumber } from '../calculate';
import { categoryLabel, resolveCategoryWord, resolveElementReference, toElementReference, type ElementReference } from '../references';
import { dayHeading, displayTime, findDay } from '../project';
import { formatDateKey } from '../dates';
import { classifyCastRate, formatRateValue, rateBasisLabel, rateCompareLabel } from '../castRates';
import { linksForElement, scenesForElement, daysForElement, scenesByNumber, resolveDepartmentName, crewForDepartment } from '../queries';
import { explainElementCall } from '../calls';
import { crewDepartmentLabel, crewRateLabel, findCrewPerson, findCrewRole } from '../crewInfo';

import type { CrewPerson } from '../../../types';
import type { VioletReadQuery } from './types';
import type { VioletQueryContext } from './context';
import { findScopedFieldByDef } from './fieldCatalog';
import {
  answer, castRows, categoryCardIcon, clarifyResult, contentNames, dayNoShoot, fromRefError, invalid, ordinalSuffix, plural, resolveRefDate,
  sceneTable, unavailable, type ReadExecuteOptions, type ReadExecutionResult,
} from './executeShared';

function pageDecimal(ctx: VioletQueryContext, sceneId: string): number | null {
  const scene = (ctx.project.scenes || []).find(candidate => candidate.id === sceneId);
  const raw: unknown = scene?.pageCountDecimal;
  if (raw == null || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function sceneRecordResult(ctx: VioletQueryContext, sceneId: string, label: string): ReadExecutionResult {
  const info = ctx.sceneInfoById.get(sceneId);
  if (!info) return { reply: unavailable('That scene is no longer in the project.') };
  const day = info.sectionIndex >= 0 && info.date ? findDay(ctx.snap, info.date) : undefined;
  const pages = pageDecimal(ctx, sceneId);
  const pagesText = pages == null ? 'no recorded page count' : `${formatPageCount(pages)} page${pages === 1 ? '' : 's'}`;
  const facts = [
    { id: 'scene', label: 'Scene', value: sceneLabel(info.scene) },
    { id: 'description', label: 'Description', value: info.scene.description || '—' },
    { id: 'intExt', label: 'I/E', value: String(info.scene.intExt || '') || '—' },
    { id: 'dayNight', label: 'D/N', value: String(info.scene.dayNight || '') || '—' },
    { id: 'set', label: 'Set', value: String(info.scene.set || '') || 'Not set' },
    { id: 'location', label: 'Location', value: String(info.scene.location || '') || 'Not set' },
    { id: 'pages', label: 'Pages', value: pages == null ? 'Not recorded' : formatPageCount(pages) },
    { id: 'cast', label: 'Cast', value: contentNames(ctx, info.scene.cast || '') || 'None' },
    { id: 'day', label: 'Shoot day', value: day ? dayHeading(day) : 'Unplaced (Boneyard)' },
    { id: 'call', label: 'Call', value: day && info.callTime ? displayTime(info.callTime) : '—' },
  ];
  const text = `${sceneLabel(info.scene)} — ${String(info.scene.intExt || '') || '—'} ${String(info.scene.dayNight || '') || '—'} · ${String(info.scene.set || '') || 'no set'} · ${String(info.scene.location || '') || 'no location'} · ${pagesText}${day ? ` on ${dayHeading(day)}` : ' (unplaced in the Boneyard)'}.`;
  return {
    reply: answer(text, {
      source: day ? `Breakdown / Schedule › ${ctx.snap.versionName} · ${dayHeading(day)}` : `Breakdown › Scene ${info.scene.sceneNumber}`,
      card: { kind: 'record', title: sceneLabel(info.scene), facts },
    }),
    ...(day ? { dayDate: day.date } : {}),
    sceneResult: { ids: [sceneId], label: label || sceneLabel(info.scene) },
  };
}

export function sceneAttrResult(ctx: VioletQueryContext, sceneId: string, attr: string): ReadExecutionResult {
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
      reply: answer(rows.length ? `${RowsLabel(rows.length)} tagged in ${label}.` : `No cast is tagged in ${label}.`, {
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
    const raw = String(info.scene.props || '').trim();
    return {
      reply: answer(raw ? `${label} props: ${raw}.` : `${label} has no props tagged.`, {
        source: `Breakdown › Scene ${info.scene.sceneNumber}`,
        card: { kind: 'record', title: `${label} · Props`, facts: [{ id: 'props', label: 'Props', value: raw || 'None' }] },
      }),
      ...(day ? { dayDate: day.date } : {}),
      sceneResult: { ids: [sceneId], label: `${label} · Props` },
    };
  }
  const pages = pageDecimal(ctx, sceneId);
  const map: Record<string, { key: string; label: string; value: string; prose: (v: string) => string }> = {
    location: { key: 'location', label: 'Location', value: String(info.scene.location || '').trim() || 'Not set', prose: v => `${label} — location: ${v}.` },
    set: { key: 'set', label: 'Set', value: String(info.scene.set || '').trim() || 'Not set', prose: v => `${label} — set: ${v}.` },
    pages: {
      key: 'pages', label: 'Pages',
      value: pages == null ? 'Not recorded' : formatPageCount(pages),
      prose: v => pages == null ? `${label} has no recorded page count.` : `${label} has ${v} page${pages === 1 ? '' : 's'}.`,
    },
    'page count': {
      key: 'pages', label: 'Pages',
      value: pages == null ? 'Not recorded' : formatPageCount(pages),
      prose: v => pages == null ? `${label} has no recorded page count.` : `${label} has ${v} page${pages === 1 ? '' : 's'}.`,
    },
    description: { key: 'description', label: 'Description', value: String(info.scene.description || '').trim() || '—', prose: v => `${label} — description: ${v}.` },
    day: { key: 'day', label: 'Shoot day', value: day ? dayHeading(day) : 'Unplaced (Boneyard)', prose: v => `${label} is scheduled on ${v}.` },
    date: { key: 'date', label: 'Date', value: day ? formatDateKey(day.date) : 'Unplaced (Boneyard)', prose: v => `${label} — date: ${v}.` },
    call: { key: 'call', label: 'Call time', value: day && info.callTime ? displayTime(info.callTime) : 'Not scheduled', prose: v => `${label} — call: ${v}.` },
    duration: { key: 'duration', label: 'Duration', value: info.durationMin ? formatDuration(info.durationMin) : 'Not set', prose: v => `${label} — duration: ${v}.` },
    intExt: { key: 'intExt', label: 'I/E', value: String(info.scene.intExt || '').trim() || '—', prose: v => `${label} — I/E: ${v}.` },
    dayNight: { key: 'dayNight', label: 'Day/Night', value: String(info.scene.dayNight || '').trim() || '—', prose: v => `${label} — day/night: ${v}.` },
    type: {
      key: 'type', label: 'Scene type',
      value: [String(info.scene.intExt || '').trim(), String(info.scene.dayNight || '').trim()].filter(Boolean).join(' ') || '—',
      prose: v => `${label} is ${v}.`,
    },
  };
  const hit = map[attr];
  if (!hit) return { reply: invalid(`Unsupported scene attribute “${attr}”.`) };
  return {
    reply: answer(hit.prose(hit.value), {
      source: `Breakdown › Scene ${info.scene.sceneNumber}`,
      card: { kind: 'record', title: `${label} · ${hit.label}`, facts: [{ id: hit.key, label: hit.label, value: hit.value }] },
    }),
    ...(day ? { dayDate: day.date } : {}),
    sceneResult: { ids: [sceneId], label },
  };
}

function RowsLabel(count: number): string {
  return plural(count, 'cast member');
}

export function castFollowUps(
  memberId: string,
  counts: { scenes: number; days: number; links?: number },
  current?: 'scenes' | 'days' | 'call',
): { label: string; prompt: string; query: VioletReadQuery }[] {
  const out: { label: string; prompt: string; query: VioletReadQuery }[] = [];
  if (current !== 'scenes' && counts.scenes > 0) out.push({
    label: `Show ${plural(counts.scenes, 'scene')}`, prompt: `What scenes is cast ${memberId} in?`,
    query: { kind: 'castRecord', id: memberId, attr: 'scenes' },
  });
  if (current !== 'days' && counts.days > 0) out.push({
    label: `Show ${plural(counts.days, 'shoot day')}`, prompt: `Which days is cast ${memberId} working?`,
    query: { kind: 'castRecord', id: memberId, attr: 'days' },
  });
  if (current !== 'call' && counts.days > 0) out.push({
    label: 'Call on a day…', prompt: `cast ${memberId} call`,
    query: { kind: 'castRecord', id: memberId, attr: 'call' },
  });
  return out;
}

export function elementFollowUps(
  category: string,
  categoryLabel: string,
  token: string,
  counts: { scenes: number; days: number; links: number },
  current?: 'scenes' | 'days' | 'links',
): { label: string; prompt: string; query: VioletReadQuery }[] {
  const out: { label: string; prompt: string; query: VioletReadQuery }[] = [];
  const ref = `${categoryLabel} ${token}`;
  if (current !== 'scenes' && counts.scenes > 0) out.push({
    label: `Show ${plural(counts.scenes, 'scene')}`, prompt: `What scenes is ${ref} in?`,
    query: { kind: 'elementRecord', category, token, attr: 'scenes' },
  });
  if (current !== 'days' && counts.days > 0) out.push({
    label: `Show ${plural(counts.days, 'shoot day')}`, prompt: `Which days is ${ref} working?`,
    query: { kind: 'elementRecord', category, token, attr: 'days' },
  });
  if (current !== 'links' && counts.links > 0) out.push({
    label: `Show ${plural(counts.links, 'link')}`, prompt: `What’s linked to ${ref}?`,
    query: { kind: 'elementRecord', category, token, attr: 'links' },
  });
  return out;
}

export function executeElementDayOrdinal(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'elementDayOrdinal' }>,
): ReadExecutionResult {
  const rawName = query.element.trim();
  const castMatches = (ctx.project.castMembers || []).filter(member =>
    String(member.id).toLowerCase() === rawName.toLowerCase()
    || String(member.name || '').trim().toLowerCase() === rawName.toLowerCase());
  let ref: ElementReference;
  if (castMatches.length > 1) return { reply: unavailable(`“${rawName}” matches more than one cast member.`, { details: castMatches.map(member => `${member.id}. ${member.name}`) }) };
  if (castMatches.length === 1) {
    ref = toElementReference(ctx.project, 'cast', castMatches[0] as any);
  } else {
    const resolved = resolveElementReference(ctx.project, query.element);
    if (resolved.kind !== 'resolved') return { reply: unavailable(resolved.kind === 'ambiguous' ? `“${query.element}” matches more than one element.` : resolved.message) };
    ref = resolved.ref;
  }
  const days = [...daysForElement(ctx.project, ctx.snap, ref)].sort((a, b) => a.date.localeCompare(b.date));
  if (!days.length) return { reply: unavailable(`${ref.label} is not scheduled on any shoot day.`) };
  const scenes = scenesForElement(ctx.project, ctx.snap, ref);
  const followUps = ref.category === 'cast'
    ? castFollowUps(ref.key, { scenes: scenes.length, days: days.length })
    : elementFollowUps(ref.category, ref.categoryLabel, ref.name || ref.boardId || ref.key, { scenes: scenes.length, days: days.length, links: linksForElement(ctx.project, ref).length });
  let day = days[0];
  let label = 'first';
  if (query.which === 'last') {
    day = days[days.length - 1];
    label = 'last';
  } else if (typeof query.which === 'number') {
    if (!Number.isInteger(query.which) || query.which < 1 || query.which > days.length) {
      return { reply: invalid(`${ref.label} has only ${plural(days.length, 'shoot day')}; working day ${query.which} is out of range.`) };
    }
    day = days[query.which - 1];
    label = `${ordinalSuffix(query.which)} working`;
  }
  const dayLabel = label === 'first' || label === 'last' ? `${label} shoot day` : label;
  return {
    reply: answer(`${ref.label}'s ${dayLabel} is ${dayHeading(day)}.`, {
      source: `Schedule › ${ctx.snap.versionName}`,
      card: {
        kind: 'record',
        title: `${dayLabel} · ${ref.label}`,
        facts: [
          { id: 'day', label: 'Shoot day', value: dayHeading(day) },
          { id: 'date', label: 'Date', value: formatDateKey(day.date) },
          { id: 'call', label: 'Call', value: displayTime(day.callTime) },
        ],
      },
    }),
    ...(day.date ? { dayDate: day.date } : {}),
    followUps,
  };
}

export function executeCast(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'castRecord' }>,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const rawCast = String(query.id).trim();
  const castMembers = ctx.project.castMembers || [];
  const byId = castMembers.find(candidate => String(candidate.id).toLowerCase() === rawCast.toLowerCase());
  const byName = byId ? [] : castMembers.filter(candidate =>
    String(candidate.name || '').trim().toLowerCase() === rawCast.toLowerCase()
    || String(candidate.performer || '').trim().toLowerCase() === rawCast.toLowerCase());
  if (!byId && byName.length > 1) {
    return clarifyResult(
      `“${rawCast}” matches ${byName.length} cast members. Which one did you mean?`,
      'castRecordId',
      byName.map(member => ({ label: `${member.id}. ${member.name ?? 'Cast'}`, value: String(member.id) })),
    );
  }
  const member = byId || byName[0];
  if (!member) return { reply: unavailable(`No cast member is numbered or named ${query.id}.`) };
  const label = `${member.id}. ${member.name || 'Cast'}`;
  const ref: ElementReference = toElementReference(ctx.project, 'cast', member as any);
  const scenes = scenesForElement(ctx.project, ctx.snap, ref);
  const days = daysForElement(ctx.project, ctx.snap, ref);
  if (!query.attr) {
    const classification = classifyCastRate(ctx.project, member);
    const rateRaw = classification.state === 'known'
      ? rateCompareLabel(classification.term)
      : classification.state === 'redacted'
        ? 'redacted'
        : classification.state === 'missing'
          ? 'not recorded'
          : classification.reason;
    const rateText = rateRaw.charAt(0).toUpperCase() + rateRaw.slice(1);
    const unplaced = scenes.filter(info => !info.scheduled).length;
    return {
      reply: answer(`${label} — ${member.performer ? `played by ${member.performer}; ` : ''}rate ${rateRaw}; ${plural(scenes.length, 'scene')} (${unplaced} unplaced) across ${plural(days.length, 'shoot day')}.`, {
        source: `Breakdown › Cast › ${ctx.project.title || 'project'}`,
        card: {
          kind: 'record', title: `${label} · Cast`, icon: categoryCardIcon(ctx.project, 'cast'),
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
      followUps: castFollowUps(String(member.id), { scenes: scenes.length, days: days.length }),
    };
  }
  if (query.attr === 'scenes') {
    const infos = scenes;
    const unplaced = infos.filter(info => !info.scheduled).length;
    return {
      reply: answer(infos.length ? `${label} appears in ${plural(infos.length, 'scene')}${unplaced ? ` (${unplaced} unplaced in the Boneyard)` : ''}.` : `No scene includes ${label}.`, {
        source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
        card: {
          kind: 'collection', title: `${label} · Scenes`, icon: categoryCardIcon(ctx.project, 'cast'),
          table: { ...sceneTable(infos), total: infos.length, offset: 0, empty: 'No scenes include this cast member.' },
          notes: unplaced ? [`${unplaced} of these scene${unplaced === 1 ? ' is' : 's are'} unplaced on the stripboard.`] : [],
        },
      }),
      castIds: [String(member.id)],
      sceneResult: { ids: infos.map(info => info.scene.id), label: `${label} · Scenes` },
      followUps: castFollowUps(String(member.id), { scenes: scenes.length, days: days.length }, 'scenes'),
    };
  }
  if (query.attr === 'days') {
    const rows = days.map(day => ({
      id: `${day.sectionIndex}:${day.date}`,
      cells: { day: dayHeading(day), call: displayTime(day.callTime), scenes: String(day.scenes.length) },
    }));
    return {
      reply: answer(days.length ? `${label} works on ${plural(days.length, 'shoot day')}.` : `${label} is not scheduled on any shoot day.`, {
        source: `Schedule › ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
        card: {
          kind: 'collection', title: `${label} · Shooting days`, icon: categoryCardIcon(ctx.project, 'cast'),
          table: {
            columns: [{ key: 'day', label: 'Shoot day', width: 260 }, { key: 'call', label: 'Call', width: 110, align: 'center' }, { key: 'scenes', label: 'Scenes', width: 80, align: 'right' }],
            rows, total: days.length, offset: 0, empty: 'No shoot days include this cast member.',
          },
        },
      }),
      castIds: [String(member.id)],
      followUps: castFollowUps(String(member.id), { scenes: scenes.length, days: days.length }, 'days'),
    };
  }
  if (query.attr === 'performer') {
    const performer = String(member.performer || '').trim();
    return {
      reply: answer(performer ? `${label} is played by ${performer}.` : `No performer is recorded for ${label}.`, {
        source: 'Breakdown › Cast',
        card: { kind: 'record', title: `${label} · Performer`, icon: categoryCardIcon(ctx.project, 'cast'), facts: [{ id: 'cast', label: 'Cast', value: label }, { id: 'performer', label: 'Performer', value: performer || 'Not recorded' }] },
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
            kind: 'record', title: `${label} · Rate`, icon: categoryCardIcon(ctx.project, 'cast'),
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
        card: { kind: 'record', title: `${label} · Rate`, icon: categoryCardIcon(ctx.project, 'cast'), facts: [{ id: 'rate', label: 'Rate', value: classification.state === 'missing' ? 'Not recorded' : 'Unavailable' }, { id: 'reason', label: 'Reason', value: classification.reason }] },
      }),
      castIds: [String(member.id)],
    };
  }
  // call
  if (!query.dateRef) {
    const options = ctx.snap.days.map(day => ({ label: `Day ${day.chronoDay}`, value: `day ${day.chronoDay}` }));
    if (!options.length) return { reply: unavailable('No shoot days are scheduled in the active version.') };
    return clarifyResult(`Which day should I check ${label}'s call on?`, 'castCallDate', options);
  }
  const resolved = resolveRefDate(ctx, query.dateRef, options, 'dateRef');
  if ('reply' in resolved) return fromRefError(resolved);
  if (!resolved.day) return { reply: dayNoShoot(ctx, resolved.date), dayDate: resolved.date };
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
        kind: 'record', title: `${label} · Call · ${dayHeading(resolved.day)}`, icon: categoryCardIcon(ctx.project, 'cast'),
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
    followUps: castFollowUps(String(member.id), { scenes: scenes.length, days: days.length }, 'call'),
  };
}

export function executeElement(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'elementRecord' }>): ReadExecutionResult {
  const category = resolveCategoryWord(ctx.project, query.category) || query.category;
  const resolved = resolveElementReference(ctx.project, query.token, { category });
  if (resolved.kind === 'ambiguous') {
    const seen = new Set<string>();
    const options = resolved.options.filter(option => {
      const sig = `${option.category}:${option.key}`;
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    });
    return clarifyResult(
      `“${query.token}” matches ${options.length} ${categoryLabel(ctx.project, category)}${options.length === 1 ? '' : 's'}. Which one did you mean?`,
      'elementRecordToken',
      options.map(option => ({ label: option.label, value: option.boardId || option.key })),
    );
  }
  if (resolved.kind === 'not_found') return { reply: unavailable(resolved.message) };
  const ref = resolved.ref;
  const withElement = (result: ReadExecutionResult): ReadExecutionResult => ({
    ...result,
    elementRef: { category: ref.category, key: ref.key },
    ...(ref.category === 'cast' ? { castIds: [...new Set([...(result.castIds || []), String(ref.key)])] } : {}),
  });
  const infos = scenesForElement(ctx.project, ctx.snap, ref);
  const days = daysForElement(ctx.project, ctx.snap, ref);
  const links = linksForElement(ctx.project, ref);
  if (query.attr === 'scenes') {
    const unplaced = infos.filter(info => !info.scheduled).length;
    return withElement({
      reply: answer(infos.length ? `${ref.label} appears in ${plural(infos.length, 'scene')}${unplaced ? ` (${unplaced} unplaced)` : ''}.` : `No scene includes ${ref.label}.`, {
        source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
        card: { kind: 'collection', title: `${ref.label} · Scenes`, icon: categoryCardIcon(ctx.project, ref.category), table: { ...sceneTable(infos), total: infos.length, offset: 0, empty: 'No scenes include this element.' }, ...(unplaced ? { notes: [`${unplaced} unplaced on the stripboard.`] } : {}) },
      }),
      sceneResult: { ids: infos.map(info => info.scene.id), label: `${ref.label} · Scenes` },
      followUps: elementFollowUps(ref.category, ref.categoryLabel, ref.name || ref.boardId || ref.key, { scenes: infos.length, days: days.length, links: links.length }, 'scenes'),
    });
  }
  if (query.attr === 'days') {
    const rows = days.map(day => ({ id: `${day.sectionIndex}:${day.date}`, cells: { day: dayHeading(day), call: displayTime(day.callTime), scenes: String(day.scenes.length) } }));
    return withElement({
      reply: answer(days.length ? `${ref.label} works on ${plural(days.length, 'shoot day')}.` : `${ref.label} is not scheduled on any shoot day.`, {
        source: `Schedule › ${ctx.snap.versionName}`,
        card: { kind: 'collection', title: `${ref.label} · Shooting days`, icon: categoryCardIcon(ctx.project, ref.category), table: { columns: [{ key: 'day', label: 'Shoot day', width: 260 }, { key: 'call', label: 'Call', width: 110, align: 'center' }, { key: 'scenes', label: 'Scenes', width: 80, align: 'right' }], rows, total: rows.length, offset: 0, empty: 'No shoot days include this element.' } },
      }),
      followUps: elementFollowUps(ref.category, ref.categoryLabel, ref.name || ref.boardId || ref.key, { scenes: infos.length, days: days.length, links: links.length }, 'days'),
    });
  }
  if (query.attr === 'links') {
    const rows = links.map(row => ({ id: row.id + row.direction, cells: { direction: row.direction === 'out' ? 'Outgoing' : 'Incoming', target: row.target, kind: row.kind, effect: row.propagation ? 'Propagates' : 'Association' } }));
    return withElement({
      reply: answer(links.length ? `${ref.label} has ${links.filter(row => row.direction === 'out').length} outgoing and ${links.filter(row => row.direction === 'in').length} incoming link${links.length === 1 ? '' : 's'}.` : `${ref.label} has no links.`, {
        source: `Links › ${ctx.project.title || 'project'}`,
        card: { kind: 'collection', title: `${ref.label} · Links`, icon: categoryCardIcon(ctx.project, ref.category), table: { columns: [{ key: 'direction', label: 'Direction', width: 85 }, { key: 'target', label: 'Linked record', width: 245 }, { key: 'kind', label: 'Kind', width: 95 }, { key: 'effect', label: 'Effect', width: 115 }], rows, total: rows.length, offset: 0, empty: 'No links are recorded for this element.' }, notes: ['Only element → element links propagate into scenes.'], ...(links.some(row => row.dangling) ? { warnings: links.filter(row => row.dangling).map(row => `Dangling link target: ${row.target}`) } : {}) },
      }),
      followUps: elementFollowUps(ref.category, ref.categoryLabel, ref.name || ref.boardId || ref.key, { scenes: infos.length, days: days.length, links: links.length }, 'links'),
    });
  }
  const unplaced = infos.filter(info => !info.scheduled).length;
  return withElement({
    reply: answer(`${ref.label} — ${ref.categoryLabel}; ${plural(infos.length, 'scene')} (${unplaced} unplaced) across ${plural(days.length, 'shoot day')}; ${plural(links.length, 'link')}.`, {
      source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
      card: {
        kind: 'record', title: `${ref.label} · ${ref.categoryLabel}`, icon: categoryCardIcon(ctx.project, ref.category),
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
    followUps: elementFollowUps(ref.category, ref.categoryLabel, ref.name || ref.boardId || ref.key, { scenes: infos.length, days: days.length, links: links.length }),
  });
}

export function roleResult(
  ctx: VioletQueryContext,
  rolePhrase: string,
  dateRef: string | undefined,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const roles = ctx.project.crewRoles || [];
  const role = findCrewRole(ctx.project, rolePhrase);
  if (!role) {
    const available = roles.slice(0, 8).map(role => role.label);
    return { reply: unavailable(`No crew role matches “${rolePhrase}”.`, available.length ? { details: [`Known roles: ${available.join(', ')}.`] } : {}) };
  }
  let day: any;
  if (dateRef) {
    const resolved = resolveRefDate(ctx, dateRef, options, 'dateRef');
    if ('reply' in resolved) return fromRefError(resolved);
    if (!resolved.day) return { reply: dayNoShoot(ctx, resolved.date), dayDate: resolved.date };
    day = resolved.day;
  }
  let names: string;
  let people: { id: string; name: string; rateCents?: number; rateUnit?: CrewPerson['rateUnit'] }[] = [];
  if (day) {
    // Canonical day slots: noCall/excluded slots are not working, and an
    // ad-hoc slot can carry a role different from the roster mapping.
    const working = day.crew.filter((entry: any) => !entry.noCall && entry.role === role.key);
    const seen = new Set<string>();
    for (const entry of working) {
      if (seen.has(entry.person.id)) continue;
      seen.add(entry.person.id);
      const rosterPerson = (ctx.project.crew?.[role.key] || []).find(person => String(person.id) === String(entry.person.id));
      people.push({
        id: String(entry.person.id),
        name: entry.person.name,
        ...(rosterPerson?.rateCents != null ? { rateCents: rosterPerson.rateCents } : {}),
        ...(rosterPerson?.rateUnit ? { rateUnit: rosterPerson.rateUnit } : {}),
      });
    }
    names = people.map(person => person.name).join(', ');
  } else {
    people = (ctx.project.crew?.[role.key] || []).map(person => ({
      id: String(person.id), name: person.name,
      ...(person.rateCents != null ? { rateCents: person.rateCents } : {}),
      ...(person.rateUnit ? { rateUnit: person.rateUnit } : {}),
    }));
    names = people.map(person => person.name).join(', ');
  }
  const personIds = new Set(people.map(person => person.id));
  const shootDays = ctx.snap.days.filter(candidate =>
    candidate.crew.some((entry: any) => !entry.noCall && (entry.role === role.key || personIds.has(String(entry.person.id))))).length;
  const rateLabels = people.map(person => {
    const label = crewRateLabel(ctx.project, person);
    return label ? (people.length === 1 ? label : `${person.name} ${label}`) : null;
  }).filter((label): label is string => !!label);
  const department = crewDepartmentLabel(ctx.project, role);
  return {
    reply: answer(names ? `${role.label}${day ? ` on ${dayHeading(day)}` : ''}: ${names}.` : `No crew is assigned to ${role.label}${day ? ` on ${dayHeading(day)}` : ''}.`, {
      source: `Crew › ${ctx.project.title || 'project'}${day ? ` · ${dayHeading(day)}` : ''}`,
      card: {
        kind: 'record', title: `${role.label}${day ? ` · ${dayHeading(day)}` : ''}`,
        facts: [
          { id: 'role', label: 'Role', value: role.label },
          { id: 'crew', label: 'Crew', value: names || 'None' },
          { id: 'department', label: 'Department', value: department },
          ...(day ? [{ id: 'date', label: 'Date', value: formatDateKey(day.date) }] : []),
          { id: 'days', label: 'Shoot days', value: String(shootDays) },
          ...(rateLabels.length ? [{ id: 'rate', label: people.length === 1 ? 'Rate' : 'Rates', value: rateLabels.slice(0, 3).join(' · ') }] : []),
        ],
      },
    }),
    ...(day ? { dayDate: day.date } : {}),
  };
}

export function departmentResult(
  ctx: VioletQueryContext,
  departmentPhrase: string,
  dateRef: string | undefined,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  if (/^(?:the\s+)?cast$/i.test(departmentPhrase.trim())) {
    const roster = ctx.project.castMembers || [];
    const rows = roster.map(member => ({ id: String(member.id), cells: { id: String(member.id), name: member.name || '—', performer: member.performer || '—' } }));
    return {
      reply: answer(roster.length ? `${plural(roster.length, 'cast member')} on the roster.` : 'No cast members are on the roster.', {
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
    const resolved = resolveRefDate(ctx, dateRef, options, 'dateRef');
    if ('reply' in resolved) return fromRefError(resolved);
    if (!resolved.day) return { reply: dayNoShoot(ctx, resolved.date), dayDate: resolved.date };
    day = resolved.day;
  }
  const department = resolution.name;
  const roleLabels = new Map((ctx.project.crewRoles || []).map(role => [role.key, role.label || role.key]));
  let rows: { id: string; cells: { role: string; name: string } }[];
  if (day) {
    const seen = new Set<string>();
    rows = [];
    for (const entry of day.crew) {
      if (entry.noCall) continue;
      const entryDept = resolveDepartmentName(ctx.project, entry.dept || '');
      const deptMatch = String(entry.dept || '').trim().toLowerCase() === department.trim().toLowerCase()
        || (entryDept.kind === 'resolved' && entryDept.name === department);
      if (!deptMatch) continue;
      if (seen.has(entry.person.id)) continue;
      seen.add(entry.person.id);
      rows.push({ id: entry.slotId, cells: { role: roleLabels.get(entry.role) || entry.dept || entry.role, name: entry.person.name } });
    }
  } else {
    const allCrew = crewForDepartment(ctx.project, department);
    rows = allCrew.map(entry => ({ id: entry.personId, cells: { role: entry.role, name: entry.name } }));
  }
  return {
    reply: answer(rows.length
      ? `${plural(rows.length, 'crew member')} in ${department}${day ? ` on ${dayHeading(day)}` : ''}: ${rows.map(entry => entry.cells.name).join(', ')}.`
      : `No ${department} crew are assigned${day ? ` on ${dayHeading(day)}` : ''}.`, {
      source: `Crew › ${ctx.project.title || 'project'}${day ? ` · ${dayHeading(day)}` : ''}`,
      card: {
        kind: 'collection', title: `${department} · Crew${day ? ` · ${dayHeading(day)}` : ''}`,
        table: {
          columns: [{ key: 'role', label: 'Role', width: 190 }, { key: 'name', label: 'Crew', width: 190 }],
          rows, total: rows.length, offset: 0, empty: 'No crew are assigned to this department.',
        },
        notes: [
          ...(day ? [`Day scope: ${dayHeading(day)}; showing only working ${department} crew slots that day.`] : []),
          'Department tags on elements are associations and do not propagate into scenes.',
        ],
      },
    }),
    ...(day ? { dayDate: day.date } : {}),
  };
}

function fuzzyFind<T>(items: T[], token: string, labels: (item: T) => string[]): T[] {
  const wanted = token.trim().toLowerCase().replace(/^the\s+/i, '');
  const exact = items.filter(item => labels(item).some(label => label.trim().toLowerCase() === wanted));
  if (exact.length) return exact;
  return items.filter(item => labels(item).some(label => label.toLowerCase().includes(wanted)));
}

export function executeCrewRecord(ctx: VioletQueryContext, token: string): ReadExecutionResult {
  const people: { id: string; name: string; roleKey: string; roleLabel: string }[] = [];
  for (const [roleKey, list] of Object.entries(ctx.project.crew || {})) {
    const role = (ctx.project.crewRoles || []).find(candidate => candidate.key === roleKey);
    for (const person of Array.isArray(list) ? list : []) {
      people.push({ id: person.id, name: person.name, roleKey, roleLabel: role?.label || roleKey });
    }
  }
  const matches = fuzzyFind(people, token, item => [item.name, item.id]);
  if (matches.length === 0) return { reply: unavailable(`No crew member matches “${token}”.`) };
  if (matches.length > 1) return { reply: unavailable(`“${token}” matches more than one crew member.`, { details: matches.map(item => item.name) }) };
  const person = matches[0];
  const days = ctx.snap.days.filter(day => day.crew.some(entry => !entry.noCall && entry.person.id === person.id));
  const roster = findCrewPerson(ctx.project, person.id, person.roleKey);
  const roleDef = roster?.role || (ctx.project.crewRoles || []).find(role => role.key === person.roleKey);
  const rate = roster?.person ? crewRateLabel(ctx.project, roster.person) : null;
  const department = crewDepartmentLabel(ctx.project, roleDef);
  return {
    reply: answer(`${person.name} — ${person.roleLabel}; scheduled on ${plural(days.length, 'shoot day')}.`, {
      source: `Crew › ${ctx.project.title || 'project'}`,
      card: {
        kind: 'record', title: `${person.name} · ${person.roleLabel}`,
        facts: [
          { id: 'name', label: 'Name', value: person.name },
          { id: 'role', label: 'Role', value: person.roleLabel },
          { id: 'department', label: 'Department', value: department },
          { id: 'days', label: 'Shoot days', value: String(days.length) },
          ...(days.length ? [{ id: 'scheduled', label: 'Scheduled days', value: days.map(day => dayHeading(day)).join(', ') }] : []),
          ...(rate ? [{ id: 'rate', label: 'Rate', value: rate }] : []),
        ],
        notes: ['Contact details stay in Crew Manager.'],
      },
    }),
  };
}

export function executeLocationRecord(ctx: VioletQueryContext, token: string): ReadExecutionResult {
  const locations = ctx.project.locations || [];
  const matches = fuzzyFind(locations, token, loc => [loc.name || '', loc.id]);
  if (matches.length === 0) return { reply: unavailable(`No location matches “${token}”.`) };
  if (matches.length > 1) return { reply: unavailable(`“${token}” matches more than one location.`, { details: matches.map(loc => loc.name || loc.id) }) };
  const loc = matches[0];
  const scenes = ctx.allSceneInfos.filter(info => String(info.scene.location || '').trim().toLowerCase() === String(loc.name || '').trim().toLowerCase());
  const days = new Set(scenes.filter(info => info.sectionIndex >= 0 && info.date).map(info => info.date));
  return {
    reply: answer(`${loc.name || loc.id} — ${loc.type || 'location'}; ${plural(scenes.length, 'scene')} across ${plural(days.size, 'shoot day')}.`, {
      source: `Locations › ${ctx.project.title || 'project'}`,
      card: {
        kind: 'record', title: `${loc.name || loc.id} · Location`,
        facts: [
          { id: 'name', label: 'Location', value: loc.name || loc.id },
          { id: 'type', label: 'Type', value: loc.type || '—' },
          { id: 'scenes', label: 'Scenes', value: String(scenes.length) },
          { id: 'days', label: 'Shoot days', value: String(days.size) },
        ],
      },
    }),
  };
}

export function executeBudgetLineRecord(ctx: VioletQueryContext, token: string): ReadExecutionResult {
  const model = computeBudget(ctx.project);
  if (!model) return { reply: unavailable('This project has no budget version to read.') };
  const lines = flatBudgetLines(model);
  const matches = fuzzyFind(lines, token, item => [item.line.description || '', item.line.id, item.account.name || '']);
  if (matches.length === 0) return { reply: unavailable(`No budget line matches “${token}”.`) };
  if (matches.length > 1) return { reply: unavailable(`“${token}” matches more than one budget line.`, { details: matches.map(item => item.line.description || item.line.id) }) };
  const line = matches[0];
  const amount = formatMoneyExact(line.totalCents, model.settings);
  return {
    reply: answer(`${line.line.description || line.line.id} — ${line.account.number} ${line.account.name}; ${line.included ? 'included' : 'excluded'}; total ${amount}.`, {
      source: `Budget › ${model.version.name} › ${line.account.name}`,
      card: {
        kind: 'record', title: `${line.line.description || line.line.id} · Budget line`,
        facts: [
          { id: 'description', label: 'Line', value: line.line.description || line.line.id },
          { id: 'account', label: 'Account', value: `${line.account.number} ${line.account.name}`.trim() },
          { id: 'qty', label: 'Qty', value: String(line.qty) },
          { id: 'rate', label: 'Rate', value: formatMoneyExact(line.rateCents, model.settings) },
          { id: 'total', label: 'Total', value: amount },
          { id: 'status', label: 'Status', value: line.included ? 'Included' : `Excluded${line.exclusionReasons?.length ? `: ${line.exclusionReasons.join('; ')}` : ''}` },
        ],
      },
    }),
  };
}

export function executeBudgetAccountRecord(ctx: VioletQueryContext, token: string): ReadExecutionResult {
  const model = computeBudget(ctx.project);
  if (!model) return { reply: unavailable('This project has no budget version to read.') };
  const accounts = model.categories.flatMap(category => category.accounts);
  const matches = fuzzyFind(accounts, token, item => [item.account.name || '', item.account.number || '', item.account.id]);
  if (matches.length === 0) return { reply: unavailable(`No budget account matches “${token}”.`) };
  if (matches.length > 1) return { reply: unavailable(`“${token}” matches more than one budget account.`, { details: matches.map(item => `${item.account.number} ${item.account.name}`) }) };
  const account = matches[0];
  const amount = formatMoneyExact(account.totalCents, model.settings);
  return {
    reply: answer(`${account.account.number} ${account.account.name} — ${plural(account.lines.filter(line => line.included).length, 'included line')}; total ${amount}.`, {
      source: `Budget › ${model.version.name} › ${account.category.name}`,
      card: {
        kind: 'record', title: `${account.account.number} ${account.account.name} · Budget account`,
        facts: [
          { id: 'number', label: 'Account #', value: account.account.number || '—' },
          { id: 'name', label: 'Account', value: account.account.name || '—' },
          { id: 'lines', label: 'Included lines', value: String(account.lines.filter(line => line.included).length) },
          { id: 'total', label: 'Total', value: amount },
        ],
      },
    }),
  };
}

export function executeBudgetGlobalRecord(ctx: VioletQueryContext, symbol: string): ReadExecutionResult {
  const model = computeBudget(ctx.project);
  if (!model) return { reply: unavailable('This project has no budget version to read.') };
  const wanted = symbol.trim().toLowerCase();
  const def = (ctx.project.budget?.globals || []).find(global => String(global.symbol || '').toLowerCase() === wanted || String(global.id || '').toLowerCase() === wanted);
  const key = Object.keys(model.globals).find(name => name.toLowerCase() === wanted);
  if (!def && key === undefined) return { reply: unavailable(`No budget global matches “${symbol}”.`) };
  const name = def?.symbol || key || symbol;
  if (model.globalErrors[name]) {
    return {
      reply: answer(`${name} has a formula error: ${model.globalErrors[name]}.`, {
        source: `Budget › ${model.version.name} › Globals`,
        card: { kind: 'record', title: `${name} · Budget global`, facts: [{ id: 'symbol', label: 'Global', value: name }, { id: 'status', label: 'Status', value: `Error: ${model.globalErrors[name]}` }] },
      }),
    };
  }
  const value = model.globals[name];
  return {
    reply: answer(`${name} = ${formatNumber(value)}${def?.system ? ' (system global)' : ''}.`, {
      source: `Budget › ${model.version.name} › Globals`,
      card: {
        kind: 'record', title: `${name} · Budget global`,
        facts: [
          { id: 'symbol', label: 'Global', value: name },
          { id: 'value', label: 'Value', value: formatNumber(value) },
          { id: 'source', label: 'Source', value: def?.system ? 'System global' : 'Project global' },
        ],
      },
    }),
  };
}

export function executeFieldRecord(ctx: VioletQueryContext, scopedId: string): ReadExecutionResult {
  const split = /^([^:]+):(.+)$/.exec(scopedId.replace('.', ':'));
  if (!split) return { reply: unavailable('Name a field as scope.key, for example scenes.pageCount.') };
  const [, scope, key] = split;
  const field = findScopedFieldByDef(ctx, scope, key);
  if (!field) return { reply: unavailable(`Field “${scopedId}” is not available for reads in this project.`) };
  return {
    reply: answer(`${field.scope}:${field.key} — ${field.label} (${field.group}). This field is available for schema reads.`, {
      source: `Reports schema › ${field.scope}:${field.key}`,
      card: {
        kind: 'record', title: `${field.label} · Field`,
        facts: [
          { id: 'scope', label: 'Scope', value: field.scope },
          { id: 'key', label: 'Key', value: field.key },
          { id: 'label', label: 'Label', value: field.label },
          { id: 'group', label: 'Group', value: field.group },
        ],
      },
    }),
  };
}

export function resolveSceneForRecord(ctx: VioletQueryContext, token: string): { scene: any } | { error: ReadExecutionResult } {
  const matches = scenesByNumber(ctx.project, token);
  if (matches.length > 1) {
    return { error: { reply: unavailable(`More than one scene is numbered ${token}. I will not guess which one.`, { details: matches.map(scene => `${sceneLabel(scene)} — ${scene.description || 'no description'}`) }) } };
  }
  let scene = matches[0];
  if (!scene) {
    const byId = (ctx.project.scenes || []).filter(candidate => candidate.id === token);
    if (byId.length > 1) {
      return { error: { reply: unavailable(`More than one scene has id ${token}. I will not guess which one.`, { details: byId.map(item => `${sceneLabel(item)} — ${item.description || 'no description'}`) }) } };
    }
    scene = byId[0];
  }
  if (!scene) return { error: { reply: unavailable(`I could not find scene ${token} in this project.`) } };
  return { scene };
}
