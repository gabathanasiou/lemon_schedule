import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { buildVioletQueryContext } from '../violet/query/context';
import { executeReadQuery } from '../violet/query/execute';
import { displayScopedField, fieldNumeric, findScopedFieldByDef } from '../violet/query/fieldCatalog';
import { isFieldDisclosed } from '../violet/query/disclosure';
import { getReportFieldDefs } from '../reportFields';
import { snapshotSchedule } from '../violet/project';
import { interpretEllipticalRead } from '../violet/language/ellipticalReads';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

function factsOf(reply: any): Record<string, string> {
  return reply.card?.kind === 'record'
    ? Object.fromEntries(reply.card.facts.map((fact: any) => [fact.id, fact.value]))
    : {};
}

describe('Violet — Batch 2 critic repairs: filters, scopes and aggregates (RM-517–519)', () => {
  it('refuses unresolved include/exclude element filters instead of returning false zeros or unfiltered counts', () => {
    const project = makeCorpusProject();
    const before = JSON.stringify(project);
    const h = createCorpusHarness(project);
    for (const phrase of [
      'how many scenes with cast 999 have no location?',
      'how many scenes without cast 999?',
      'how many scenes have props 999?',
    ]) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('unavailable');
      expect(reply.text, phrase).toMatch(/No Cast|No Props|matches more than one/);
    }
    const ctx = buildVioletQueryContext(project);
    const directInclude = executeReadQuery(ctx, { kind: 'count', subject: 'scenes', filter: { element: 'cast 999' } });
    expect(directInclude.reply.kind).toBe('unavailable');
    const directExclude = executeReadQuery(ctx, { kind: 'count', subject: 'scenes', filter: { excludeElement: 'cast 999' } });
    expect(directExclude.reply.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
    expect(JSON.stringify(h.project)).toBe(before);
  });

  it('rejects dropped aggregate scopes and resolves real scene/day scopes', () => {
    const project = makeCorpusProject();
    project.scenes = project.scenes.map(scene => scene.id === 's1' ? { ...scene, pageCountDecimal: 2.5 } as any
      : scene.id === 's2' ? { ...scene, pageCountDecimal: 1.5 } as any : scene);
    const h = createCorpusHarness(project);
    const ambiguous = h.session.send('total pages across cast');
    expect(ambiguous.kind).toBe('clarify');
    expect(ambiguous.text).toContain('can’t compute');
    const crew = h.session.send('total pages across crew');
    expect(crew.kind).toBe('unavailable');
    expect(crew.text).toContain('pages');
    const filtered = h.session.send('total pages across scenes with cast 1');
    expect(filtered.kind).toBe('answer');
    expect(filtered.text).toContain('4');
    const castScoped = h.session.send('total pages for cast 1');
    expect(castScoped.kind).toBe('answer');
    expect(castScoped.text).toContain('4');
    const days = h.session.send('total pages across days');
    expect(days.kind).toBe('answer');
    expect(days.text).toContain('Total Pages sum across 3 days');
    const hours = h.session.send('total hours across days');
    expect(hours.kind).toBe('answer');
    expect(hours.text).toContain('Shoot Time sum across 3 days');
    expect(h.dispatchCount).toBe(0);
  });

  it('counts links/locations/elements honestly and never falls back to props', () => {
    const project = makeCorpusProject();
    const h = createCorpusHarness(project);
    const links = h.session.send('how many links are there?');
    expect(links.kind).toBe('answer');
    expect(links.text).toContain('0 links');
    const locations = h.session.send('how many locations are there?');
    expect(locations.kind).toBe('answer');
    expect(locations.text).toContain('2 locations');
    const elements = h.session.send('how many elements are there?');
    expect(elements.kind).toBe('answer');
    expect(elements.text).not.toContain('element elements');
    expect(elements.text).toContain('elements in the project');
    const ctx = buildVioletQueryContext(project);
    expect(executeReadQuery(ctx, { kind: 'count', subject: 'widgets' }).reply.kind).toBe('unavailable');
    expect(executeReadQuery(ctx, { kind: 'count', subject: 'links' }).reply.text).toContain('0 links');
    expect(executeReadQuery(ctx, { kind: 'count', subject: 'locations' }).reply.text).toContain('2 locations');
    expect(h.dispatchCount).toBe(0);
  });

  it('resolves day/cast/element/budget numeric fields, missing values and scope-qualified identities', () => {
    const project = makeCorpusProject();
    project.scenes = project.scenes.map(scene => scene.id === 's1' ? { ...scene, pageCountDecimal: 2.5 } as any
      : scene.id === 's2' ? { ...scene, pageCountDecimal: 1.5 } as any : scene);
    const ctx = buildVioletQueryContext(project);
    const pageDef = ctx.fieldByScopedId.get('scenes:pageCount')!;
    const s1 = ctx.reportCtx.sceneInfos.find(info => info.scene.id === 's1')!;
    expect(fieldNumeric(ctx.reportCtx, pageDef, s1)).toBe(2.5);
    const missingScene = { ...s1, scene: { ...s1.scene, pageCountDecimal: undefined } };
    expect(fieldNumeric(ctx.reportCtx, pageDef, missingScene)).toBeNull();
    const emptyScene = { ...s1, scene: { ...s1.scene, pageCountDecimal: '' as any } };
    expect(fieldNumeric(ctx.reportCtx, pageDef, emptyScene)).toBeNull();

    const h = createCorpusHarness(project);
    const dayMost = h.session.send('which day has the most pages?');
    expect(dayMost.kind).toBe('answer');
    expect(dayMost.text).toContain('Day 1');
    const castMost = h.session.send('which cast member has the most pages?');
    expect(castMost.kind).toBe('answer');
    expect(castMost.text).toContain('1. MARA');
    const propMost = h.session.send('which prop has the most pages?');
    expect(propMost.kind).toBe('answer');
    const duration = h.session.send('total duration across scenes');
    expect(duration.kind).toBe('answer');
    expect(duration.text).toContain('Shoot Time sum across 5 scenes');

    const sceneSum = executeReadQuery(ctx, { kind: 'aggregate', subject: 'days', op: 'sum', field: 'shootTime' });
    expect(sceneSum.reply.kind).toBe('answer');
    const lineSum = executeReadQuery(ctx, { kind: 'aggregate', subject: 'budgetLines', op: 'sum', field: 'budgetLineTotal' });
    expect(lineSum.reply.kind).toBe('answer');
    expect(lineSum.reply.text).toContain('£1,000.00');
    const net = executeReadQuery(ctx, { kind: 'aggregate', subject: 'budget', op: 'sum', field: 'budgetNet' });
    expect(net.reply.kind).toBe('answer');
    expect(net.reply.text).toContain('£1,000.00');
    const lineNet = executeReadQuery(ctx, { kind: 'aggregate', subject: 'budgetLines', op: 'sum', field: 'budgetNet' });
    expect(lineNet.reply.kind).toBe('unavailable');

    const partial = makeCorpusProject();
    partial.scenes = partial.scenes.map(scene => scene.id === 's1' ? { ...scene, pageCountDecimal: 4 } as any
      : { ...scene, pageCountDecimal: undefined } as any);
    const partialHarness = createCorpusHarness(partial);
    const avg = partialHarness.session.send('average pages across scenes');
    expect(avg.kind).toBe('answer');
    expect(avg.text).toContain('4');
    expect(avg.text).toContain('1 scene');
    expect(avg.card?.kind === 'value' && avg.card.steps?.join(' ')).toContain('4 had no numeric value');
    expect(h.dispatchCount).toBe(0);
  });

  it('includes Boneyard/unplaced work in project-wide cast/element aggregates and rankings with disclosure', () => {
    const project = makeCorpusProject();
    project.scenes = project.scenes.map(scene => scene.id === 's4' ? { ...scene, cast: '1', pageCountDecimal: 3 } as any
      : scene.id === 's1' ? { ...scene, pageCountDecimal: 2 } as any : scene);
    const h = createCorpusHarness(project);
    const castScenes = h.session.send('cast 1 scenes');
    expect(castScenes.text).toContain('3 scenes');
    expect(castScenes.text).toContain('1 unplaced in the Boneyard');
    const ctx = buildVioletQueryContext(project);
    const castAgg = executeReadQuery(ctx, { kind: 'aggregate', subject: 'cast', op: 'sum', field: 'scenes' });
    expect(castAgg.reply.kind).toBe('answer');
    expect(castAgg.reply.text).toContain('across 6 cast members');
    expect(castAgg.reply.text).toContain(': 5.');
    expect(castAgg.reply.card?.kind === 'value' && castAgg.reply.card.notes?.join(' ')).toContain('Boneyard');
    const castMost = executeReadQuery(ctx, { kind: 'most', subject: 'cast', field: 'scenes', order: 'most' });
    expect(castMost.reply.kind).toBe('answer');
    expect(castMost.reply.text).toContain('1. MARA');
    expect(castMost.reply.text).not.toContain('tie');
    const sceneMost = executeReadQuery(ctx, { kind: 'most', subject: 'scenes', field: 'pages', order: 'most' });
    expect(sceneMost.reply.kind).toBe('answer');
    expect(sceneMost.reply.text).toContain('Scene 4');
    expect(sceneMost.reply.card?.kind === 'value' && sceneMost.reply.card.notes?.join(' ')).toContain('Boneyard');
    const countDay = h.session.send('total pages on Day 2');
    expect(countDay.card?.kind === 'value' && countDay.card.notes?.join(' ')).not.toContain('Project-wide scene totals include');
  });
});

describe('Violet — Batch 2 critic repairs: disclosure, session choices, grammar and timings', () => {
  it('denies note-list and private/pay fields everywhere in the catalog and lookup helpers', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    expect(isFieldDisclosed(ctx.fieldByScopedId.get('days:dayNoteList')!)).toBe(false);
    expect(isFieldDisclosed(ctx.fieldByScopedId.get('days:dayNotes')!)).toBe(false);
    expect(findScopedFieldByDef(ctx, 'days', 'dayNoteList')).toBeNull();
    expect(findScopedFieldByDef(ctx, 'cast', 'castRateCents')).toBeNull();
    expect(findScopedFieldByDef(ctx, 'document', 'pageCount')).toBeNull();
    for (const def of getReportFieldDefs(project)) {
      if (!isFieldDisclosed(def)) continue;
      if (def.scope === 'budget') {
        expect(def.key, def.key).not.toMatch(/notes?$|phone|email|address|announcement/i);
      } else {
        expect(def.key, `${def.scope}:${def.key}`).not.toMatch(/notes?|noteList|announcement|phone|email|address|agent|castRate|^castPer$|crewRate|salary|wage|counter|pagenumber/i);
      }
    }
    const deniedDef = ctx.fieldByScopedId.get('cast:castRateCents')!;
    const fakeScoped = {
      id: 'cast:castRateCents', scope: 'cast', key: 'castRateCents', label: deniedDef.label, group: deniedDef.group,
      def: deniedDef, getDisplay: () => '£870 secret',
    };
    expect(displayScopedField(fakeScoped as any, ctx, {})).toBe('');
  });

  it('uses canonical day crew slots for date-scoped roles and departments (noCall/excluded)', () => {
    const project = makeCorpusProject();
    const snap = snapshotSchedule(project);
    const day2 = snap.days[1];
    const rowId = day2.daybreakRow?.id;
    expect(rowId).toBeTruthy();
    project.versions[0].rows = project.versions[0].rows.map(row => row.id === rowId
      ? {
          ...row,
          daybreakMeta: {
            ...((row as any).daybreakMeta || {}),
            crewSlots: [
              { id: 'slot1', role: 'director', personId: 'c1', noCall: true },
              { id: 'slot2', role: 'cameraOperator', personId: 'c2', noCall: true },
              { id: 'slot3', role: 'gaffer', personId: 'c3' },
            ],
          },
        } as any
      : row);
    const h = createCorpusHarness(project);
    for (const phrase of ['director on day 2', 'who is the director on day 2?', '@role:director on day 2']) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.text, phrase).not.toContain('DIRECTOR ONE');
    }
    for (const phrase of ['camera dept on day 2', 'who is in camera on day 2?', 'who is the camera operator on day 2?']) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.text, phrase).not.toContain('CAM TWO');
    }
    expect(h.session.send('gaffer on day 2').text).toContain('GAFF THREE');
    expect(h.session.send('director on day 1').text).toContain('DIRECTOR ONE');
  });

  it('issues live session-owned clarification choices derived from actual shoot days and scopes day actions', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const ask = h.session.send('cast 1 call');
    expect(ask.kind).toBe('clarify');
    expect(ask.choices?.map(choice => choice.label)).toEqual(['Day 1', 'Day 2', 'Day 3']);
    expect(ask.choices?.[0].id).toMatch(/^choice-/);
    expect(h.session.getHistory().at(-1)?.reply.choices?.length).toBe(3);
    const chosen = h.session.choose(ask.choices!.find(choice => choice.label === 'Day 1')!.id);
    expect(chosen.kind).toBe('answer');
    expect(chosen.text).toContain('1. MARA');
    expect(h.dispatchCount).toBe(0);

    const day = h.session.send('day 1');
    expect(day.card?.kind === 'record' && day.card.actions?.map(action => action.label)).toEqual(expect.arrayContaining(['Brief me', 'Cast & crew', 'Open day']));
    for (const phrase of ['scene 1', 'cast 1', 'turnaround day 1', 'compare day 1 and 2']) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.card?.kind === 'record' ? reply.card.actions : undefined, phrase).toBeUndefined();
    }
  });

  it('uses canonical scheduled timing and discloses captured Daily Report actuals separately', () => {
    const project = makeCorpusProject();
    const snap = snapshotSchedule(project);
    const day2 = snap.days[1];
    project.dailyReports = [{
      id: 'dr-1', status: 'confirmed', revision: 1, createdAt: '2026-12-22T21:00:00Z',
      source: { date: day2.date },
      baseline: { plannedLunchMin: 30 },
      actuals: { day: { call: '07:45', wrap: '20:15' } },
    } as any];
    const h = createCorpusHarness(project);
    const wrap = h.session.send('day 2 wrap');
    expect(wrap.kind).toBe('answer');
    expect(wrap.text).toContain('8:30 AM');
    expect(wrap.details?.join(' ')).toContain('Captured Daily Report actuals');
    expect(factsOf(wrap).actualWrap).toBe('8:15 PM');
    const hours = h.session.send('day 2 hours');
    expect(hours.kind).toBe('answer');
    expect(hours.details?.join(' ')).toContain('Captured Daily Report actuals');
    expect(factsOf(hours).actualSpan).toBe('12h 30m');
    const summary = h.session.send('day 2');
    expect(summary.card?.kind === 'record' && summary.card.notes?.join(' ')).toContain('Captured Daily Report actuals');
  });

  it('handles minimal projects (no crew roles, locations or budget) without throwing or inventing answers', () => {
    const project = makeCorpusProject();
    project.crewRoles = [];
    project.crew = {};
    project.crewTemplate = undefined;
    project.locations = [];
    project.budget = undefined;
    project.links = [];
    const h = createCorpusHarness(project);
    for (const [phrase, kind] of [
      ['budget', 'unavailable'],
      ['camera dept', 'answer'],
      ['director', 'unavailable'],
      ['@location:STAGE A', 'unavailable'],
      ['day 1', 'answer'],
      ['how many cast are there?', 'answer'],
      ['total pages across scenes', 'answer'],
      ['which day has the most pages?', 'answer'],
    ] as const) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe(kind);
    }
    const ctx = buildVioletQueryContext(project);
    const badAttr = executeReadQuery(ctx, { kind: 'sceneRecord', number: '1', attr: 'bogus' as any });
    expect(badAttr.reply.kind).toBe('invalid');
    expect(h.dispatchCount).toBe(0);
  });

  it('maps day-element first-scene positions to canonical scene labels', () => {
    const project = makeCorpusProject();
    project.scenes = project.scenes.map(scene => scene.id === 's1' ? { ...scene, sceneNumber: '10' } as any : scene);
    const h = createCorpusHarness(project);
    const reply = h.session.send('which props are on Day 1?');
    expect(reply.kind).toBe('answer');
    const rows = reply.card?.kind === 'collection' ? reply.card.table.rows : [];
    const gun = rows.find(row => row.cells.name === 'GUN');
    expect(gun?.cells.firstScene).toContain('10');
    expect(gun?.cells.firstScene).not.toBe('Scene 1');
  });

  it('carries rounded call-time averages and formats budget money from field metadata', () => {
    const project = makeCorpusProject();
    project.versions[0].rows = project.versions[0].rows.map(row =>
      row.type === 'DAYBREAK' && row.daybreakCallTime === '07:30' ? { ...row, daybreakCallTime: '07:59' } as any : row);
    const ctx = buildVioletQueryContext(project);
    const avg = executeReadQuery(ctx, { kind: 'aggregate', subject: 'days', op: 'avg', field: 'dayCallTime' });
    expect(avg.reply.kind).toBe('answer');
    expect(avg.reply.text).toMatch(/8:00 AM|7:5\d AM/);
    expect(avg.reply.text).not.toContain('7:60');
    const perDay = executeReadQuery(ctx, { kind: 'aggregate', subject: 'budget', op: 'sum', field: 'budgetCostPerShootDay' });
    expect(perDay.reply.kind).toBe('answer');
    expect(perDay.reply.text).toContain('£');
    expect(perDay.reply.text).not.toMatch(/: \d{3,}/);
  });

  it('answers the repaired everyday/terse phrasing matrix and keeps unsupported phrases honest', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const cases: [string, RegExp][] = [
      ['where is scene 1', /Day 1/],
      ["where's scene 1?", /Day 1/],
      ['which scene has most pages', /tie|has the most/],
      ['which scenes have the most pages', /tie|have the most|has the most/],
      ['what is cast 1 rate?', /GBP 600 per day/],
      ["what is cast 1's rate?", /GBP 600 per day/],
      ['what is prop 7 scenes?', /GUN appears in 1 scene/],
      ['what is the day 2 location?', /STAGE C/],
      ['what are the day 2 scenes?', /1 scene scheduled/],
      ['what is the cast for day 2', /1 cast member/],
      ['tell me about day 1', /Day 1/],
      ['tell me about cast 1', /1\. MARA/],
      ['tell me about scene 1', /Scene 1/],
      ['show me day 1', /Day 1/],
      ['what time is day 2 call', /7:30 AM/],
      ['director on day 1', /DIRECTOR ONE/],
      ['@role:director on day 1', /DIRECTOR ONE/],
      ['day 2 crew members', /3 crew members/],
      ['day 2 locations', /STAGE C/],
      ['day 2 warnings', /No rule warnings/],
      ['day 2 crew list', /3 crew members/],
      ['how many scenes does MARA have on Day 1?', /2 scenes/],
      ['how many props are on Day 1?', /2 props/],
      ['which scene is second?', /Scene 2/],
      ['how many days are there?', /3 shoot days/],
      ['how many scenes with cast 1 exterior?', /1 scene/],
      ['how many scenes with cast 1 scheduled?', /2 scenes/],
      ['how many scenes with cast 1 unplaced?', /0 scenes/],
      ['compare cast 1 and 7', /No Cast/],
    ];
    for (const [phrase, pattern] of cases) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).not.toBe('unsupported');
      expect(reply.text, phrase).toMatch(pattern);
    }
    for (const phrase of ['lunch', 'DOOD', 'call sheet']) {
      const reply = h.session.send(phrase);
      expect(reply.text, phrase).not.toContain('No crew role matches');
    }
    expect(interpretEllipticalRead('lunch')).toBeNull();
    expect(interpretEllipticalRead('good morning')).toBeNull();
    expect(h.dispatchCount).toBe(0);
  });
});
