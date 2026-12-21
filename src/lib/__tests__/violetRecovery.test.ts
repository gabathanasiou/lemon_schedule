import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { resolveDate, resolveTime } from '../violet/dates';
import { calculateExpression, calculateProjectFormula } from '../violet/calculate';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — RM-520 conversation recovery, aliases and formula/global routing', () => {
  it('supports natural date and time aliases and bare AM/PM clarification', () => {
    const now = new Date(2026, 11, 20, 12, 0, 0);
    expect(resolveDate('the day after tomorrow', now)).toEqual({ kind: 'resolved', date: '2026-12-22' });
    expect(resolveDate('day before yesterday', now)).toEqual({ kind: 'resolved', date: '2026-12-18' });
    expect(resolveDate('next Monday', now)).toEqual({ kind: 'resolved', date: '2026-12-21' });
    expect(resolveDate('last Friday', now)).toEqual({ kind: 'resolved', date: '2026-12-18' });
    expect(resolveTime('noon')).toEqual({ kind: 'resolved', time: '12:00' });
    expect(resolveTime('midnight')).toEqual({ kind: 'resolved', time: '00:00' });
    expect(resolveTime('7 in the evening')).toEqual({ kind: 'resolved', time: '19:00' });
    expect(resolveTime('half past 7')).toMatchObject({ kind: 'ambiguous' });
    expect(resolveTime('quarter to 8 PM')).toEqual({ kind: 'resolved', time: '19:45' });
    expect(resolveTime('12 in the evening')).toEqual({ kind: 'resolved', time: '00:00' });
    expect(resolveTime('12 at night')).toEqual({ kind: 'resolved', time: '00:00' });
    expect(resolveTime('12 in the morning')).toEqual({ kind: 'resolved', time: '00:00' });
    expect(resolveTime('12 in the afternoon')).toEqual({ kind: 'resolved', time: '12:00' });
    expect(resolveTime('half past 12 PM')).toEqual({ kind: 'resolved', time: '12:30' });
    expect(resolveTime('quarter to 12 PM')).toEqual({ kind: 'resolved', time: '11:45' });
    expect(resolveTime('half past 12 AM')).toEqual({ kind: 'resolved', time: '00:30' });
    expect(resolveTime('quarter to 12 AM')).toEqual({ kind: 'resolved', time: '23:45' });
    expect(resolveTime('12:00')).toEqual({ kind: 'resolved', time: '12:00' });
    expect(resolveTime('12')).toMatchObject({ kind: 'ambiguous' });
    expect(resolveDate('next Sunday', now)).toEqual({ kind: 'resolved', date: '2026-12-27' });

    const h = createCorpusHarness(makeCorpusProject());
    const tomorrow = h.session.send('what is the day after tomorrow?');
    expect(tomorrow.kind).toBe('answer');
    expect(tomorrow.text).toContain('Day 2');
    const explicit = h.session.send('Set Day 2 call to 7:30');
    expect(explicit.kind).toBe('clarify');
    expect(explicit.choices?.map(choice => choice.label)).toEqual(['7:30 AM', '7:30 PM']);
    expect(h.session.send('7:30 AM').kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });

  it('continues read intents, substitutes exclusions, and keeps briefing cast/crew follow-ups', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('day 1 call').text).toContain('8:00 AM');
    expect(h.session.send('and Day 2?').text).toContain('7:30 AM');
    expect(h.session.send('Day 2').kind).toBe('answer');
    expect(h.session.send('and the cast?').text).toContain('1 cast member');
    expect(h.session.send('and the crew?').text).toContain('3 crew members');
    expect(h.session.send('director on day 1').text).toContain('DIRECTOR ONE');
    expect(h.session.send('and the gaffer?').text).toContain('GAFF THREE');
    expect(h.session.send('Day 2 call').text).toContain('7:30 AM');
    expect(h.session.send('and the cast?').text).toContain('1 cast member');

    expect(h.session.send('which props are on Day 1?').text).toContain('GUN');
    expect(h.session.send('and Day 2?').text).toContain('No props');
    expect(h.session.send('Brief me on Day 1').kind).toBe('answer');
    expect(h.session.send('briefing cast').text).toContain('2 cast members');
    expect(h.session.send('just crew').text).toContain('3 crew members');

    const scenes = h.session.send('Which scenes with cast 1?');
    expect(scenes.kind).toBe('answer');
    const excluded = h.session.send('without cast 2');
    expect(excluded.kind).toBe('answer');
    expect(excluded.text).toContain('without 2. GEORGE');
    const readCount = h.session.send('how many scenes with cast 1 are there?');
    expect(readCount.kind).toBe('answer');
    expect(readCount.text).toContain('2 scenes');
    const excludedCount = h.session.send('without cast 2');
    expect(excludedCount.kind).toBe('answer');
    expect(excludedCount.text).toContain('1 scene');
    expect(h.dispatchCount).toBe(0);
  });

  it('routes project globals ahead of local words/Help, supports explicit arithmetic and approved financial aliases', () => {
    const project = makeCorpusProject();
    const h = createCorpusHarness(project);
    const global = h.session.send('What is CONTINGENCY?');
    expect(global.kind).toBe('answer');
    expect(global.text).toContain('10');
    expect(h.session.send('evaluate CONTINGENCY + 5').text).toContain('15');
    expect(h.session.send('what is 1 times 2?').text).toContain('2');
    expect(h.session.send('evaluate = 3 + 4').text).toContain('7');
    expect(h.session.send('What is DOOD?').text).toContain('Day Out of Days');
    expect(h.session.send('what is gross total?').text).toContain('gross budget estimate');
    expect(h.session.send('What is LINK_QTY?').text).toContain('LINK_QTY');
    expect(h.session.send('what is over').kind).not.toBe('preview');
    expect(h.session.send('what is the bottom line?').text).toContain('net budget estimate');
    expect(calculateExpression('= 2 + 3 × 4').ok).toBe(true);
    expect(calculateProjectFormula('CONTINGENCY * 2', project).ok).toBe(true);
    expect(h.dispatchCount).toBe(0);
  });

  it('scopes formula issues and separates existing stale lines from potential new schedule lines', () => {
    const project = makeCorpusProject();
    project.budget!.versions[0].lines[0].qtyFormula = 'UNKNOWN_GLOBAL + 1';
    project.budget!.versions[0].lines.push({
      id: 'line-shoot-days', accountId: 'acc1', description: 'Shoot days line', qty: 99, unit: 'unit-day', rateCents: 100, multiplier: 1, sort: 1,
      source: { kind: 'shootDays' },
    } as any);
    const h = createCorpusHarness(project);
    const globals = h.session.send('which budget globals have errors?');
    expect(globals.kind).toBe('answer');
    expect(globals.text).toContain('budget global');
    expect(globals.card?.kind === 'collection' && globals.card.table.rows.every(row => row.cells.kind === 'Global error')).toBe(true);
    const lines = h.session.send('which budget lines have errors?');
    expect(lines.kind).toBe('answer');
    expect(lines.text).toContain('budget line issue');
    expect(lines.card?.kind === 'collection' && lines.card.table.rows.length).toBeGreaterThan(0);
    expect(lines.card?.kind === 'collection' && lines.card.table.rows.every(row => row.cells.kind !== 'Global error')).toBe(true);
    const stale = h.session.send('Which budget lines have stale quantities?');
    expect(stale.kind).toBe('answer');
    expect(stale.text).toMatch(/existing linked line/i);
    expect(stale.text).toMatch(/potential new schedule line/i);
    if (stale.card?.kind === 'collection') {
      const kinds = new Set(stale.card.table.rows.map(row => row.cells.kind));
      expect(kinds.has('Existing')).toBe(true);
      expect(kinds.has('Potential')).toBe(true);
      expect(stale.card.table.columns.some(column => column.key === 'kind' && column.label === 'Accounting')).toBe(true);
    }
    expect(h.dispatchCount).toBe(0);
  });

  it('recovers near-miss what-ifs, missing destinations, scene-list moves and ambiguous breaks without writes', () => {
    const project = makeCorpusProject();
    const before = JSON.stringify(project);
    const h = createCorpusHarness(project);
    const moveDay = h.session.send('what if we move Day 2 to Day 3?');
    expect(moveDay.kind).toBe('unavailable');
    expect(moveDay.text).toContain('do not simulate moving whole days');
    const deleteScene = h.session.send('what if we delete scene 2?');
    expect(deleteScene.kind).toBe('unavailable');
    expect(deleteScene.text).toContain('only simulate moving scenes');
    const generic = h.session.send('what if it rains?');
    expect(generic.kind).toBe('unavailable');
    expect(generic.text).toContain('Nothing was changed');
    const missingDest = h.session.send('move scene 12 to');
    expect(missingDest.kind).toBe('invalid');
    expect(missingDest.text).toContain('Move scene 12 to Day 2');
    const pluralMove = h.session.send('move scenes 2 and 3 to Day 2');
    expect(pluralMove.kind).toBe('unavailable');
    expect(pluralMove.text).toContain('selected scenes');
    const breakMissing = h.session.send('Add a break to Day 2');
    expect(breakMissing.kind).toBe('invalid');
    expect(breakMissing.text).toContain('Which break duration?');
    expect(breakMissing.text).toContain('30 minute break');
    expect(h.dispatchCount).toBe(0);
    expect(JSON.stringify(h.project)).toBe(before);
  });

  it('supports day-field completion round trips, plus/minus words, global names and strict continuations', () => {
    const project = makeCorpusProject();
    project.budget!.globals.push({ id: 'g-total', symbol: 'TOTAL', value: 123 } as never);
    const h = createCorpusHarness(project);
    const dayDate = h.session.send('@day:2.dayDate');
    expect(dayDate.kind).toBe('answer');
    expect(dayDate.text).toContain('December 22, 2026');
    const dayPages = h.session.send('@day:2.dayTotalPages');
    expect(dayPages.kind).toBe('answer');
    expect(dayPages.text).toMatch(/page/i);
    const total = h.session.send('What is TOTAL?');
    expect(total.kind).toBe('answer');
    expect(total.text).toContain('123');
    expect(h.session.send('what is gross total?').text).toContain('gross budget estimate');
    expect(h.session.send('what is 5 plus 3?').text).toContain('8');
    expect(h.session.send('what is 10 minus 4?').text).toContain('6');
    expect(calculateExpression('= 2 plus 3 minus 1').ok).toBe(true);

    // A calculation clears the previous read subject.
    expect(h.session.send('Day 1').kind).toBe('answer');
    expect(h.session.send('what is 2 plus 2?').text).toContain('4');
    expect(h.session.send('and the cast?').text).not.toContain('1 cast member');
    expect(h.session.send('just cast').kind).toBe('unavailable');
    expect(h.session.send('Day 1').kind).toBe('answer');
    expect(h.session.send('2 + 2').text).toContain('4');
    expect(h.session.send('which props').kind).toBe('unavailable');
    // Broad continuations never treat a write or weather phrase as a subject.
    const h2 = createCorpusHarness(makeCorpusProject());
    expect(h2.session.send('Day 1').kind).toBe('answer');
    const weather = h2.session.send('and the weather?');
    expect(weather.kind).not.toBe('preview');
    expect(weather.text).not.toContain('8:00 AM');
    const unsure = h2.session.send('not sure');
    expect(unsure.text.toLowerCase()).not.toContain('exclude');
    const bareMove = h2.session.send('move scenes to Day 2');
    expect(bareMove.kind).toBe('unavailable');
    expect(bareMove.text).toContain('selected scenes');
    expect(h2.dispatchCount + h.dispatchCount).toBe(0);
  });
});
