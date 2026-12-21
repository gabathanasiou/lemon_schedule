/** Call-timeline answer builders for Violet (RM-500). Pure reply shaping
 * driven by a host adapter; all data comes from canonical call/DayView models. */
import type { Project } from '../../types';
import type { Interpretation, VioletReply } from './types';
import { resolveTime } from './dates';
import { sceneLabel } from '../a11yLabels';
import type { CardAction } from './cards';
import { dayHeading, displayTime, findDay, snapshotSchedule } from './project';
import { resolveElementReference, toElementReference, type ElementReference } from './references';
import { resolveDepartmentName } from './queries';
import {
  clockMinutes, companyMoveBetween, crewCallRows, crewWorkload, dayLocationNames, dayTiming,
  emptyShootDays, explainElementCall, isEarlierClock, longestDays, overrideRows, precallRows,
  turnaroundBetween,
} from './calls';
import type { VioletExplainHost } from './answerHost';

export function answerElementCall(host: VioletExplainHost, direct: Interpretation): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to explain call times.');
    const phrase = (direct.slots.element || '').trim();
    let ref: ElementReference | null = null;
    const resolved = resolveElementReference(project, phrase);
    if (resolved.kind === 'resolved') ref = resolved.ref;
    if (!ref) {
      const dept = resolveDepartmentName(project, phrase);
      if (dept.kind === 'resolved') return answerDepartmentCall(host, project, dept.name, direct.slots.date);
      if (dept.kind === 'ambiguous') {
        return host.unavailable(`“${phrase}” matches more than one crew department.`, { details: dept.matches });
      }
      const replied = host.resolveQueryElement(phrase);
      if (host.isVioletReply(replied)) return replied;
      ref = replied;
    }
    const dateResult = host.explainDate(direct.slots.date);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return host.answerNoDay(project, dateResult.date);
    const explanation = explainElementCall(project, day, ref);
    if ('message' in explanation) return host.unavailable(`${dayHeading(day)}: ${explanation.message}`);
    const steps = [
      `Anchor: first scene call ${displayTime(explanation.anchor)}${explanation.added ? ' (added to the day; uses the day call)' : ''}`,
      ...explanation.stages.map(stage =>
        `${stage.label}: ${stage.time ? displayTime(stage.time) : 'Missing'}${stage.source === 'override' ? ` · override ${stage.expr || ''}` : ' · computed'}${stage.dayOffset ? (stage.dayOffset > 0 ? ' (next day)' : ' (previous day)') : ''}${stage.issue ? ` · ${stage.issue}` : ''}`),
      `Day base call: ${displayTime(day.callTime)}`,
    ];
    const warnings = [
      ...explanation.stages.filter(stage => stage.issue).map(stage => `${stage.label}: ${stage.issue}`),
      ...explanation.stages.filter(stage => !stage.time && !stage.issue).map(stage => `${stage.label} has no resolved time.`),
    ];
    const notes = [
      `Stage order: ${explanation.stageKeys.length ? explanation.stageKeys.join(' → ') : 'no stages configured for this category'}.`,
      ...(Object.keys(explanation.overrides).length
        ? [`Stored overrides: ${Object.entries(explanation.overrides).map(([key, value]) => `${key} = ${value}`).join('; ')}.`]
        : ['No per-element call overrides are set on this day.']),
      'Scheduled times only; captured actual hours come from Daily Reports and are not changed here.',
    ];
    let text = explanation.earliest
      ? `${ref.label} starts at ${displayTime(explanation.earliest)} on ${dayHeading(day)}.`
      : `${ref.label} has no resolved call stages on ${dayHeading(day)}.`;
    if (direct.slots.time) {
      const parsed = resolveTime(direct.slots.time);
      if (parsed.kind === 'resolved') {
        const matches = explanation.stages.filter(stage => stage.time === parsed.time);
        if (matches.length) {
          text = `${ref.label}'s ${matches.map(match => match.label).join('/')} call is ${displayTime(parsed.time)} on ${dayHeading(day)}. ${matches.map(match => match.source === 'override' ? `Override: ${match.expr || 'absolute'}.` : 'Computed from the configured stage chain.').join(' ')}`;
        } else {
          text = `${ref.label}'s computed call on ${dayHeading(day)} does not include ${displayTime(parsed.time)}; earliest is ${explanation.earliest ? displayTime(explanation.earliest) : 'unknown'}.`;
          warnings.push(`No computed stage resolves to ${displayTime(parsed.time)}.`);
        }
      } else if (parsed.kind === 'invalid') return host.invalid(parsed.message);
      else warnings.push('The stated time is ambiguous (AM/PM); the computed chain is shown.');
    }
    return host.answer(text, {
      source: `Call Times › ${dayHeading(day)}`,
      card: {
        kind: 'sequence',
        title: `${ref.label} · Call chain`,
        steps,
        notes,
        ...(warnings.length ? { warnings } : {}),
      },
    });
  }

export function answerDepartmentCall(host: VioletExplainHost, project: Project, department: string, rawDate?: string): VioletReply {
    const dateResult = host.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return host.answerNoDay(project, dateResult.date);
    const row = precallRows(project, day).find(item => item.dept === department);
    if (!row) return host.unavailable(`No ${department} department is configured on ${dayHeading(day)}.`);
    const sourceLabel = row.dayOverride ? 'Day pre-call override' : row.expression ? 'Template pre-call' : 'Day call';
    const facts = [
      { id: 'day', label: 'Day', value: dayHeading(day) },
      { id: 'dept', label: 'Department', value: department },
      { id: 'call', label: 'Department call', value: row.time ? displayTime(row.time) : 'Missing' },
      { id: 'dayCall', label: 'Day call', value: displayTime(day.callTime) },
      { id: 'expr', label: 'Expression', value: row.expression || '—' },
      { id: 'source', label: 'Source', value: sourceLabel },
    ];
    const card = { kind: 'record' as const, title: `${department} · Department call`, facts, ...(row.issue ? { warnings: [row.issue] } : {}) };
    if (!row.time) {
      return host.answer(`${department} department call on ${dayHeading(day)} could not be resolved.`, {
        source: `Call Times › ${dayHeading(day)}`, card,
      });
    }
    return host.answer(`${department} department starts at ${displayTime(row.time)} on ${dayHeading(day)}.`, {
      source: `Call Times › ${dayHeading(day)}`, card,
    });
  }

export function answerDayTiming(host: VioletExplainHost, rawDate?: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to explain day timing.');
    const dateResult = host.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return host.answerNoDay(project, dateResult.date);
    const timing = dayTiming(project, day);
    const scheduledLabel = timing.scheduledLabel || 'Unknown (missing call or wrap)';
    const actualCall = timing.actual?.call ? displayTime(timing.actual.call) : 'Missing';
    const actualWrap = timing.actual?.wrap ? displayTime(timing.actual.wrap) : 'Missing';
    const actualSpan = timing.actual ? (timing.actual.spanLabel || 'Unknown') : 'Not captured';
    const actualSource = timing.actual ? `${timing.actual.status === 'confirmed' ? 'Confirmed' : 'Draft'} report rev ${timing.actual.revision}` : 'Not captured';
    const text = `${dayHeading(day)}: scheduled ${timing.call ? displayTime(timing.call) : 'Missing call'}${timing.wrap ? `–${displayTime(timing.wrap)}` : ''}; scheduled span ${scheduledLabel}. Captured actual: ${timing.actual ? `${actualCall}–${actualWrap} (${actualSpan})` : 'not captured'}.`;
    const warnings: string[] = [];
    if (timing.scheduledMinutes == null) warnings.push('Scheduled call or wrap is missing; scheduled span is unknown, not zero.');
    return host.answer(text, {
      source: `Day Manager › ${dayHeading(day)}`,
      card: {
        kind: 'record',
        title: `${dayHeading(day)} · Timing`,
        facts: [
          { id: 'call', label: 'Scheduled call', value: timing.call ? displayTime(timing.call) : 'Missing' },
          { id: 'wrap', label: 'Scheduled wrap', value: timing.wrap ? displayTime(timing.wrap) : 'Missing' },
          { id: 'span', label: 'Scheduled span', value: scheduledLabel },
          { id: 'actualCall', label: 'Captured actual call', value: actualCall },
          { id: 'actualWrap', label: 'Captured actual wrap', value: actualWrap },
          { id: 'actualSpan', label: 'Captured actual span', value: actualSpan },
          { id: 'actualSource', label: 'Actual source', value: actualSource },
        ],
        notes: ['Scheduled times come from the active stripboard; captured actuals come only from Daily Report entries and are never mixed.'],
        ...(warnings.length ? { warnings } : {}),
      },
    });
  }

export function answerLongestDays(host: VioletExplainHost): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to compare day lengths.');
    const snap = snapshotSchedule(project);
    if (!snap.days.length) return host.unavailable('No shoot days are scheduled in the active version.');
    const report = longestDays(snap);
    const shown = report.rows.slice(0, 8);
    const top = shown[0];
    const text = top?.minutes != null
      ? `${dayHeading(top.day)} is the longest scheduled day at ${top.label}${report.missing ? `; ${report.missing} day${report.missing === 1 ? ' has' : 's have'} missing call/wrap and are not ranked.` : '.'}`
      : `No day has both a valid scheduled call and wrap; ${report.missing} day${report.missing === 1 ? ' is' : 's are'} missing times.`;
    const rows = shown.map((row, index) => ({
      id: `${row.day.sectionIndex}:${row.day.date}`,
      cells: {
        rank: String(index + 1),
        day: dayHeading(row.day),
        call: row.call ? displayTime(row.call) : 'Missing',
        wrap: row.wrap ? displayTime(row.wrap) : 'Missing',
        span: row.label || 'Unknown',
      },
    }));
    return host.answer(text, {
      source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
      card: {
        kind: 'collection',
        title: 'Longest scheduled days',
        table: {
          columns: [
            { key: 'rank', label: '#', width: 40, align: 'right' },
            { key: 'day', label: 'Shoot day', width: 210 },
            { key: 'call', label: 'Call', width: 85, align: 'center' },
            { key: 'wrap', label: 'Wrap', width: 85, align: 'center' },
            { key: 'span', label: 'Scheduled span', width: 100, align: 'right' },
          ],
          rows, total: report.rows.length, offset: 0, empty: 'No shoot days to rank.',
        },
        notes: [
          ...(report.rows.length > shown.length ? [`Showing the top ${shown.length} of ${report.rows.length} shoot days.`] : []),
          'Ranked by scheduled call-to-wrap span only; captured actual hours are reported separately.',
        ],
        ...(report.missing ? { warnings: [`${report.missing} shoot day${report.missing === 1 ? '' : 's'} have missing call or wrap times; their span is unknown, not zero.`] } : {}),
      },
    });
  }

export function answerEarliestCall(host: VioletExplainHost, rawDate?: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to find the earliest call.');
    const dateResult = host.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return host.answerNoDay(project, dateResult.date);
    const candidates: { label: string; time: string; source: string }[] = [];
    for (const row of crewCallRows(project, day)) {
      if (row.noCall || !row.resolvedCall) continue;
      candidates.push({ label: `${row.name} (${row.role})`, time: row.resolvedCall, source: `Crew call · ${row.sourceLabel}` });
    }
    for (const entry of day.scenes) {
      if (entry.scene && entry.callTime) candidates.push({ label: sceneLabel(entry.scene), time: entry.callTime, source: 'Scene call' });
    }
    const elementEntries = [
      ...day.cast,
      ...Object.values(day.elements).flat(),
    ];
    for (const entry of elementEntries) {
      const ref = toElementReference(project, entry.category, {
        id: entry.key,
        name: entry.name,
        ...(entry.boardId ? { boardId: entry.boardId } : {}),
      });
      const explanation = explainElementCall(project, day, ref);
      if (explanation.ok && explanation.earliest) {
        candidates.push({ label: ref.label, time: explanation.earliest, source: 'Element call chain' });
      }
    }
    if (!candidates.length) return host.unavailable(`${dayHeading(day)} has no resolved calls.`);
    let earliest: string | undefined;
    for (const candidate of candidates) {
      if (isEarlierClock(candidate.time, earliest)) earliest = candidate.time;
    }
    if (!earliest) return host.unavailable(`${dayHeading(day)} has no valid call times.`);
    const earliestMinutes = clockMinutes(earliest);
    const tied = candidates.filter(candidate => clockMinutes(candidate.time) === earliestMinutes);
    const sorted = [...candidates].sort((a, b) => (isEarlierClock(a.time, b.time) ? -1 : isEarlierClock(b.time, a.time) ? 1 : a.label.localeCompare(b.label)));
    const rows = sorted.slice(0, 12).map((candidate, index) => ({
      id: `${index}:${candidate.label}`,
      cells: { call: displayTime(candidate.time), who: candidate.label, source: candidate.source },
    }));
    return host.answer(
      `Earliest call on ${dayHeading(day)} is ${displayTime(earliest)}: ${tied.slice(0, 4).map(item => item.label).join(', ')}${tied.length > 4 ? ` and ${tied.length - 4} more` : ''}.`,
      {
        source: `Call Times / Day Manager › ${dayHeading(day)}`,
        card: {
          kind: 'collection',
          title: `Earliest calls · ${dayHeading(day)}`,
          table: {
            columns: [
              { key: 'call', label: 'Call', width: 90, align: 'center' },
              { key: 'who', label: 'Who / what', width: 250 },
              { key: 'source', label: 'Source', width: 150 },
            ],
            rows, total: sorted.length, offset: 0, empty: 'No resolved calls on this day.',
          },
          notes: [
            ...(sorted.length > rows.length ? [`Showing the first ${rows.length} of ${sorted.length} call entries.`] : []),
            'Scheduled crew, cast/element and scene calls only; actual calls from Daily Reports are separate.',
          ],
        },
      },
    );
  }

export function answerPrecalls(host: VioletExplainHost, rawDate?: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check pre-calls.');
    const dateResult = host.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return host.answerNoDay(project, dateResult.date);
    const rows = precallRows(project, day).filter(row => row.expression || row.dayOverride || row.issue);
    if (!rows.length) {
      return host.answer(`No department pre-calls are set on ${dayHeading(day)}; departments use the day call ${displayTime(day.callTime)}.`, {
        source: `Call Times › ${dayHeading(day)}`,
      });
    }
    const issues = rows.filter(row => row.issue);
    return host.answer(`${rows.length} department pre-call${rows.length === 1 ? '' : 's'} on ${dayHeading(day)}.`, {
      source: `Call Times › ${dayHeading(day)}`,
      card: {
        kind: 'collection',
        title: `Pre-calls · ${dayHeading(day)}`,
        table: {
          columns: [
            { key: 'dept', label: 'Department', width: 150 },
            { key: 'expr', label: 'Pre-call', width: 150 },
            { key: 'time', label: 'Resolved', width: 95, align: 'center' },
            { key: 'basis', label: 'Basis', width: 110 },
            { key: 'issue', label: 'Issue', width: 150 },
          ],
          rows: rows.map(row => ({
            id: row.dept,
            cells: {
              dept: row.dept,
              expr: row.expression || '—',
              time: row.time ? displayTime(row.time) : 'Missing',
              basis: row.dayOverride ? 'Day override' : row.expression ? 'Template' : 'Day call',
              issue: row.issue || '—',
            },
          })),
          total: rows.length, offset: 0, empty: 'No department pre-calls are set.',
        },
        notes: [`Day call: ${displayTime(day.callTime)}. Pre-calls resolve against the day call and anchor department crew calls.`],
        ...(issues.length ? { warnings: issues.map(row => `${row.dept}: ${row.issue}`) } : {}),
      },
    });
  }

export function answerOverrides(host: VioletExplainHost, rawDate?: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to inspect call overrides.');
    const dateResult = host.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return host.answerNoDay(project, dateResult.date);
    const rows = overrideRows(project, day);
    if (!rows.length) {
      return host.answer(`No call overrides are set on ${dayHeading(day)}; the default call chain applies.`, {
        source: `Call Times › ${dayHeading(day)}`,
      });
    }
    return host.answer(`${rows.length} call override${rows.length === 1 ? '' : 's'} on ${dayHeading(day)}.`, {
      source: `Call Times › ${dayHeading(day)}`,
      card: {
        kind: 'collection',
        title: `Call overrides · ${dayHeading(day)}`,
        table: {
          columns: [
            { key: 'kind', label: 'Kind', width: 140 },
            { key: 'target', label: 'Target', width: 230 },
            { key: 'expr', label: 'Expression', width: 140 },
          ],
          rows: rows.map((row, index) => ({
            id: `${index}:${row.kind}:${row.target}`,
            cells: { kind: row.kind, target: row.target, expr: row.expression },
          })),
          total: rows.length, offset: 0, empty: 'No overrides on this day.',
        },
        notes: [`Day call: ${displayTime(day.callTime)}. Unoverridden stages keep their configured defaults.`],
      },
    });
  }

export function answerTurnaround(host: VioletExplainHost, slots: Record<string, string>): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check turnaround.');
    const snap = snapshotSchedule(project);
    const rawA = slots.a || slots.c || '';
    const rawB = slots.b || slots.d || '';
    const thatDay = host.getLastDayDate?.();
    const dateOptions = { remember: false, ...(thatDay ? { thatDay } : {}) };
    const resolvedA = host.resolveDateRef(rawA, dateOptions);
    if (resolvedA.kind !== 'resolved') return host.invalid(resolvedA.kind === 'invalid' ? resolvedA.message : 'Which day do you mean?');
    const first = findDay(snap, resolvedA.date);
    if (!first) return host.answerNoDay(project, resolvedA.date);
    let second;
    if (rawB) {
      const resolvedB = host.resolveDateRef(rawB, dateOptions);
      if (resolvedB.kind !== 'resolved') return host.invalid(resolvedB.kind === 'invalid' ? resolvedB.message : 'Which day do you mean?');
      second = findDay(snap, resolvedB.date);
      if (!second) return host.answerNoDay(project, resolvedB.date);
      if (second.date === first.date) return host.unavailable('Choose two different shoot days to measure turnaround.');
    } else {
      const index = snap.days.findIndex(day => day.date === first.date);
      second = snap.days[index + 1];
      if (!second) return host.unavailable(`No shoot day follows ${dayHeading(first)} in the active schedule.`);
    }
    host.rememberDay?.(second.date);
    const result = turnaroundBetween(first, second);
    if ('message' in result) return host.unavailable(result.message);
    const firstIndex = snap.days.findIndex(day => day.date === first.date);
    const secondIndex = snap.days.findIndex(day => day.date === second.date);
    const intervening = secondIndex > firstIndex + 1
      ? snap.days.slice(firstIndex + 1, secondIndex).map(day => dayHeading(day))
      : [];
    const restNote = intervening.length
      ? `Intervening shoot day${intervening.length === 1 ? '' : 's'}: ${intervening.join(', ')} — this elapsed interval is not uninterrupted rest.`
      : 'No intervening shoot days fall between these endpoints.';
    return host.answer(
      `${dayHeading(first)} wraps at ${displayTime(first.wrap)} → ${dayHeading(second)} calls at ${displayTime(second.callTime)} = ${result.label} turnaround.${intervening.length ? ` Intervening shoot day${intervening.length === 1 ? '' : 's'}: ${intervening.join(', ')} (not uninterrupted rest).` : ''}`,
      {
        source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
        card: {
          kind: 'record',
          title: `Turnaround · ${dayHeading(first)} → ${dayHeading(second)}`,
          facts: [
            { id: 'from', label: 'From wrap', value: result.from },
            { id: 'to', label: 'To call', value: result.to },
            { id: 'turnaround', label: 'Turnaround', value: result.label },
            { id: 'basis', label: 'Basis', value: 'Scheduled wrap and call only' },
            ...(intervening.length ? [{ id: 'intervening', label: 'Intervening shoot days', value: intervening.join(', ') }] : []),
          ],
          notes: [
            'No minimum-rest policy is evaluated here; captured actual wrap/call times are reported separately from Daily Reports.',
            restNote,
          ],
        },
      },
    );
  }

export function answerCompanyMove(host: VioletExplainHost, rawA?: string, rawB?: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check company moves.');
    const snap = snapshotSchedule(project);
    if (!snap.days.length) return host.unavailable('No shoot days are scheduled in the active version.');
    if (rawA && rawB) {
      const thatDay = host.getLastDayDate?.();
      const dateOptions = { remember: false, ...(thatDay ? { thatDay } : {}) };
      const ra = host.resolveDateRef(rawA, dateOptions);
      if (ra.kind !== 'resolved') return host.invalid(ra.kind === 'invalid' ? ra.message : 'Which day do you mean?');
      const rb = host.resolveDateRef(rawB, dateOptions);
      if (rb.kind !== 'resolved') return host.invalid(rb.kind === 'invalid' ? rb.message : 'Which day do you mean?');
      const a = findDay(snap, ra.date);
      if (!a) return host.answerNoDay(project, ra.date);
      const b = findDay(snap, rb.date);
      if (!b) return host.answerNoDay(project, rb.date);
      host.rememberDay?.(b.date);
      const result = companyMoveBetween(a, b);
      if ('message' in result) return host.unavailable(result.message);
      return host.answer(
        result.move
          ? `Yes — company move from ${dayHeading(a)} (${result.from.join(', ')}) to ${dayHeading(b)} (${result.to.join(', ')}).`
          : `No company move between ${dayHeading(a)} and ${dayHeading(b)}; both use ${result.from.join(', ')}.`,
        {
          source: `Day Manager › ${dayHeading(a)} / ${dayHeading(b)}`,
          card: {
            kind: 'record',
            title: `Company move · ${dayHeading(a)} → ${dayHeading(b)}`,
            facts: [
              { id: 'fromDay', label: dayHeading(a), value: result.from.join(', ') },
              { id: 'toDay', label: dayHeading(b), value: result.to.join(', ') },
              { id: 'move', label: 'Company move', value: result.move ? 'Yes' : 'No' },
            ],
            notes: ['Based on master, key and scene locations from Day Manager. Missing locations are reported, never guessed.'],
          },
        },
      );
    }
    const moves: { from: string; to: string; fromLoc: string; toLoc: string }[] = [];
    const unknown: string[] = [];
    for (let i = 0; i < snap.days.length - 1; i++) {
      const pair = companyMoveBetween(snap.days[i], snap.days[i + 1]);
      const label = `${dayHeading(snap.days[i])} → ${dayHeading(snap.days[i + 1])}`;
      if (!pair.ok) unknown.push(label);
      else if (pair.move) moves.push({ from: dayHeading(snap.days[i]), to: dayHeading(snap.days[i + 1]), fromLoc: pair.from.join(', '), toLoc: pair.to.join(', ') });
    }
    const text = moves.length
      ? `${moves.length} company move${moves.length === 1 ? '' : 's'} detected across consecutive shoot days${unknown.length ? `; ${unknown.length} pair${unknown.length === 1 ? '' : 's'} could not be checked (missing locations).` : '.'}`
      : unknown.length
        ? `No company move can be confirmed; ${unknown.length} consecutive day pair${unknown.length === 1 ? ' has' : 's have'} missing location data.`
        : 'No company moves between consecutive shoot days.';
    if (!moves.length) {
      return host.answer(text, {
        source: `Schedule › ${snap.versionName}`,
        card: {
          kind: 'record', title: 'Company moves',
          facts: [
            { id: 'moves', label: 'Company moves', value: '0' },
            { id: 'pairs', label: 'Consecutive pairs', value: String(Math.max(0, snap.days.length - 1)) },
            { id: 'unknown', label: 'Pairs without location data', value: String(unknown.length) },
          ],
          ...(unknown.length ? { warnings: [`Missing location data: ${unknown.slice(0, 4).join('; ')}${unknown.length > 4 ? `; …and ${unknown.length - 4} more` : ''}.`] } : {}),
        },
      });
    }
    return host.answer(text, {
      source: `Schedule › ${snap.versionName}`,
      card: {
        kind: 'collection',
        title: 'Company moves',
        table: {
          columns: [
            { key: 'from', label: 'From day', width: 160 },
            { key: 'fromLoc', label: 'Locations', width: 160 },
            { key: 'to', label: 'To day', width: 160 },
            { key: 'toLoc', label: 'Locations', width: 160 },
          ],
          rows: moves.map((move, index) => ({
            id: String(index),
            cells: { from: move.from, fromLoc: move.fromLoc, to: move.to, toLoc: move.toLoc },
          })),
          total: moves.length, offset: 0, empty: 'No company moves.',
        },
        notes: ['Based on master, key and scene locations from Day Manager; missing location pairs are reported separately.'],
        ...(unknown.length ? { warnings: [`Could not check: ${unknown.slice(0, 4).join('; ')}${unknown.length > 4 ? `; …and ${unknown.length - 4} more` : ''}.`] } : {}),
      },
    });
  }

export function answerCrewCalls(host: VioletExplainHost, rawDate?: string): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check crew calls.');
    const dateResult = host.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return host.answerNoDay(project, dateResult.date);
    const rows = crewCallRows(project, day);
    if (!rows.length) {
      return host.answer(`No crew are assigned to ${dayHeading(day)}.`, {
        source: `Day Manager › ${dayHeading(day)}`,
        card: {
          kind: 'record', title: `Crew calls · ${dayHeading(day)}`,
          facts: [{ id: 'crew', label: 'Crew assigned', value: 'None' }, { id: 'dayCall', label: 'Day call', value: displayTime(day.callTime) }],
          actions: host.dayActions(day.date),
        },
      });
    }
    const called = rows.filter(row => !row.noCall);
    const noCall = rows.filter(row => row.noCall);
    const missing = called.filter(row => !row.resolvedCall);
    const text = `${called.length} crew call${called.length === 1 ? '' : 's'} on ${dayHeading(day)}${noCall.length ? `; ${noCall.length} deliberate no-call slot${noCall.length === 1 ? '' : 's'}` : ''}${missing.length ? `; ${missing.length} unresolved` : ''}.`;
    return host.answer(text, {
      source: `Day Manager › ${dayHeading(day)}`,
      card: {
        kind: 'collection',
        title: `Crew calls · ${dayHeading(day)}`,
        actions: host.dayActions(day.date),
        table: {
          columns: [
            { key: 'role', label: 'Role', width: 140 },
            { key: 'crew', label: 'Crew', width: 150 },
            { key: 'call', label: 'Call', width: 90, align: 'center' },
            { key: 'basis', label: 'Basis', width: 130 },
            { key: 'note', label: 'Note / issue', width: 150 },
          ],
          rows: rows.map(row => ({
            id: row.slotId,
            cells: {
              role: row.role,
              crew: row.name,
              call: row.noCall ? 'No call' : row.resolvedCall ? displayTime(row.resolvedCall) : 'Missing',
              basis: row.sourceLabel,
              note: row.issue || row.note || '—',
            },
          })),
          total: rows.length, offset: 0, empty: 'No crew calls on this day.',
        },
        notes: [
          `Day call ${displayTime(day.callTime)}; chain: day call → department pre-call → slot override.`,
          'No-call slots are deliberate and excluded from call times; captured actual calls are separate.',
        ],
        ...(missing.length ? { warnings: missing.map(row => `${row.name} (${row.role}): ${row.issue || 'unresolved call'}`) } : {}),
      },
    });
  }

export function answerCrewWorkload(host: VioletExplainHost): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check crew workload.');
    const snap = snapshotSchedule(project);
    const rows = crewWorkload(project, snap);
    if (!rows.length) return host.unavailable('No crew are scheduled on shoot days in the active version.');
    const top = rows[0].days.length;
    const tied = rows.filter(row => row.days.length === top);
    const text = tied.length > 1
      ? `${tied.length} crew members are tied for the most shoot days (${top}): ${tied.map(row => row.name).join(', ')}.`
      : `${tied[0].name} works the most shoot days (${top}).`;
    const shown = rows.slice(0, 12);
    const tableRows = shown.map(row => ({
      id: row.personId,
      cells: {
        crew: row.name,
        roles: row.roles.join(', '),
        days: String(row.days.length),
        dates: row.days.map(date => {
          const day = snap.days.find(candidate => candidate.date === date);
          return day ? dayHeading(day) : date;
        }).join('; '),
      },
    }));
    return host.answer(text, {
      source: `Schedule / Crew › ${snap.versionName}`,
      card: {
        kind: 'collection',
        title: 'Crew workload · shoot days',
        table: {
          columns: [
            { key: 'crew', label: 'Crew', width: 140 },
            { key: 'roles', label: 'Roles', width: 150 },
            { key: 'days', label: 'Days', width: 55, align: 'right' },
            { key: 'dates', label: 'Shoot days', width: 260 },
          ],
          rows: tableRows, total: rows.length, offset: 0, empty: 'No crew scheduled.',
        },
        notes: [
          ...(rows.length > shown.length ? [`Showing the first ${shown.length} of ${rows.length} crew members.`] : []),
          'Scheduled assigned work only (no-call slots excluded); captured actual work is reported separately.',
        ],
      },
    });
  }

export function answerEmptyDays(host: VioletExplainHost): VioletReply {
    const { project } = host.currentScope();
    if (!project) return host.unavailable('Open a project to check empty shoot days.');
    const snap = snapshotSchedule(project);
    if (!snap.days.length) return host.unavailable('No shoot days are scheduled in the active version.');
    const empty = emptyShootDays(snap);
    if (!empty.length) {
      return host.answer(`No empty shoot days — all ${snap.days.length} day${snap.days.length === 1 ? ' has' : 's have'} at least one scene.`, {
        source: `Schedule › ${snap.versionName}`,
      });
    }
    return host.answer(`${empty.length} of ${snap.days.length} shoot day${snap.days.length === 1 ? '' : 's'} have no scenes.`, {
      source: `Schedule › ${snap.versionName}`,
      card: {
        kind: 'collection',
        title: 'Empty shoot days',
        table: {
          columns: [
            { key: 'day', label: 'Shoot day', width: 230 },
            { key: 'date', label: 'Date', width: 150 },
            { key: 'call', label: 'Call', width: 90, align: 'center' },
          ],
          rows: empty.map(day => ({
            id: `${day.sectionIndex}:${day.date}`,
            cells: { day: dayHeading(day), date: day.date, call: day.callTime ? displayTime(day.callTime) : 'Missing' },
          })),
          total: empty.length, offset: 0, empty: 'No empty shoot days.',
        },
      },
    });
  }

