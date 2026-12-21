/** Day, day-element and budget-summary reads (RM-517–519). */
import { computeBudget } from '../../budget/calc';
import { formatMoneyExact } from '../calculate';
import { formatPageCount } from '../../utils';
import { resolveCategoryWord } from '../references';
import { sceneLabel } from '../../a11yLabels';
import { dayHeading, displayTime } from '../project';
import { formatDateKey } from '../dates';
import type { VioletReadQuery } from './types';
import type { VioletQueryContext } from './context';
import { canonicalCategory, resolveItems } from './aggregate';
import {
  answer, castRows, categoryCardIcon, categoryCountNoun, dayNoShoot, dayTimingSummary, fromRefError,
  invalid, plural, resolveRefDate, sceneInfosForDay as daySceneInfos, sceneTable, unavailable, type ReadExecuteOptions,
  type ReadExecutionResult,
} from './executeShared';

export function executeDay(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'daySummary' | 'dayAttr' }>,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const resolved = resolveRefDate(ctx, query.dateRef, options, 'dateRef');
  if ('reply' in resolved) return fromRefError(resolved);
  if (!resolved.day) return { reply: dayNoShoot(ctx, resolved.date), dayDate: resolved.date };
  const day = resolved.day;
  const attr = query.kind === 'daySummary' ? undefined : query.attr;
  const timing = dayTimingSummary(ctx, day);
  const sceneCount = day.scenes.filter((entry: any) => !!entry.scene).length;
  const crewCount = day.crew.filter((entry: any) => !entry.noCall).length;
  const location = day.masterLocation?.name || (day.sceneLocations || []).join(', ') || 'Unset';

  if (!attr) {
    const timingFacts = [
      { id: 'call', label: 'Call', value: displayTime(timing.call) },
      { id: 'wrap', label: 'Wrap', value: timing.wrap ? displayTime(timing.wrap) : 'Missing' },
      { id: 'span', label: 'Scheduled span', value: timing.span || 'Missing' },
      ...timing.actualFacts,
    ];
    const facts = [
      { id: 'date', label: 'Date', value: formatDateKey(day.date) },
      ...timingFacts,
      { id: 'scenes', label: 'Scenes', value: String(sceneCount) },
      { id: 'cast', label: 'Cast', value: String(day.cast.length) },
      { id: 'crew', label: 'Crew', value: String(crewCount) },
      { id: 'location', label: 'Location', value: location },
      { id: 'warnings', label: 'Rule warnings', value: day.violations?.length ? String(day.violations.length) : 'None' },
    ];
    const warnings = (day.violations || []).map((violation: any) => violation.message);
    return {
      reply: answer(`${dayHeading(day)}: ${displayTime(day.callTime)} call, ${day.wrap ? displayTime(day.wrap) : 'no wrap'} wrap, ${plural(sceneCount, 'scene')}, ${plural(day.cast.length, 'cast member')}, ${plural(crewCount, 'crew member')}, ${day.violations?.length ? plural(day.violations.length, 'rule warning') : 'no rule warnings'}.`, {
        source: `Production › Day Manager › ${dayHeading(day)} · Schedule ${ctx.snap.versionName} · Calendar ${ctx.snap.calendarVersionName}`,
        card: {
          kind: 'record', title: dayHeading(day), facts,
          notes: [
            day.masterLocation?.name ? `Master location: ${day.masterLocation.name}.` : 'Master location: unset.',
            `Scenes: ${day.scenes.map((entry: any) => entry.scene ? sceneLabel(entry.scene) : '').filter(Boolean).join(', ') || 'None'}`,
            `Cast: ${day.cast.map((entry: any) => entry.name).join(', ') || 'None'}`,
            ...timing.notes,
          ],
          ...(warnings.length ? { warnings } : {}),
        },
      }),
      dayDate: day.date,
    };
  }

  if (attr === 'date') {
    return {
      reply: answer(`${dayHeading(day)} is ${formatDateKey(day.date)}.`, {
        source: `Production › Day Manager › ${dayHeading(day)}`,
        card: { kind: 'record', title: `${dayHeading(day)} · Date`, facts: [{ id: 'date', label: 'Date', value: formatDateKey(day.date) }] },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'pages') {
    const pages = day.scenes.reduce((sum: number, entry: any) => {
      const raw = entry.scene?.pageCountDecimal;
      const value = raw == null || raw === '' ? NaN : Number(raw);
      return sum + (Number.isFinite(value) ? value : 0);
    }, 0);
    const display = formatPageCount(pages);
    return {
      reply: answer(`${dayHeading(day)} has ${display} page${pages === 1 ? '' : 's'} scheduled.`, {
        source: `Schedule › ${ctx.snap.versionName} · ${dayHeading(day)}`,
        card: { kind: 'record', title: `${dayHeading(day)} · Pages`, facts: [{ id: 'pages', label: 'Total pages', value: display }] },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'call') {
    return {
      reply: answer(`${dayHeading(day)} starts at ${displayTime(day.callTime)}.`, {
        details: [`Date: ${formatDateKey(day.date)}`, `Scenes scheduled: ${sceneCount}`, ...timing.notes],
        source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.snap.versionName}`,
        card: {
          kind: 'record', title: dayHeading(day),
          facts: [
            { id: 'date', label: 'Date', value: formatDateKey(day.date) },
            { id: 'call', label: 'Day call', value: displayTime(day.callTime) },
            { id: 'scenes', label: 'Scenes scheduled', value: String(sceneCount) },
            ...timing.actualFacts,
          ],
          notes: timing.notes,
        },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'wrap') {
    const facts = [
      { id: 'call', label: 'Call', value: displayTime(timing.call) },
      { id: 'wrap', label: 'Wrap', value: timing.wrap ? displayTime(timing.wrap) : 'Missing' },
      { id: 'span', label: 'Scheduled span', value: timing.span || 'Missing' },
      ...timing.actualFacts,
    ];
    return {
      reply: answer(timing.wrap ? `${dayHeading(day)} wraps at ${displayTime(timing.wrap)}.` : `${dayHeading(day)} has no scheduled wrap.`, {
        details: timing.notes,
        source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.snap.versionName}`,
        card: { kind: 'record', title: dayHeading(day), facts, notes: timing.notes },
      }),
      dayDate: day.date,
    };
  }
  if (attr === 'hours') {
    return {
      reply: answer(timing.span ? `${dayHeading(day)} is scheduled for ${timing.span}.` : `${dayHeading(day)} has missing call/wrap timing.`, {
        details: timing.notes,
        source: `Production › Day Manager › ${dayHeading(day)}`,
        card: {
          kind: 'record', title: dayHeading(day),
          facts: [
            { id: 'span', label: 'Scheduled span', value: timing.span || 'Missing' },
            { id: 'call', label: 'Call', value: displayTime(timing.call) },
            { id: 'wrap', label: 'Wrap', value: timing.wrap ? displayTime(timing.wrap) : 'Missing' },
            ...timing.actualFacts,
          ],
          notes: timing.notes,
        },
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
      reply: answer(violations.length ? `${plural(violations.length, 'rule warning')} on ${dayHeading(day)}.` : `No rule warnings on ${dayHeading(day)}.`, {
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
      reply: answer(entries.length ? `${plural(entries.length, 'cast member')} scheduled on ${dayHeading(day)}.` : `No cast are scheduled on ${dayHeading(day)}.`, {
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
      reply: answer(crew.length ? `${plural(crew.length, 'crew member')} scheduled on ${dayHeading(day)}.` : `No crew are scheduled on ${dayHeading(day)}.`, {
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
  const infos = daySceneInfos(ctx, day);
  return {
    reply: answer(`${dayHeading(day)} has ${plural(infos.length, 'scene')} scheduled.`, {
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

export function executeDayElements(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'dayElements' }>,
  options: ReadExecuteOptions,
): ReadExecutionResult {
  const resolved = resolveRefDate(ctx, query.dateRef, options, 'dateRef');
  if ('reply' in resolved) return fromRefError(resolved);
  if (!resolved.day) return { reply: dayNoShoot(ctx, resolved.date), dayDate: resolved.date };
  const day = resolved.day;
  const rawCat = query.category.trim().toLowerCase();
  const category = resolveCategoryWord(ctx.project, query.category) || query.category;
  const label = category === 'element' ? 'Elements'
    : (canonicalCategory(ctx.project, category) ? categoryLabelText(ctx, category) : query.category);
  const rawEntries: { entry: any; category: string; label: string }[] = [];
  if (category === 'element' || rawCat === 'elements' || rawCat === 'element') {
    for (const [key, list] of Object.entries(day.elements || {})) {
      for (const entry of (list as any[]) || []) rawEntries.push({ entry, category: key, label: categoryLabelText(ctx, key) });
    }
    for (const entry of day.cast || []) rawEntries.push({ entry: { ...entry, category: 'cast' }, category: 'cast', label: categoryLabelText(ctx, 'cast') });
  } else {
    const entries = (day.elements?.[category] || []) as any[];
    for (const entry of entries) rawEntries.push({ entry, category, label });
    if (category === 'cast') {
      for (const entry of day.cast || []) rawEntries.push({ entry, category: 'cast', label });
    }
  }
  const firstSceneFor = (entry: any): string => {
    if (entry.added || !entry.firstScene) return entry.added ? 'Added' : '—';
    const scene = day.scenes[entry.firstScene - 1]?.scene;
    if (scene) return sceneLabel(scene);
    return `Position ${entry.firstScene}`;
  };
  const rows = rawEntries.map(({ entry, category: catKey, label: catLabel }) => ({
    id: `${catKey}:${entry.key}`,
    cells: {
      category: catLabel,
      id: entry.boardId || entry.key,
      name: entry.name || entry.key,
      firstScene: firstSceneFor(entry),
      call: entry.firstCallTime ? displayTime(entry.firstCallTime) : '—',
    },
  }));
  const noun = label === 'Elements' ? 'elements' : categoryCountNoun(label);
  return {
    reply: answer(rawEntries.length ? `${rawEntries.length} ${noun} on ${dayHeading(day)}: ${rawEntries.map(({ entry }) => entry.boardId ? `${entry.boardId}. ${entry.name || entry.key}` : (entry.name || entry.key)).join(', ')}.` : `No ${noun} are on ${dayHeading(day)}.`, {
      source: `Production › Day Manager › ${dayHeading(day)} · ${ctx.snap.versionName}`,
      card: {
        kind: 'collection', title: `${label} · ${dayHeading(day)}`,
        ...(category !== 'element' ? { icon: categoryCardIcon(ctx.project, category) } : {}),
        table: {
          columns: [
            { key: 'category', label: 'Category', width: 95 },
            { key: 'id', label: 'Board ID', width: 65, align: 'center' },
            { key: 'name', label: 'Element', width: 170 },
            { key: 'firstScene', label: 'First scene', width: 120, align: 'center' },
            { key: 'call', label: 'Call', width: 85, align: 'center' },
          ],
          rows, total: rows.length, offset: 0, empty: 'No elements of this category are on the day.',
        },
        notes: ['First scene shows the scene label at that stripboard position; manually added elements show “Added”.'],
      },
    }),
    dayDate: day.date,
  };
}

function categoryLabelText(ctx: VioletQueryContext, key: string): string {
  const resolved = resolveCategoryWord(ctx.project, key) || key;
  if (resolved === 'element') return 'Elements';
  const custom = ctx.project.customCategories?.find(category => category.key === resolved);
  if (custom?.label) return custom.label;
  const labels: Record<string, string> = {
    cast: 'Cast', props: 'Props', set: 'Sets', vehicles: 'Vehicles', wardrobe: 'Wardrobe',
    makeup: 'Makeup', sfx: 'SFX', vfx: 'VFX', sound: 'Sound', music: 'Music', stunts: 'Stunts',
    weapons: 'Weapons', greenery: 'Greenery', backgroundActors: 'Background Actors',
    animalsAndWranglers: 'Animals & Wranglers', artDept: 'Art Department',
  };
  return labels[resolved] || resolved;
}

export function executeBudgetSummary(ctx: VioletQueryContext): ReadExecutionResult {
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

export function executeCategorySummary(
  ctx: VioletQueryContext,
  query: Extract<VioletReadQuery, { kind: 'categorySummary' }>,
): ReadExecutionResult {
  const resolved = resolveCategoryWord(ctx.project, query.category) || query.category;
  const category = resolved === 'cast' ? 'cast' : resolved;
  const items = resolveItems(ctx, category) || [];
  if (!items.length && !resolveCategoryWord(ctx.project, query.category)) {
    return { reply: unavailable(`I don’t recognise “${query.category}” as an element category.`) };
  }
  const label = categoryLabelText(ctx, category);
  const noun = /^cast$/i.test(category) ? 'cast member' : categoryCountNoun(label) === label.toLowerCase() && !/s$/i.test(label) ? `${label} element` : categoryCountNoun(label);
  const nounPlural = noun === 'cast member' ? 'cast members' : (/s$/.test(noun) ? noun : `${noun}s`);
  const rows = items.map((item: any) => ({
    id: String(item.id),
    cells: {
      id: item.boardId || item.id,
      name: item.name || item.id,
      ...(item.details?.performer ? { performer: item.details.performer } : {}),
    },
  }));
  const columns = [
    { key: 'id', label: 'Board ID', width: 75, align: 'center' as const },
    { key: 'name', label: label, width: 230 },
    ...(items.some((item: any) => item.details?.performer) ? [{ key: 'performer', label: 'Performer', width: 170 }] : []),
  ];
  return {
    reply: answer(`${label} — ${items.length} ${items.length === 1 ? noun : nounPlural} in the project.`, {
      source: `Breakdown › ${label} › ${ctx.project.title || 'project'}`,
      result: { value: items.length, display: String(items.length) },
      card: {
        kind: 'collection', title: `${label} · Category`,
        icon: categoryCardIcon(ctx.project, category),
        table: {
          columns,
          rows, total: rows.length, offset: 0, empty: `No ${label} elements are in the project.`,
        },
        notes: [`Category: ${label}. Custom category icons are used in @ mention suggestions.`],
      },
    }),
  };
}
