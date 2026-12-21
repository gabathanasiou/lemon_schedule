import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { buildVioletQueryContext } from '../violet/query/context';
import { findScopedField, findScopedFieldByDef, fieldNumeric } from '../violet/query/fieldCatalog';
import { isFieldDisclosed } from '../violet/query/disclosure';
import { interpretEllipticalRead } from '../violet/language/ellipticalReads';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

function factsOf(reply: ReturnType<ReturnType<typeof createCorpusHarness>['session']['send']>) {
  return reply.card?.kind === 'record' ? Object.fromEntries(reply.card.facts.map(fact => [fact.id, fact.value])) : {};
}

describe('Violet — schema-backed query foundation and terse reads (RM-517)', () => {
  it('builds one lazy context over the Reports registry with scope-qualified field identity and disclosure', () => {
    const ctx = buildVioletQueryContext(makeCorpusProject());
    // pageCount exists in both scopes and must not collide.
    expect(ctx.fieldByScopedId.has('scenes:pageCount')).toBe(true);
    expect(ctx.fieldByScopedId.has('document:pageCount')).toBe(true);
    expect(ctx.fieldByScopedId.get('scenes:pageCount')?.scope).toBe('scenes');
    expect(ctx.fieldByScopedId.get('document:pageCount')?.scope).toBe('document');
    const scenePageCount = findScopedField(ctx, 'scenes', 'page count');
    expect(scenePageCount?.id).toBe('scenes:pageCount');
    expect(findScopedFieldByDef(ctx, 'scenes', 'pageCount')?.scope).toBe('scenes');
    expect(findScopedFieldByDef(ctx, 'document', 'pageCount')).toBeNull();
    expect(findScopedFieldByDef(ctx, 'cast', 'castRateCents')).toBeNull();

    // Default-deny: contact/pay/private/document fields are not offered.
    expect(ctx.fieldByScopedId.get('cast:castPhone') && isFieldDisclosed(ctx.fieldByScopedId.get('cast:castPhone')!)).toBe(false);
    expect(ctx.fieldByScopedId.get('cast:castEmail') && isFieldDisclosed(ctx.fieldByScopedId.get('cast:castEmail')!)).toBe(false);
    expect(ctx.fieldByScopedId.get('cast:castRate') && isFieldDisclosed(ctx.fieldByScopedId.get('cast:castRate')!)).toBe(false);
    expect(ctx.fieldByScopedId.get('crew:phone') && isFieldDisclosed(ctx.fieldByScopedId.get('crew:phone')!)).toBe(false);
    expect(ctx.fieldByScopedId.get('scenes:notes') && isFieldDisclosed(ctx.fieldByScopedId.get('scenes:notes')!)).toBe(false);
    expect(ctx.fieldByScopedId.get('document:pageCount') && isFieldDisclosed(ctx.fieldByScopedId.get('document:pageCount')!)).toBe(false);
    expect(findScopedField(ctx, 'cast', 'phone')).toBeNull();
    expect(findScopedField(ctx, 'cast', 'performer')?.id).toBe('cast:castPerformer');

    // Typed numeric extraction (never parsed formatted strings).
    const scene = ctx.reportCtx.sceneInfos[0];
    scene.scene.pageCountDecimal = 2.4;
    expect(fieldNumeric(ctx.reportCtx, ctx.fieldByScopedId.get('scenes:pageCount')!, scene)).toBeCloseTo(2.4);
  });

  it('answers compact day summaries and day-scoped attributes with canonical DayView data', () => {
    const project = makeCorpusProject();
    const before = JSON.stringify(project);
    const h = createCorpusHarness(project);
    const summary = h.session.send('day 1');
    expect(summary.kind).toBe('answer');
    const facts = factsOf(summary);
    expect(facts.call).toBe('8:00 AM');
    expect(facts.wrap).toContain('AM');
    expect(facts.scenes).toBe('2');
    expect(facts.cast).toBe('2');
    expect(facts.crew).toBe('3');
    expect(facts.location).toContain('STAGE');
    expect(summary.card?.kind === 'record' && summary.card.actions?.map(action => action.label)).toEqual(expect.arrayContaining(['Brief me', 'Cast & crew', 'Open day']));

    for (const [phrase, expected] of [
      ['day 2 call', '7:30 AM'],
      ['call day 2', '7:30 AM'],
      ['day 2 wrap', '8:30 AM'],
    ] as const) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.text, phrase).toContain(expected);
    }
    const scenes = h.session.send('day 2 scenes');
    expect(scenes.kind).toBe('answer');
    expect(scenes.text).toContain('1 scene');
    expect(scenes.card?.kind === 'collection' && scenes.card.table.rows[0].cells.scene).toContain('Scene 3');
    const reversed = h.session.send('scenes day 2');
    expect(reversed.kind).toBe('answer');
    const crew = h.session.send('day 2 crew');
    expect(crew.kind).toBe('answer');
    expect(crew.card?.kind === 'collection' && crew.card.table.total).toBe(3);
    const cast = h.session.send('day 2 cast');
    expect(cast.kind).toBe('answer');
    expect(cast.text).toContain('1 cast member');
    const who = h.session.send('who day 2');
    expect(who.kind).toBe('answer');
    expect(who.text).toContain('1 cast');
    expect(who.text).toContain('3 crew');
    const loc = h.session.send('day 2 location');
    expect(loc.kind).toBe('answer');
    expect(loc.text).toContain('STAGE C');
    const hours = h.session.send('day 2 hours');
    expect(hours.kind).toBe('answer');
    expect(hours.text).toContain('1h');
    const conflicts = h.session.send('day 2 conflicts');
    expect(conflicts.kind).toBe('answer');
    expect(conflicts.text).toContain('No rule warnings');
    const budget = h.session.send('day 1 budget');
    expect(budget.kind).toBe('answer');
    expect(budget.text).toContain('not allocated per day');
    expect(budget.text).toContain('£1,000.00');
    expect(budget.text).not.toMatch(/Day 1 budget is £/);
    expect(h.dispatchCount).toBe(0);
    expect(JSON.stringify(h.project)).toBe(before);
  });

  it('resolves turnaround endpoints and discloses intervening shoot days', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const after = h.session.send('turnaround day 2');
    expect(after.kind).toBe('answer');
    expect(after.card?.kind === 'record' && after.card.facts.some(fact => fact.id === 'turnaround')).toBe(true);
    const endpoints = h.session.send('turnaround 1 to 3');
    expect(endpoints.kind).toBe('answer');
    expect(endpoints.text).toContain('turnaround');
    expect(endpoints.text).toMatch(/Intervening shoot day/i);
    expect(endpoints.details?.join(' ')).toContain('not uninterrupted rest');
    const missing = h.session.send('turnaround day 2 to 99');
    expect(missing.kind).toBe('invalid');
  });

  it('answers scene and cast records including Boneyard/unplaced work', () => {
    const project = makeCorpusProject();
    project.scenes = project.scenes.map(scene => scene.id === 's4' ? { ...scene, cast: '1' } as never : scene);
    const h = createCorpusHarness(project);
    const scene = h.session.send('scene 1');
    expect(scene.kind).toBe('answer');
    expect(factsOf(scene).location).toBe('STAGE A');
    expect(factsOf(scene).set).toBe('ROOFTOP');
    expect(h.session.send('scene 1 location').text).toContain('STAGE A');
    expect(h.session.send('scene 1 pages').text).toContain('0');
    expect(h.session.send('scene 1 cast').kind).toBe('answer');
    const unplaced = h.session.send('scene 4');
    expect(unplaced.kind).toBe('answer');
    expect(unplaced.text).toContain('Boneyard');

    const cast = h.session.send('cast 1');
    expect(cast.kind).toBe('answer');
    expect(factsOf(cast).performer).toBe('Ada One');
    const castScenes = h.session.send('cast 1 scenes');
    expect(castScenes.kind).toBe('answer');
    expect(castScenes.text).toContain('3 scenes');
    expect(castScenes.text).toContain('1 unplaced in the Boneyard');
    const castDays = h.session.send('cast 1 days');
    expect(castDays.kind).toBe('answer');
    expect(castDays.text).toContain('1 shoot day');
    const call = h.session.send('cast 1 call day 1');
    expect(call.kind).toBe('answer');
    expect(call.text).toContain('1. MARA');
    const rate = h.session.send('cast 1 rate');
    expect(rate.kind).toBe('answer');
    expect(rate.text).toContain('GBP 600 per day');
    const redacted = h.session.send('cast 5 rate');
    expect(JSON.stringify(redacted)).not.toContain('£870');
    expect(redacted.text.toLowerCase()).toContain('redacted');
    expect(h.dispatchCount).toBe(0);
  });

  it('resolves element records, bare roles/departments, dates and budget summary', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const prop = h.session.send('prop 7');
    expect(prop.kind).toBe('answer');
    expect(prop.text).toContain('GUN');
    expect(factsOf(prop).scenes).toBe('1 (0 unplaced)');
    expect(h.session.send('prop 7 scenes').kind).toBe('answer');
    const director = h.session.send('director');
    expect(director.kind).toBe('answer');
    expect(director.text).toContain('DIRECTOR ONE');
    const dept = h.session.send('camera dept');
    expect(dept.kind).toBe('answer');
    expect(dept.text).toContain('CAM TWO');
    const tomorrow = h.session.send('tomorrow');
    expect(tomorrow.kind).toBe('answer');
    expect(tomorrow.text).toContain('Day 1');
    const budget = h.session.send('budget');
    expect(budget.kind).toBe('answer');
    expect(budget.text).toContain('£1,000.00');
    expect(h.dispatchCount).toBe(0);
  });

  it('clarifies terse shorthand and never infers edits', () => {
    const project = makeCorpusProject();
    const before = JSON.stringify(project);
    const h = createCorpusHarness(project);
    for (const [phrase, pattern] of [
      ['2', /Day 2, Scene 2, or Board ID 2/],
      ['day 2 5', /scene 5|Board ID 5/],
      ['day 2 7am', /call, a break, or a wrap time/],
      ['cast 5 £500', /never updates booking terms/],
      ['scene 12 day 5', /won’t move a scene/],
      ['move day 2', /can’t move a day directly/],
    ] as const) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('clarify');
      expect(reply.text, phrase).toMatch(pattern);
      expect(h.dispatchCount, phrase).toBe(0);
      expect(JSON.stringify(h.project), phrase).toBe(before);
    }
    expect(interpretEllipticalRead('2')).toMatchObject({ kind: 'clarify' });
    expect(interpretEllipticalRead('cast 5 £500')).toMatchObject({ kind: 'clarify' });
  });

  it('keeps the elliptical parser strictly read-query typed', () => {
    for (const phrase of ['day 1', 'scene 12', 'cast 5', 'prop 7', 'turnaround day 2', 'budget', 'director', 'compare day 2 and 5']) {
      const parsed = interpretEllipticalRead(phrase);
      expect(parsed, phrase).toBeTruthy();
      expect(['edit', 'preview', 'draft', 'confirm'], phrase).not.toContain(parsed!.kind as string);
    }
  });
});

describe('Violet — broad everyday reads, aggregates, ordinals, filters and comparisons (RM-518/519)', () => {
  it('answers counts, filters, group-by and ordinals read-only (Boneyard-aware)', () => {
    const project = makeCorpusProject();
    project.scenes = project.scenes.map(scene => scene.id === 's1' ? { ...scene, pageCountDecimal: 2.5 } as never
      : scene.id === 's2' ? { ...scene, pageCountDecimal: 1.5 } as never : scene);
    const h = createCorpusHarness(project);
    const totalScenes = h.session.send('how many scenes are there?');
    expect(totalScenes.kind).toBe('answer');
    expect(totalScenes.text).toContain('5 scenes');
    expect(totalScenes.details?.join(' ') || totalScenes.card?.kind === 'value' ? totalScenes.card?.kind === 'value' ? totalScenes.card.steps?.join(' ') : '' : '').toContain('1 unplaced / in the Boneyard');

    const day1 = h.session.send('how many scenes in Day 1?');
    expect(day1.kind).toBe('answer');
    expect(day1.text).toContain('2 scenes');

    const missingBoth = h.session.send('how many scenes have no location and no set?');
    expect(missingBoth.kind).toBe('answer');
    expect(missingBoth.text).toContain('1 scene');

    const withCast = h.session.send('how many scenes with cast 1 have no location?');
    expect(withCast.kind).toBe('answer');
    expect(withCast.text).toContain('0 scenes');

    const perDay = h.session.send('how many scenes does MARA have per day?');
    expect(perDay.kind).toBe('answer');
    expect(perDay.card?.kind).toBe('collection');
    expect(perDay.text).toContain('2 scenes across 1 shoot day');

    const castTotal = h.session.send('how many cast are there?');
    expect(castTotal.text).toContain('6 cast members');
    const propsTotal = h.session.send('how many props are there?');
    expect(propsTotal.text).toContain('2 props');

    const first = h.session.send('What is the 1st scene?');
    expect(first.kind).toBe('answer');
    expect(first.text).toContain('first scheduled scene in stripboard order');
    expect(first.text).toContain('Scene 1');
    const last = h.session.send('What is the last scene?');
    expect(last.kind).toBe('answer');
    expect(last.text).toContain('last scheduled scene');
    expect(last.text).toContain('Scene 5');

    const pagesDay = h.session.send('total pages on Day 1');
    expect(pagesDay.kind).toBe('answer');
    expect(pagesDay.text).toContain('4');
    const mostPages = h.session.send('Which scene has the most pages?');
    expect(mostPages.kind).toBe('answer');
    expect(mostPages.text).toContain('Scene 1');
    expect(h.dispatchCount).toBe(0);
  });

  it('answers natural everyday reads: day elements, wrap timing, roles, comparisons', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const props = h.session.send('which props are on Day 2?');
    expect(props.kind).toBe('answer');
    // Day 2 has scene 3 without props; answer is a valid zero with a table.
    expect(props.card?.kind).toBe('collection');
    const day1Props = h.session.send('which props are on Day 1?');
    expect(day1Props.kind).toBe('answer');
    expect(day1Props.text).toContain('GUN');
    const wrap = h.session.send('when does Day 2 wrap?');
    expect(wrap.kind).toBe('answer');
    expect(wrap.text).toContain('8:30 AM');
    const operator = h.session.send('who is the camera operator?');
    expect(operator.kind).toBe('answer');
    expect(operator.text).toContain('CAM TWO');
    const director = h.session.send("who's the director?");
    expect(director.kind).toBe('answer');
    expect(director.text).toContain('DIRECTOR ONE');

    const dayCompare = h.session.send('compare day 1 and 2');
    expect(dayCompare.kind).toBe('answer');
    expect(dayCompare.text).toContain('Compared Day 1');
    const entityCompare = h.session.send('compare cast 1 and 2');
    expect(entityCompare.kind).toBe('answer');
    expect(entityCompare.text).toContain('1. MARA');
    expect(entityCompare.text).toContain('2. GEORGE');

    const sceneRecord = h.session.send("what is scene 1's location?");
    expect(sceneRecord.kind).toBe('answer');
    expect(sceneRecord.text).toContain('STAGE A');
    const sceneSet = h.session.send('what is the set of scene 1?');
    expect(sceneSet.kind).toBe('answer');
    expect(sceneSet.text).toContain('ROOFTOP');
    expect(h.dispatchCount).toBe(0);
  });

  it('covers scheduled/unplaced counts, everyday possessive/of reads and turnaround disclosure variants', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const scheduled = h.session.send('how many scenes are scheduled?');
    expect(scheduled.kind).toBe('answer');
    expect(scheduled.text).toContain('4 scenes');
    const unplaced = h.session.send('how many scenes are in the Boneyard?');
    expect(unplaced.kind).toBe('answer');
    expect(unplaced.text).toContain('1 scene');
    expect(h.session.send("what is scene 1's page count?").kind).toBe('answer');
    expect(h.session.send('what is the location of Day 2?').text).toContain('STAGE C');
    expect(h.session.send("what is day 2's wrap?").text).toContain('8:30 AM');
    expect(h.session.send('which day is scene 1 on?').text).toContain('Day 1');
    const budgetDay = h.session.send("what is the budget for Day 2?");
    expect(budgetDay.kind).toBe('answer');
    expect(budgetDay.text).toContain('not allocated per day');
    const between = h.session.send('turnaround between Day 1 and Day 3');
    expect(between.kind).toBe('answer');
    expect(between.text).toMatch(/Intervening shoot day/i);
    expect(between.text).toContain('Day 2');
    expect(h.dispatchCount).toBe(0);
  });

  it('double-checks ambiguity, missing evidence and zero/unknown handling', () => {
    const project = makeCorpusProject();
    project.scenes.push({ ...project.scenes[0], id: 's-dup', sceneNumber: '1' } as never);
    const h = createCorpusHarness(project);
    const dup = h.session.send('scene 1');
    expect(dup.kind).toBe('unavailable');
    expect(dup.text).toContain('More than one scene');
    const ordinalOut = h.session.send('what is the 99th scene?');
    expect(ordinalOut.kind).toBe('invalid');
    const aggHidden = h.session.send('total phone across crew');
    expect(aggHidden.kind).toBe('unavailable');
    const noMatch = h.session.send('how many scenes with props 999?');
    expect(noMatch.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });
});
