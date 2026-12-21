/** Counts, aggregates, ordinals, rankings, comparisons and turnaround reads
 * (RM-519). Every path is read-only. */
import { categoryLabel, resolveCategoryWord, resolveElementReference } from '../references';
import { dayHeading, displayTime, findDay } from '../project';
import { formatDateKey } from '../dates';
import { formatPageCount } from '../../utils';
import { compareDaysData } from '../comparisons';
import { scenesForElement } from '../queries';
import { turnaroundBetween } from '../calls';
import { describeTurnaround } from '../turnaround';
import { sceneLabel } from '../../a11yLabels';
import type { VioletReadQuery } from './types';
import type { VioletQueryContext } from './context';
import {
  applyFilter, canonicalCategory, canonicalSubjectKey, fieldSubjectKey, filterSceneInfos,
  resolveItems, subjectCategory, validateSceneFilter,
} from './aggregate';
import { findScopedField } from './fieldCatalog';
import { sceneTypeDisplay } from '../sceneTypes';
import {
  answer, categoryCardIcon, categoryCountNoun, dayNoShoot, filterErrorResult, formatAggregateValue, fromRefError,
  hasActiveFilter, invalid, ordinalSuffix, plural, resolveRefDate, unavailable,
  type ReadExecuteOptions, type ReadExecutionResult,
} from './executeShared';

function resolveFilterDay(
  ctx: VioletQueryContext,
  filter: VioletReadQuery extends infer _Q ? any : never,
  options: ReadExecuteOptions,
): any {
  if (!filter?.dayRef) return filter;
  const resolved = resolveRefDate(ctx, filter.dayRef, options, 'filter.dayRef');
  if ('reply' in resolved) return resolved;
  if (!resolved.day) return resolved;
  return { ...filter, dayDate: resolved.day.date };
}

function prepareFilter(
  ctx: VioletQueryContext,
  rawFilter: any,
  options: ReadExecuteOptions,
): { filter?: any } | ReadExecutionResult {
  if (!rawFilter) return { filter: undefined };
  const resolved = resolveFilterDay(ctx, rawFilter, options);
  if (resolved && typeof resolved === 'object' && 'reply' in resolved) {
    if ('day' in resolved && !resolved.day && resolved.date) {
      return { reply: dayNoShoot(ctx, resolved.date), dayDate: resolved.date };
    }
    return fromRefError(resolved);
  }
  return { filter: resolved };
}

function filterUnsupportedForSubject(key: string, filter: any): boolean {
  if (!filter) return false;
  const keys = Object.keys(filter).filter(name => filter[name] !== undefined && filter[name] !== false && name !== 'dayRef');
  if (key === 'scenes') return false;
  if (key === 'days') return keys.some(name => name !== 'dayDate');
  return keys.length > 0;
}

export function executeCount(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'count' }>,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const key = canonicalSubjectKey(ctx, query.subject);
  if (!key) return { reply: unavailable(`I don’t recognise “${query.subject}” as something I can count in this project.`) };
  const prepared = prepareFilter(ctx, query.filter, options);
  if ('reply' in prepared) return prepared;
  const filter = prepared.filter;

  if (key === 'scenes') {
    if (filterUnsupportedForSubject(key, filter)) return { reply: unavailable('I can’t apply that filter to scene counts.') };
    const refError = validateSceneFilter(ctx, filter);
    if (refError) return filterErrorResult(refError);
    const infos = filter ? filterSceneInfos(ctx, ctx.allSceneInfos, filter) : ctx.allSceneInfos;
    const scheduled = infos.filter(info => info.sectionIndex >= 0 && !!info.date).length;
    const unplaced = infos.length - scheduled;
    const scopeNote = [
      filter?.element ? `with ${filter.element}` : '',
      filter?.excludeElement ? `without ${filter.excludeElement}` : '',
      filter?.missingLocation ? 'missing location' : '',
      filter?.missingSet ? 'missing set' : '',
      filter?.dayDate ? `on ${formatDateKey(filter.dayDate)}` : '',
      sceneTypeDisplay(filter?.intExt, 'intExt'),
      sceneTypeDisplay(filter?.dayNight, 'dayNight'),
      filter?.scheduled ? 'scheduled' : '',
      filter?.unplaced ? 'unplaced / Boneyard' : '',
    ].filter(Boolean).join(', ');
    const notes: string[] = [];
    if (!filter || (!filter.dayDate && !filter.scheduled && !filter.unplaced)) {
      notes.push('Project-wide counts include scenes in the Boneyard; reports-based scene collections are scheduled-only.');
    } else if (filter.dayDate) {
      notes.push(`Restricted to ${formatDateKey(filter.dayDate)}; Boneyard scenes are not on a shoot day.`);
    } else if (filter.unplaced) {
      notes.push('Only scenes in the Boneyard / unplaced are counted.');
    }
    return {
      reply: answer(`${plural(infos.length, 'scene')}${scopeNote ? ` (${scopeNote})` : filter ? '' : ' in the project'}.`, {
        source: filter?.dayDate ? `Schedule › ${ctx.snap.versionName} · ${formatDateKey(filter.dayDate)}` : `Breakdown / Schedule › ${ctx.snap.versionName}`,
        result: { value: infos.length, display: String(infos.length) },
        card: {
          kind: 'value', title: 'Scene count', display: String(infos.length),
          steps: [`${scheduled} scheduled on a shoot day`, `${unplaced} unplaced / in the Boneyard`],
          notes,
        },
      }),
    };
  }

  if (key === 'days') {
    if (filterUnsupportedForSubject(key, filter)) return { reply: unavailable('I can’t apply that filter to shoot-day counts.') };
    let count = ctx.snap.days.length;
    if (filter?.dayDate) count = ctx.snap.days.filter(day => day.date === filter.dayDate).length;
    return {
      reply: answer(`${plural(count, 'shoot day')} in ${ctx.snap.versionName}.`, {
        source: `Schedule › ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
        result: { value: count, display: String(count) },
        card: { kind: 'value', title: 'Shoot days', display: String(count), steps: ctx.snap.days.map(day => dayHeading(day)) },
      }),
    };
  }

  if (key === 'links') {
    if (filterUnsupportedForSubject(key, filter)) return { reply: unavailable('I can’t apply that filter to link counts.') };
    const count = (ctx.project.links || []).length;
    return {
      reply: answer(`${plural(count, 'link')} in the project.`, {
        source: `Links › ${ctx.project.title || 'project'}`,
        result: { value: count, display: String(count) },
        card: { kind: 'value', title: 'Link count', display: String(count), steps: [`${count} element, crew, department or location link records`] },
      }),
    };
  }

  if (key === 'locations') {
    if (filterUnsupportedForSubject(key, filter)) return { reply: unavailable('I can’t apply that filter to location counts.') };
    const items = resolveItems(ctx, 'locations') || [];
    const count = items.length;
    return {
      reply: answer(`${plural(count, 'location')} in the project.`, {
        source: `Locations › ${ctx.project.title || 'project'}`,
        result: { value: count, display: String(count) },
        card: { kind: 'value', title: 'Location count', display: String(count), steps: items.slice(0, 12).map((item: any) => item.name || item.id) },
      }),
    };
  }

  if (key === 'crew') {
    if (filter && !filter.dayDate) return { reply: unavailable('I can’t apply that filter to crew counts.') };
    const people = new Map<string, string>();
    if (filter?.dayDate) {
      const day = findDay(ctx.snap, filter.dayDate);
      if (!day) return { reply: dayNoShoot(ctx, filter.dayDate), dayDate: filter.dayDate };
      for (const entry of day.crew) if (!entry.noCall) people.set(entry.person.id, entry.person.name);
    } else {
      for (const peopleList of Object.values(ctx.project.crew || {})) {
        for (const person of Array.isArray(peopleList) ? peopleList : []) people.set(person.id, person.name);
      }
    }
    const count = people.size;
    return {
      reply: answer(`${plural(count, 'crew member')} ${filter?.dayDate ? `working on ${formatDateKey(filter.dayDate)}` : 'in the roster'}.`, {
        source: `Crew › ${ctx.project.title || 'project'}${filter?.dayDate ? ` · ${formatDateKey(filter.dayDate)}` : ''}`,
        result: { value: count, display: String(count) },
        card: { kind: 'value', title: 'Crew roster', display: String(count), steps: [...people.values()] },
      }),
    };
  }

  if (filter && filter.dayDate) {
    const day = findDay(ctx.snap, filter.dayDate);
    if (!day) return { reply: dayNoShoot(ctx, filter.dayDate), dayDate: filter.dayDate };
    const cat = query.category ? canonicalCategory(ctx.project, query.category) : subjectCategory(ctx.project, key);
    if (key === 'cast' || cat === 'cast') {
      const count = day.cast.length;
      return {
        reply: answer(`${plural(count, 'cast member')} scheduled on ${dayHeading(day)}.`, {
          source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.project.title || 'project'}`,
          result: { value: count, display: String(count) },
          card: { kind: 'value', title: `Cast count · ${dayHeading(day)}`, display: String(count), steps: day.cast.map((entry: any) => entry.name) },
        }),
        dayDate: day.date,
      };
    }
    if (!cat || cat === 'element') {
      const seen = new Set<string>();
      for (const [category, entries] of Object.entries(day.elements || {})) {
        for (const entry of (entries as any[]) || []) seen.add(`${category}:${entry.key}`);
      }
      for (const entry of day.cast || []) seen.add(`cast:${entry.key}`);
      const count = seen.size;
      return {
        reply: answer(`${plural(count, 'element')} on ${dayHeading(day)}.`, {
          source: `Production › Day Manager › ${dayHeading(day)}`,
          result: { value: count, display: String(count) },
          card: { kind: 'value', title: `Element count · ${dayHeading(day)}`, display: String(count) },
        }),
        dayDate: day.date,
      };
    }
    const entries = (day.elements?.[cat] || []) as any[];
    const label = categoryLabel(ctx.project, cat);
    const noun = categoryCountNoun(label);
    return {
      reply: answer(`${entries.length === 1 ? `1 ${label} item` : `${entries.length} ${noun}`} on ${dayHeading(day)}.`, {
        source: `Production › Day Manager › ${dayHeading(day)}`,
        result: { value: entries.length, display: String(entries.length) },
        card: { kind: 'value', title: `${label} count · ${dayHeading(day)}`, display: String(entries.length), steps: entries.map(entry => `${entry.boardId ? `${entry.boardId}. ` : ''}${entry.name || entry.key}`) },
      }),
      dayDate: day.date,
    };
  }

  if (filter && hasActiveFilter(filter)) {
    return { reply: unavailable(`I can’t apply that filter to ${query.subject} counts.`) };
  }

  const cat = query.category ? canonicalCategory(ctx.project, query.category) : subjectCategory(ctx.project, key);
  if (key === 'cast' || cat === 'cast') {
    const items = resolveItems(ctx, 'cast') || [];
    const count = items.length;
    return {
      reply: answer(`${plural(count, 'cast member')} in the roster.`, {
        source: `Breakdown › Cast › ${ctx.project.title || 'project'}`,
        result: { value: count, display: String(count) },
        card: { kind: 'value', title: 'Cast count', display: String(count), steps: items.map((item: any) => `${item.boardId}. ${item.name}`) },
      }),
    };
  }
  const items = resolveItems(ctx, query.subject, query.category);
  if (!items) return { reply: unavailable(`I don’t recognise “${query.subject}” as an element category.`) };
  if (key === 'budget') return { reply: unavailable('Use “budget” for a budget summary; it is not counted as an element collection.') };
  const canonical = cat || key;
  const label = canonical === 'element' || key === 'elements' ? 'Elements' : categoryLabel(ctx.project, canonical);
  const count = items.length;
  if (key === 'budgetLines') {
    const included = items.filter((item: any) => item.included !== false).length;
    return {
      reply: answer(`${plural(items.length, 'budget line')} (${included} included).`, {
        source: `Budget › ${ctx.project.title || 'project'}`,
        result: { value: items.length, display: String(items.length) },
        card: { kind: 'value', title: 'Budget line count', display: String(items.length), steps: [`${included} included`, `${items.length - included} excluded`] },
      }),
    };
  }
  const noun = label === 'Elements' ? 'elements' : categoryCountNoun(label);
  return {
    reply: answer(`${count} ${noun} in the project.`, {
      source: `Breakdown › ${label} › ${ctx.project.title || 'project'}`,
      result: { value: count, display: String(count) },
      card: {
        kind: 'value', title: `${label} count`, display: String(count),
        icon: categoryCardIcon(ctx.project, canonical === 'Elements' ? undefined : canonical),
        steps: items.slice(0, 12).map((item: any) => `${item.boardId ? `${item.boardId}. ` : ''}${item.name}`),
        ...(count > 12 ? { notes: [`Showing the first 12 of ${count} elements.`] } : {}),
      },
    }),
  };
}

export function executeAggregate(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'aggregate' }>,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const key = canonicalSubjectKey(ctx, query.subject);
  const fieldSubject = fieldSubjectKey(ctx, query.subject);
  if (!key || !fieldSubject || key === 'links') {
    return { reply: unavailable(`No numeric “${query.field}” aggregate is available for ${query.subject}.`) };
  }
  if (key === 'budget') {
    const budgetField = findScopedField(ctx, 'budget', query.field);
    if (!budgetField || !budgetField.getNumeric) {
      return { reply: unavailable(`No disclosed numeric field “${query.field}” is available for the budget document.`) };
    }
    const value = budgetField.getNumeric(ctx, null);
    if (value == null) return { reply: unavailable(`No numeric ${budgetField.label} value is available for the budget document.`) };
    const display = formatAggregateValue(budgetField, value, ctx);
    return {
      reply: answer(`${budgetField.label} (budget document): ${display}.`, {
        source: `Reports schema › ${budgetField.scope}:${budgetField.key}`,
        result: { value, display },
        card: { kind: 'value', title: `${budgetField.label} · budget document`, display, steps: ['Document-level active budget value; not summed per line item.'] },
      }),
    };
  }
  const prepared = prepareFilter(ctx, query.filter, options);
  if ('reply' in prepared) return prepared;
  const filter = prepared.filter;
  if (filterUnsupportedForSubject(key, filter)) {
    return { reply: unavailable(`I can’t apply that filter to ${query.subject} aggregates.`) };
  }
  if (key === 'scenes') {
    const refError = validateSceneFilter(ctx, filter);
    if (refError) return filterErrorResult(refError);
  }
  let items = resolveItems(ctx, query.subject);
  if (!items) return { reply: unavailable(`No collection matches “${query.subject}”.`) };
  let excludedBudgetLines = 0;
  if (key === 'budgetLines') {
    const all = items;
    items = all.filter((item: any) => item.included !== false);
    excludedBudgetLines = all.length - items.length;
  }
  items = filter ? applyFilter(ctx, query.subject, items, filter) : items;
  const field = findScopedField(ctx, fieldSubject, query.field);
  if (!field || !field.getNumeric) {
    return { reply: unavailable(`No disclosed numeric field “${query.field}” is available for ${query.subject}.`) };
  }
  const values = items.map(item => field.getNumeric!(ctx, item));
  const agg = aggregateValues(values, query.op);
  if (agg.value == null) {
    return { reply: unavailable(`No numeric ${field.label} values are available for ${query.subject}.`, { source: `Reports schema › ${field.scope}:${field.key}` }) };
  }
  const display = formatAggregateValue(field, agg.value, ctx);
  const opLabel = query.op === 'avg' ? 'average' : query.op === 'min' ? 'minimum' : query.op === 'max' ? 'maximum' : 'sum';
  const subjectUnit: [string, string] = key === 'budgetLines' ? ['budget line', 'budget lines']
    : key === 'cast' ? ['cast member', 'cast members']
      : key === 'scenes' ? ['scene', 'scenes']
        : key === 'days' ? ['day', 'days']
          : key === 'elements' ? ['element', 'elements']
            : key === 'crew' ? ['crew member', 'crew members']
              : key === 'departments' ? ['department', 'departments']
                : key === 'locations' ? ['location', 'locations']
                  : [`${categoryLabel(ctx.project, key).toLowerCase()} item`, `${categoryLabel(ctx.project, key).toLowerCase()} items`];
  const notes = [
    `Computed from ${plural(agg.contributors, 'item')}${agg.missing ? `; ${agg.missing} had no numeric value and were excluded` : ''}.`,
  ];
  if (excludedBudgetLines) notes.push(`${plural(excludedBudgetLines, 'excluded budget line')} ${excludedBudgetLines === 1 ? 'was' : 'were'} not included in the total.`);
  if (key === 'scenes') {
    if (filter?.unplaced) notes.push('Only scenes in the Boneyard / unplaced are included.');
    else if (!filter || (!filter.dayDate && !filter.scheduled)) notes.push('Project-wide scene totals include Boneyard/unplaced scenes.');
    else if (filter.dayDate) notes.push(`Restricted to scenes on ${formatDateKey(filter.dayDate)}; Boneyard scenes are excluded.`);
  }
  if ((key === 'cast' || key === 'elements' || !['scenes', 'days', 'crew', 'departments', 'locations', 'budgetLines'].includes(key))
    && /sceneCount|totalPages|smartPages|smartSceneCount/i.test(field.key)) {
    notes.push('Project-wide element totals include scenes in the Boneyard; unplaced scenes are counted.');
  }
  const scopeText = agg.missing
    ? `${plural(agg.contributors, subjectUnit[0], subjectUnit[1])} (${agg.missing} of ${items.length} had no numeric value)`
    : plural(items.length, subjectUnit[0], subjectUnit[1]);
  return {
    reply: answer(`${field.label} ${opLabel} across ${scopeText}: ${display}.`, {
      source: `Reports schema › ${field.scope}:${field.key}`,
      result: { value: agg.value, display },
      card: { kind: 'value', title: `${field.label} · ${opLabel}`, display, steps: notes, notes },
    }),
  };
}

function aggregateValues(values: (number | null)[], op: 'sum' | 'min' | 'max' | 'avg'): { value: number | null; contributors: number; missing: number } {
  const known = values.filter((value): value is number => value != null && Number.isFinite(value));
  const missing = values.length - known.length;
  if (known.length === 0) return { value: null, contributors: 0, missing };
  if (op === 'sum') return { value: known.reduce((sum, value) => sum + value, 0), contributors: known.length, missing };
  if (op === 'min') return { value: Math.min(...known), contributors: known.length, missing };
  if (op === 'max') return { value: Math.max(...known), contributors: known.length, missing };
  return { value: known.reduce((sum, value) => sum + value, 0) / known.length, contributors: known.length, missing };
}

export function executeOrdinal(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'ordinal' }>,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const prepared = prepareFilter(ctx, query.filter, options);
  if ('reply' in prepared) return prepared;
  const filter = prepared.filter;
  if (filter) {
    const refError = validateSceneFilter(ctx, filter);
    if (refError) return filterErrorResult(refError);
  }
  const infos = filter ? filterSceneInfos(ctx, ctx.allSceneInfos, filter) : ctx.allSceneInfos;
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
      return { reply: invalid(`There are only ${plural(pool.length, 'scheduled scene')}; ordinal ${query.which} is out of range.`) };
    }
  }
  const info = pool[index];
  const day = info.date ? findDay(ctx.snap, info.date) : undefined;
  const ordinalLabel = query.which === 'first' ? 'first' : query.which === 'last' ? 'last' : ordinalSuffix(query.which);
  return sceneOrdinalResult(ctx, info, ordinalLabel, day, filter);
}

function sceneOrdinalResult(
  ctx: VioletQueryContext,
  info: any,
  ordinalLabel: string,
  day: any,
  filter: any,
): ReadExecutionResult {
  return {
    reply: answer(`${sceneLabel(info.scene)} is the ${ordinalLabel} scheduled scene in stripboard order${day ? ` (${dayHeading(day)})` : ''}.`, {
      source: `Schedule › ${ctx.snap.versionName}`,
      card: {
        kind: 'record', title: `${ordinalLabel} scheduled scene · ${sceneLabel(info.scene)}`,
        facts: [
          { id: 'scene', label: 'Scene', value: sceneLabel(info.scene) },
          { id: 'day', label: 'Shoot day', value: day ? dayHeading(day) : 'Unplaced (Boneyard)' },
          { id: 'set', label: 'Set', value: String(info.scene.set || '') || 'Not set' },
          { id: 'location', label: 'Location', value: String(info.scene.location || '') || 'Not set' },
        ],
        notes: [
          'Ordered by stripboard position; Boneyard/unplaced scenes are excluded and disclosed.',
          ...(filter?.dayDate ? [`Filtered to ${formatDateKey(filter.dayDate)}.`] : []),
        ],
      },
    }),
    ...(day ? { dayDate: day.date } : {}),
    sceneResult: { ids: [info.scene.id], label: `${ordinalLabel} scene` },
  };
}

export function executeMost(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'most' }>): ReadExecutionResult {
  const key = canonicalSubjectKey(ctx, query.subject);
  const fieldSubject = fieldSubjectKey(ctx, query.subject);
  if (!key || !fieldSubject || key === 'links' || key === 'budget') {
    return { reply: unavailable(`No numeric field “${query.field}” is available for ${query.subject}.`) };
  }
  let items = resolveItems(ctx, query.subject);
  if (!items) return { reply: unavailable(`No collection matches “${query.subject}”.`) };
  if (query.filter) {
    if (key !== 'scenes') return { reply: unavailable(`I can’t apply that filter to a ${query.subject} ranking.`) };
    const refError = validateSceneFilter(ctx, query.filter);
    if (refError) return filterErrorResult(refError);
    items = filterSceneInfos(ctx, items, query.filter);
  }
  let excludedBudgetLines = 0;
  if (key === 'budgetLines') {
    const all = items;
    items = all.filter((item: any) => item.included !== false);
    excludedBudgetLines = all.length - items.length;
  }
  const field = findScopedField(ctx, fieldSubject, query.field);
  if (!field || !field.getNumeric) return { reply: unavailable(`No disclosed numeric field “${query.field}” is available for ${query.subject}.`) };
  const scored = items.map(item => ({ item, value: field.getNumeric!(ctx, item) })).filter((entry): entry is { item: any; value: number } => entry.value != null && Number.isFinite(entry.value));
  if (!scored.length) return { reply: unavailable(`No numeric ${field.label} values are available.`) };
  const extreme = query.order === 'fewest' ? Math.min(...scored.map(entry => entry.value)) : Math.max(...scored.map(entry => entry.value));
  const tied = scored.filter(entry => entry.value === extreme);
  const labels = tied.map(entry => {
    if (key === 'scenes') return sceneLabel(entry.item.scene);
    if (key === 'days') return dayHeading(entry.item);
    if (key === 'budgetLines') return entry.item.line?.description || entry.item.line?.id || entry.item.id;
    if (key === 'crew') return entry.item.name || entry.item.id;
    return `${entry.item.boardId ? `${entry.item.boardId}. ` : ''}${entry.item.name || entry.item.label || entry.item.id}`;
  });
  const display = formatAggregateValue(field, extreme, ctx);
  const notes: string[] = [];
  if (excludedBudgetLines) notes.push(`${plural(excludedBudgetLines, 'excluded budget line')} ${excludedBudgetLines === 1 ? 'was' : 'were'} left out of the ranking.`);
  if (key === 'scenes') notes.push('Ranking is project-wide and includes Boneyard/unplaced scenes.');
  if ((key === 'cast' || key === 'elements' || !['scenes', 'days', 'crew', 'departments', 'locations', 'budgetLines'].includes(key))
    && /sceneCount|totalPages|smartPages|smartSceneCount|shootTime/i.test(field.key)) {
    notes.push('Ranking uses project-wide element totals, including scenes in the Boneyard where relevant.');
  }
  return {
    reply: answer(tied.length === 1 ? `${labels[0]} has the ${query.order} ${field.label}: ${display}.` : `${tied.length} items tie for the ${query.order} ${field.label} with ${display}: ${labels.join(', ')}.`, {
      source: `Reports schema › ${field.scope}:${field.key}`,
      card: { kind: 'value', title: `${query.order === 'most' ? 'Most' : 'Fewest'} · ${field.label}`, display, steps: labels.map(label => `${label}: ${display}`), notes },
    }),
  };
}

export function executeGroupCount(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'groupCount' }>): ReadExecutionResult {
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
    reply: answer(`${ref.ref.label} has ${plural(total, 'scene')} across ${plural(days.length, 'shoot day')}${unplaced ? ` plus ${unplaced} unplaced` : ''}.`, {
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

export function executeTurnaround(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'turnaround' }>,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const from = resolveRefDate(ctx, query.fromRef, options, 'fromRef');
  if ('reply' in from) return fromRefError(from);
  if (!from.day) return { reply: dayNoShoot(ctx, from.date), dayDate: from.date };
  const first = from.day;
  let second: any;
  if (query.toRef) {
    const to = resolveRefDate(ctx, query.toRef, options, 'toRef');
    if ('reply' in to) return fromRefError(to);
    if (!to.day) return { reply: dayNoShoot(ctx, to.date), dayDate: to.date };
    second = to.day;
    if (second.date === first.date) return { reply: unavailable('Choose two different shoot days to measure turnaround.'), dayDate: first.date };
  } else {
    const index = ctx.snap.days.findIndex(day => day.date === first.date);
    second = ctx.snap.days[index + 1];
    if (!second) return { reply: unavailable(`No shoot day follows ${dayHeading(first)} in the active schedule.`), dayDate: first.date };
  }
  const result = turnaroundBetween(first, second);
  if ('message' in result) return { reply: unavailable(result.message), dayDate: first.date };
  const view = describeTurnaround(ctx.snap, first, second, result);
  return {
    reply: answer(view.text, {
      details: view.details,
      source: `Schedule › ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
      card: view.card,
    }),
    dayDate: second.date,
  };
}

export function executeCompareDays(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'compareDays' }>,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const ra = resolveRefDate(ctx, query.aRef, options, 'aRef');
  if ('reply' in ra) return fromRefError(ra);
  const rb = resolveRefDate(ctx, query.bRef, options, 'bRef');
  if ('reply' in rb) return fromRefError(rb);
  const a = ra.day;
  const b = rb.day;
  if (!a) return { reply: dayNoShoot(ctx, ra.date), dayDate: ra.date };
  if (!b) return { reply: dayNoShoot(ctx, rb.date), dayDate: rb.date };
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
  };
}

export function executeCompareEntities(ctx: VioletQueryContext, query: Extract<VioletReadQuery, { kind: 'compareEntities' }>): ReadExecutionResult {
  const first = resolveElementReference(ctx.project, query.a);
  const second = resolveElementReference(ctx.project, query.b);
  if (first.kind !== 'resolved') return { reply: unavailable(first.kind === 'ambiguous' ? `“${query.a}” matches more than one element.` : first.message) };
  if (second.kind !== 'resolved') return { reply: unavailable(second.kind === 'ambiguous' ? `“${query.b}” matches more than one element.` : second.message) };
  const firstInfos = scenesForElement(ctx.project, ctx.snap, first.ref);
  const secondInfos = scenesForElement(ctx.project, ctx.snap, second.ref);
  const secondIds = new Set(secondInfos.map(info => info.scene.id));
  const shared = firstInfos.filter(info => secondIds.has(info.scene.id)).length;
  const diff = firstInfos.length - secondInfos.length;
  const sharedText = ` (${shared} shared)`;
  const text = diff === 0
    ? `${first.ref.label} and ${second.ref.label} each appear in ${plural(firstInfos.length, 'scene')}${sharedText}.`
    : diff > 0
      ? `${first.ref.label} has ${diff} more scene${diff === 1 ? '' : 's'} than ${second.ref.label} (${firstInfos.length} vs ${secondInfos.length}; ${shared} shared).`
      : `${second.ref.label} has ${-diff} more scene${diff === -1 ? '' : 's'} than ${first.ref.label} (${secondInfos.length} vs ${firstInfos.length}; ${shared} shared).`;
  return {
    reply: answer(text, {
      source: `Breakdown / Schedule › ${ctx.snap.versionName}`,
      card: {
        kind: 'record', title: `${first.ref.label} vs ${second.ref.label}`,
        facts: [
          { id: 'a', label: first.ref.label, value: `${plural(firstInfos.length, 'scene')} (${firstInfos.filter(info => !info.scheduled).length} unplaced)` },
          { id: 'b', label: second.ref.label, value: `${plural(secondInfos.length, 'scene')} (${secondInfos.filter(info => !info.scheduled).length} unplaced)` },
        ],
        notes: ['Scene counts include unplaced Boneyard scenes.'],
      },
    }),
  };
}