import { describe, expect, it, vi } from 'vitest';
import type { Project, Scene } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import { templateBudget } from '../budget/templates';
import { VioletSession, type VioletDeps } from '../violet/session';
import { snapshotSchedule } from '../violet/project';
import { removalImpact, resolveDayNumber } from '../violet';
import { resolveElementReference } from '../violet/references';
import { setVioletSelection, getVioletSelection, clearVioletSelection } from '../violet/selection';
import type { VioletScope } from '../violet/types';

const NOW = new Date(2026, 11, 20, 12, 0, 0);

function makeFixture(): Project {
  const p = makeBlankProject('Violet Queries');
  p.calendarVersions[0].productionStart = '2026-12-21';
  p.castMembers = [
    { id: '1', name: 'MARA', performer: 'Ada One' },
    { id: '2', name: 'GEORGE', performer: 'Ben Two' },
    { id: '3', name: 'MARY' },
  ];
  p.breakdownElements = {
    props: [
      { id: 'p-gun', name: 'GUN', boardId: '7' },
      { id: 'p-hat', name: 'HAT', boardId: '8' },
      { id: 'p-missing', name: 'MISSING', boardId: '99' },
    ],
    set: [{ id: 'set-roof', name: 'ROOFTOP', boardId: '1' }],
  };
  const scenes: Scene[] = [
    createBlankScene({ id: 's1', sceneNumber: '1', intExt: 'EXT', dayNight: 'NIGHT', set: 'ROOFTOP', description: 'Exterior night', cast: '1,2', props: 'GUN', location: '' }),
    createBlankScene({ id: 's2', sceneNumber: '2', intExt: 'INT', dayNight: 'DAY', set: 'STAGE', description: 'Interior day', cast: '1', props: 'HAT', location: 'STAGE 1' }),
    createBlankScene({ id: 's3', sceneNumber: '3', intExt: 'EXT', dayNight: 'NIGHT', set: 'STREET', description: 'Unplaced', cast: '', props: 'GUN', location: '' }),
    createBlankScene({ id: 's4', sceneNumber: '4', intExt: 'EXT', dayNight: 'DAY', set: 'PARK', description: 'Day exterior', cast: '2', props: '', location: '' }),
  ];
  p.scenes = scenes;
  const pinned = p.versions[0].rows[0];
  p.versions[0].rows = [
    pinned,
    { id: 'r1', type: 'SCENE', containerId: 1, order: 1, sceneId: 's1' } as never,
    { id: 'db1', type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '07:30' } as never,
    { id: 'r2', type: 'SCENE', containerId: 1, order: 3, sceneId: 's2' } as never,
    { id: 'db2', type: 'DAYBREAK', containerId: 1, order: 4, daybreakCallTime: '08:00' } as never,
    { id: 'r3', type: 'SCENE', containerId: 1, order: 5, sceneId: 's4' } as never,
    { id: 'db3', type: 'DAYBREAK', containerId: 1, order: 6, daybreakCallTime: '09:00' } as never,
  ];
  p.budget = templateBudget('blank', { currency: 'USD', currencySymbol: '$' });
  p.links = [
    { id: 'l1', anchorKind: 'element', anchorCategory: 'cast', anchorValue: '1', linkedKind: 'element', linkedCategory: 'props', linkedValue: 'GUN' },
    { id: 'l2', anchorKind: 'crew', anchorValue: 'crew-1', linkedKind: 'element', linkedCategory: 'cast', linkedValue: '1' },
    { id: 'l3', anchorKind: 'element', anchorCategory: 'cast', anchorValue: '1', linkedKind: 'element', linkedCategory: 'props', linkedValue: 'GHOST' },
  ];
  p.crew = { director: [{ id: 'crew-1', name: 'Director Person' }] };
  return p;
}

function harness(project: Project, selection?: () => any) {
  let state = { past: [], present: project, future: [], _batchDepth: 0 } as never;
  let dispatchCount = 0;
  const clock = { now: NOW };
  const scope: VioletScope = {
    key: 'project-q:sched:cal:schedule', projectId: project.id, projectTitle: project.title,
    scheduleVersionId: project.activeVersionId, scheduleVersionName: project.versions[0].name,
    calendarVersionId: project.activeCalendarVersionId, calendarVersionName: project.calendarVersions[0].name,
    activeTab: 'schedule', now: NOW.getTime(), readOnly: false, canEdit: true, shared: false,
  };
  const navigate = vi.fn();
  const deps: VioletDeps = {
    now: () => clock.now,
    getProject: () => (state as { present: Project }).present,
    getScope: () => scope,
    dispatch: action => { dispatchCount += 1; state = reducer(state as never, action) as never; },
    navigate,
    ...(selection ? { getSelection: selection } : {}),
  };
  const session = new VioletSession(deps);
  return {
    session, scope, clock, navigate,
    get project() { return (state as { present: Project }).present; },
    get dispatchCount() { return dispatchCount; },
    setProject(next: Project) { state = { ...(state as object), present: next } as never; },
  };
}

describe('Violet — day numbers and canonical references (RM-497, RM-510)', () => {
  it('resolves Day N across call, crew, brief, queries and guarded edits', () => {
    const h = harness(makeFixture());
    const snap = snapshotSchedule(h.project);
    expect(snap.days).toHaveLength(3);
    expect(resolveDayNumber(snap, 1)?.date).toBe('2026-12-21');
    expect(resolveDayNumber(snap, 2)?.date).toBe('2026-12-22');
    expect(resolveDayNumber(snap, 99)).toBeUndefined();

    const call = h.session.send("What's Day 2's call?");
    expect(call.kind).toBe('answer');
    expect(call.text).toContain('Tuesday, December 22, 2026');
    expect(call.text).toContain('7:30 AM');
    expect(call.card?.kind).toBe('record');
    const brief = h.session.send('Brief me on Day 2');
    expect(brief.text).toContain('7:30 AM');
    expect(brief.card?.kind).toBe('record');
    const scenes = h.session.send('What is on Day 2?');
    expect(scenes.card?.kind).toBe('collection');
    if (scenes.card?.kind === 'collection') expect(scenes.card.table.rows[0].cells.scene).toContain('Scene 2');
    const relative = h.session.send("What's that day's call?");
    expect(relative.text).toContain('7:30 AM');
    const noDay = h.session.send("What's Day 99's call?");
    expect(noDay.kind).toBe('invalid');
    expect(noDay.text).toContain('There is no Day 99');

    const preview = h.session.send("Set Day 2's day call to 06:30");
    expect(preview.kind).toBe('preview');
    const card = preview.card;
    if (card?.kind === 'review') {
      const apply = card.actions?.find(a => a.label === 'Apply change')!;
      const outcome = h.session.act(apply.id);
      expect(outcome.kind).toBe('outcome');
      expect(snapshotSchedule(h.project).days[1].callTime).toBe('06:30');
    }
    expect(h.dispatchCount).toBe(1);

    // Day-number move uses the existing guarded scene-move protocol.
    const move = h.session.send('Move scene 1 to Day 3');
    expect(move.kind).toBe('preview');
    expect(move.text).toContain('Wednesday, December 23, 2026');
    expect(h.dispatchCount).toBe(1);
  });

  it('resolves cast/element Board IDs, ambiguity and unknown references without guessing', () => {
    const p = makeFixture();
    const cast = resolveElementReference(p, 'cast 2');
    expect(cast.kind).toBe('resolved');
    if (cast.kind === 'resolved') expect(cast.ref).toMatchObject({ category: 'cast', boardId: '2', name: 'GEORGE' });
    const prop = resolveElementReference(p, 'prop 7');
    expect(prop.kind).toBe('resolved');
    if (prop.kind === 'resolved') expect(prop.ref).toMatchObject({ category: 'props', boardId: '7', name: 'GUN' });
    expect(resolveElementReference(p, 'cast 99').kind).toBe('not_found');

    const h = harness(p);
    const info = h.session.send('Who is cast 2?');
    expect(info.kind).toBe('answer');
    expect(info.card?.kind).toBe('record');
    if (info.card?.kind === 'record') {
      expect(info.card.facts.find(f => f.id === 'boardId')?.value).toBe('2');
      expect(info.card.facts.find(f => f.id === 'name')?.value).toBe('GEORGE');
    }
    const entityScenes = h.session.send('What scenes is cast 1 in?');
    expect(entityScenes.card?.kind).toBe('collection');
    if (entityScenes.card?.kind === 'collection') {
      expect(entityScenes.card.table.total).toBe(2);
      expect(entityScenes.card.table.rows.map(r => r.cells.scene).join(' ')).toContain('Scene 1');
    }
    const propScenes = h.session.send('What scenes is prop 7 in?');
    if (propScenes.card?.kind === 'collection') expect(propScenes.card.table.total).toBe(2);
    const working = h.session.send('Which days is cast 1 working?');
    expect(working.card?.kind).toBe('collection');
    if (working.card?.kind === 'collection') expect(working.card.table.rows.map(r => r.cells.day).join(' ')).toContain('Monday, December 21, 2026');
    const unknown = h.session.send('What scenes is cast 99 in?');
    expect(unknown.kind).toBe('unavailable');
    expect(unknown.text).toContain('No Cast matches');

    // Duplicate names require clarification rather than choosing one.
    p.castMembers = [...p.castMembers!, { id: '4', name: 'GEORGE' }];
    const ambiguousHarness = harness(p);
    const ambiguous = ambiguousHarness.session.send('What scenes is GEORGE in?');
    expect(ambiguous.kind).toBe('clarify');
    expect(ambiguous.text).toContain('matches 2 elements');
    const labels = (ambiguous.choices || []).map(choice => choice.label);
    expect(labels.join(' ')).toContain('2. GEORGE');
    expect(labels.join(' ')).toContain('4. GEORGE');
    const picked = ambiguousHarness.session.choose(ambiguous.choices![0].id);
    expect(picked.kind).toBe('answer');
    expect(picked.card?.kind).toBe('collection');
    expect(ambiguousHarness.dispatchCount).toBe(0);
    expect(h.dispatchCount).toBe(0);
  });
});

describe('Violet — composable queries and context (RM-497, 498, 499)', () => {
  it('filters exterior night scenes with a cast Board ID and no location, with paging', () => {
    const h = harness(makeFixture());
    const reply = h.session.send('Which exterior night scenes with George have no location?');
    expect(reply.kind).toBe('answer');
    expect(reply.card?.kind).toBe('collection');
    if (reply.card?.kind === 'collection') {
      expect(reply.card.table.total).toBe(1);
      expect(reply.card.table.rows[0].cells.scene).toContain('Scene 1');
      expect(reply.card.table.rows[0].cells.day).toContain('Monday, December 21, 2026');
    }
    const none = h.session.send('Which interior night scenes with George have no location?');
    expect(none.text).toContain('No interior night scenes');
    expect(h.dispatchCount).toBe(0);
  });

  it('pages large result sets and rejects stale page actions', () => {
    const p = makeFixture();
    p.scenes = Array.from({ length: 10 }, (_, i) => createBlankScene({
      id: `big-${i}`, sceneNumber: String(i + 10), intExt: 'EXT', dayNight: 'DAY', set: 'STREET', location: '', cast: '',
    }));
    const pinned = p.versions[0].rows[0];
    p.versions[0].rows = [pinned];
    const h = harness(p);
    const reply = h.session.send('Which scenes have no location?');
    expect(reply.card?.kind).toBe('collection');
    if (reply.card?.kind !== 'collection') return;
    expect(reply.card.table.total).toBe(10);
    expect(reply.card.table.rows).toHaveLength(8);
    const next = reply.card.table.next!;
    expect(next).toBeTruthy();
    const page = h.session.act(next.id);
    expect(page.card?.kind).toBe('collection');
    if (page.card?.kind === 'collection') expect(page.card.table.rows).toHaveLength(2);
    expect(h.session.act(next.id).kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });

  it('handles scene cast, shared scenes, links, dangling warnings and removal impact', () => {
    const p = makeFixture();
    const h = harness(p);
    const scene = h.session.send('Who is in scene 1?');
    expect(scene.card?.kind).toBe('collection');
    if (scene.card?.kind === 'collection') {
      expect(scene.card.table.rows.map(r => r.cells.name).sort()).toEqual(['GEORGE', 'MARA']);
      expect(scene.card.table.rows.map(r => r.cells.id).sort()).toEqual(['1', '2']);
    }
    const shared = h.session.send('What scenes do cast 1 and cast 2 share?');
    expect(shared.card?.kind).toBe('collection');
    if (shared.card?.kind === 'collection') expect(shared.card.table.total).toBe(1);
    const links = h.session.send("What's linked to cast 1?");
    expect(links.kind).toBe('answer');
    expect(links.text).toContain('outgoing');
    expect(links.card?.kind).toBe('collection');
    if (links.card?.kind === 'collection') {
      expect(links.card.table.total).toBe(3);
      expect(links.card.warnings?.join(' ')).toContain('Dangling');
      expect(links.card.notes?.join(' ')).toContain('Only element → element links propagate');
    }
    const ref = resolveElementReference(p, 'cast 1');
    expect(ref.kind).toBe('resolved');
    if (ref.kind === 'resolved') {
      const impact = removalImpact(p, ref.ref);
      expect(impact.outgoing).toHaveLength(2);
      expect(impact.incoming).toHaveLength(1);
    }
    // Duplicate scene numbers never pick one silently.
    p.scenes = [...p.scenes, createBlankScene({ id: 'dup', sceneNumber: '1', set: 'OTHER', description: 'Duplicate' })];
    const dup = harness(p).session.send('Who is in scene 1?');
    expect(dup.kind).toBe('unavailable');
    expect(dup.details).toHaveLength(2);
    expect(h.dispatchCount).toBe(0);
  });

  it('tracks recent day/cast context, follow-ups, selection and scope clearing', () => {
    const p = makeFixture();
    const selected = { sceneIds: ['s1', 's2'], dayDate: '2026-12-22' };
    const h = harness(p, () => selected);
    const crew = h.session.send("Who's working Day 1?");
    expect(crew.card?.kind).toBe('collection');
    const justCast = h.session.send('Just cast');
    expect(justCast.card?.kind).toBe('collection');
    if (justCast.card?.kind === 'collection') {
      expect(justCast.card.title).toContain('Cast');
      expect(justCast.card.table.rows.map(r => r.cells.name).sort()).toEqual(['GEORGE', 'MARA']);
    }
    const narrowed = h.session.send('Which of those work Day 2?');
    expect(narrowed.card?.kind).toBe('collection');
    if (narrowed.card?.kind === 'collection') {
      expect(narrowed.card.table.rows.map(r => r.cells.name)).toEqual(['MARA']);
    }
    const theirScenes = h.session.send('Show their scenes');
    expect(theirScenes.card?.kind).toBe('collection');
    if (theirScenes.card?.kind === 'collection') expect(theirScenes.card.table.total).toBeGreaterThan(0);

    h.session.send('What scenes is cast 1 in?');
    const about = h.session.send('What about prop 8?');
    expect(about.kind).toBe('answer');
    if (about.card?.kind === 'collection') expect(about.card.table.rows[0].cells.scene).toContain('Scene 2');

    const selectedReply = h.session.send('What scenes are selected?');
    expect(selectedReply.card?.kind).toBe('collection');
    if (selectedReply.card?.kind === 'collection') expect(selectedReply.card.table.total).toBe(2);
    const selectedDay = h.session.send("What's the selected day's call?");
    expect(selectedDay.text).toContain('Tuesday, December 22, 2026');

    // Scope changes discard dependent context.
    h.scope.key = 'project-q:sched:cal:calendar';
    const staleContext = h.session.send('What about cast 2?');
    expect(staleContext.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });

  it('publishes selection through the shared bridge and clears it', () => {
    clearVioletSelection();
    setVioletSelection({ sceneIds: ['s1'] });
    expect(getVioletSelection().sceneIds).toEqual(['s1']);
    setVioletSelection(null);
    expect(getVioletSelection()).toEqual({});
  });

  it('merges per-source selections and clears only the released source', () => {
    clearVioletSelection();
    setVioletSelection({ sceneIds: ['s2', 's1'] }, 'schedule');
    setVioletSelection({ dayDate: '2026-12-21', daySection: 1 }, 'day-manager');
    setVioletSelection({ budgetLineIds: ['line-1'] }, 'budget');
    setVioletSelection({ element: { category: 'props', key: 'GUN' } }, 'element-manager');
    const merged = getVioletSelection();
    expect(merged.sceneIds).toEqual(['s2', 's1']);
    expect(merged.dayDate).toBe('2026-12-21');
    expect(merged.budgetLineIds).toEqual(['line-1']);
    expect(merged.element).toEqual({ category: 'props', key: 'GUN' });
    expect(merged.revision).toContain('s1,s2');
    expect(merged.revision).toContain('2026-12-21');
    expect(merged.revision).toContain('props:GUN');
    clearVioletSelection('schedule');
    expect(getVioletSelection().sceneIds).toBeUndefined();
    expect(getVioletSelection().dayDate).toBe('2026-12-21');
    clearVioletSelection();
    expect(getVioletSelection()).toEqual({});
  });
});

describe('Violet — Batch A repairs (RM-497, RM-498, RM-499, RM-510)', () => {
  it('stores the Just crew reply in history and clears stale cast results', () => {
    const p = makeFixture();
    p.crewRoles = [{ key: 'director', label: 'Director', builtin: true }];
    p.crew = { director: [{ id: 'crew-1', name: 'Director Person' }] };
    const h = harness(p);
    const crew = h.session.send("Who's working Day 1?");
    expect(crew.card?.kind).toBe('collection');
    const before = h.session.getHistory().length;
    const justCrew = h.session.send('Just crew');
    expect(justCrew.kind).toBe('answer');
    expect(justCrew.card?.kind).toBe('collection');
    const history = h.session.getHistory();
    expect(history).toHaveLength(before + 2);
    expect(history[history.length - 1].role).toBe('violet');
    const lastReply = history[history.length - 1].reply;
    expect(lastReply.card?.kind).toBe('collection');
    if (lastReply.card?.kind === 'collection') expect(lastReply.card.title).toContain('Crew');
    const stale = h.session.send('Show their scenes');
    expect(stale.kind).toBe('unavailable');
    expect(stale.text).toContain('Ask who is working first');
    expect(h.dispatchCount).toBe(0);
  });

  it('updates compatible follow-up subjects for entity info, day calls and filters', () => {
    const h = harness(makeFixture());
    h.session.send('What scenes is cast 1 in?');
    h.session.send('Who is cast 2?');
    const info = h.session.send('What about prop 7?');
    expect(info.kind).toBe('answer');
    expect(info.card?.kind).toBe('record');
    if (info.card?.kind === 'record') {
      expect(info.card.title).toContain('7. GUN');
      expect(info.card.facts.find(f => f.id === 'boardId')?.value).toBe('7');
    }

    h.session.send("What's Day 2's call?");
    const dayAbout = h.session.send('What about Day 3?');
    expect(dayAbout.kind).toBe('answer');
    expect(dayAbout.text).toContain('Wednesday, December 23, 2026');

    h.session.send('Which scenes have no location?');
    const filtered = h.session.send('What about George?');
    expect(filtered.card?.kind).toBe('collection');
    if (filtered.card?.kind === 'collection') {
      expect(filtered.card.table.total).toBe(2);
      expect(filtered.card.table.rows.map(r => r.cells.scene).join(' ')).toContain('Scene 1');
    }
    expect(h.dispatchCount).toBe(0);
  });

  it('reconciles cast results after deletions and reports removed members', () => {
    const h = harness(makeFixture());
    h.session.send("Who's working Day 1?");
    const p = h.project;
    h.setProject({ ...p, castMembers: (p.castMembers || []).filter(member => member.id !== '1') });
    const narrowed = h.session.send('Which of those work Day 2?');
    expect(narrowed.kind).toBe('answer');
    expect(narrowed.text).toContain('None of those 1 cast members');
    if (narrowed.card?.kind === 'collection') {
      expect(narrowed.card.notes?.join(' ')).toContain('no longer in the project');
    }
    const day3 = h.session.send('What about Day 3?');
    expect(day3.kind).toBe('answer');
    expect(day3.card?.kind).toBe('collection');
    expect(h.dispatchCount).toBe(0);
  });

  it('invalidates cast result context when the selection revision changes', () => {
    let selection: any = { sceneIds: ['s1'], dayDate: '2026-12-21', revision: 'schedule:a' };
    const h = harness(makeFixture(), () => selection);
    h.session.send("Who's working Day 1?");
    selection = { ...selection, sceneIds: ['s2'], revision: 'schedule:b' };
    const stale = h.session.send('Show their scenes');
    expect(stale.kind).toBe('unavailable');
    expect(stale.text).toContain('Ask who is working first');
    selection = { ...selection, dayDate: '2026-12-22', revision: 'schedule:c' };
    const day = h.session.send("What's the selected day's call?");
    expect(day.kind).toBe('answer');
    expect(day.text).toContain('Tuesday, December 22, 2026');
    expect(h.dispatchCount).toBe(0);
  });

  it('resolves multi-word categories, names starting with category words and scene-derived elements', () => {
    const p = makeFixture();
    p.castMembers = [
      ...(p.castMembers || []),
      { id: '5', name: 'SET DRESSER' },
      { id: '6', name: 'PROP MASTER' },
    ];
    p.breakdownElements = {
      ...p.breakdownElements,
      artDept: [{ id: 'a1', name: 'CHAIR', boardId: '3' }],
      backgroundActors: [{ id: 'b1', name: 'CROWD', boardId: '4' }],
    };
    p.scenes[1] = { ...p.scenes[1], props: 'HAT, SCENE ONLY PROP' };
    const art = resolveElementReference(p, 'art dept 3');
    expect(art.kind).toBe('resolved');
    if (art.kind === 'resolved') expect(art.ref).toMatchObject({ category: 'artDept', boardId: '3', name: 'CHAIR' });
    const bg = resolveElementReference(p, 'background actor 4');
    expect(bg.kind).toBe('resolved');
    if (bg.kind === 'resolved') expect(bg.ref).toMatchObject({ category: 'backgroundActors', boardId: '4', name: 'CROWD' });
    const castName = resolveElementReference(p, 'SET DRESSER');
    expect(castName.kind).toBe('resolved');
    if (castName.kind === 'resolved') expect(castName.ref).toMatchObject({ category: 'cast', boardId: '5', name: 'SET DRESSER' });
    const propName = resolveElementReference(p, 'PROP MASTER');
    expect(propName.kind).toBe('resolved');
    if (propName.kind === 'resolved') expect(propName.ref.category).toBe('cast');
    const derived = resolveElementReference(p, 'prop SCENE ONLY PROP');
    expect(derived.kind).toBe('resolved');
    if (derived.kind === 'resolved') expect(derived.ref).toMatchObject({ category: 'props', name: 'SCENE ONLY PROP' });

    const h = harness(p);
    const info = h.session.send('What is art dept 3?');
    expect(info.kind).toBe('answer');
    if (info.card?.kind === 'record') {
      expect(info.card.facts.find(f => f.id === 'category')?.value).toBe('Art Department');
      expect(info.card.facts.find(f => f.id === 'boardId')?.value).toBe('3');
    }
    const derivedScenes = h.session.send('What scenes is prop SCENE ONLY PROP in?');
    expect(derivedScenes.card?.kind).toBe('collection');
    if (derivedScenes.card?.kind === 'collection') expect(derivedScenes.card.table.total).toBe(1);

    // A link to a scene-derived element is not dangling.
    p.links = [{ id: 'l-derived', anchorKind: 'element', anchorCategory: 'cast', anchorValue: '1', linkedKind: 'element', linkedCategory: 'props', linkedValue: 'SCENE ONLY PROP' }];
    const links = harness(p).session.send("What's linked to cast 1?");
    expect(links.kind).toBe('answer');
    if (links.card?.kind === 'collection') expect(links.card.warnings).toBeUndefined();
    expect(h.dispatchCount).toBe(0);
  });

  it('supports exclusions, counts, rankings, day grouping and bounded paging', () => {
    const h = harness(makeFixture());
    const withoutGeorge = h.session.send('Which scenes without George?');
    expect(withoutGeorge.card?.kind).toBe('collection');
    if (withoutGeorge.card?.kind === 'collection') expect(withoutGeorge.card.table.total).toBe(2);
    const excludeCast = h.session.send('Which scenes exclude cast 2?');
    expect(excludeCast.card?.kind).toBe('collection');
    if (excludeCast.card?.kind === 'collection') expect(excludeCast.card.table.total).toBe(2);
    const combined = h.session.send('Which scenes with cast 1 without prop 7?');
    expect(combined.card?.kind).toBe('collection');
    if (combined.card?.kind === 'collection') {
      expect(combined.card.table.total).toBe(1);
      expect(combined.card.table.rows[0].cells.scene).toContain('Scene 2');
    }
    const withAndNoLoc = h.session.send('Which scenes with George and no location?');
    expect(withAndNoLoc.card?.kind).toBe('collection');
    if (withAndNoLoc.card?.kind === 'collection') expect(withAndNoLoc.card.table.total).toBe(2);

    const count = h.session.send('How many scenes is cast 1 in?');
    expect(count.kind).toBe('answer');
    expect(count.result?.value).toBe(2);
    expect(count.text).toContain('2 scenes');
    const dayCount = h.session.send('How many days is cast 1 working?');
    expect(dayCount.kind).toBe('answer');
    expect(dayCount.result?.value).toBe(2);
    const compare = h.session.send('Compare cast 1 and cast 2');
    expect(compare.kind).toBe('answer');
    expect(compare.text).toContain('each appear in 2 scenes (1 shared)');
    if (compare.card?.kind === 'collection') expect(compare.card.table.total).toBe(2);
    const moreScenes = h.session.send('Who has more scenes, cast 1 or prop 8?');
    expect(moreScenes.kind).toBe('answer');
    expect(moreScenes.text).toContain('1. MARA has 1 more scene than 8. HAT');
    expect(moreScenes.text).toContain('2 vs 1; 1 shared');
    const rank = h.session.send('Who is in the most scenes?');
    expect(rank.kind).toBe('answer');
    expect(rank.text).toContain('tied for the most scenes with 2');
    expect(rank.text).toContain('1. MARA');
    expect(rank.text).toContain('2. GEORGE');
    if (rank.card?.kind === 'collection') expect(rank.card.table.total).toBe(3);
    const fewest = h.session.send('Which cast member is in the fewest scenes?');
    expect(fewest.kind).toBe('answer');
    expect(fewest.text).toContain('0 scenes');
    if (fewest.card?.kind === 'collection') expect(fewest.card.table.rows[0].cells.name || fewest.card.table.rows[0].cells.element).toContain('MARY');
    const dayRank = h.session.send('Which day has the most scenes?');
    expect(dayRank.kind).toBe('answer');
    expect(dayRank.text).toContain('tied with 1 scene');
    const perDay = h.session.send('How many scenes per day?');
    expect(perDay.card?.kind).toBe('collection');
    if (perDay.card?.kind === 'collection') expect(perDay.card.table.total).toBe(3);
    expect(h.dispatchCount).toBe(0);

    // Bounded large result set: 250 scenes still page 8 rows at a time.
    const big = makeFixture();
    big.scenes = Array.from({ length: 250 }, (_, i) => createBlankScene({
      id: `big-${i}`, sceneNumber: String(i + 1), intExt: 'EXT', dayNight: 'DAY',
      cast: i % 3 === 0 ? '1' : i % 3 === 1 ? '2' : '', location: '',
    }));
    big.versions[0].rows = [big.versions[0].rows[0]];
    const bigHarness = harness(big);
    const paged = bigHarness.session.send('Which scenes have no location?');
    expect(paged.card?.kind).toBe('collection');
    if (paged.card?.kind === 'collection') {
      expect(paged.card.table.total).toBe(250);
      expect(paged.card.table.rows).toHaveLength(8);
      expect(paged.card.table.next).toBeTruthy();
    }
    const ranked = bigHarness.session.send('Who is in the most scenes?');
    expect(ranked.kind).toBe('answer');
    expect(ranked.text).toContain('(84)');
    expect(bigHarness.dispatchCount).toBe(0);
  });

  it('answers removal impact, deictic links, location revisits and department associations read-only', () => {
    const h = harness(makeFixture());
    const impact = h.session.send('What happens if I remove cast 1?');
    expect(impact.kind).toBe('answer');
    expect(impact.text).toContain('Nothing was changed');
    expect(impact.card?.kind).toBe('collection');
    if (impact.card?.kind === 'collection') {
      expect(impact.card.table.total).toBe(3);
      expect(impact.card.notes?.join(' ')).toContain('not changed or removed');
      expect(impact.card.warnings?.join(' ')).toContain('Dangling');
    }
    expect(h.dispatchCount).toBe(0);

    // Deictic links use a selected element and refuse a category mismatch.
    let selection: any = { element: { category: 'props', key: 'GUN' } };
    const selectedHarness = harness(makeFixture(), () => selection);
    const why = selectedHarness.session.send('Why is this prop here?');
    expect(why.kind).toBe('answer');
    expect(why.text).toContain('7. GUN');
    if (why.card?.kind === 'collection') expect(why.card.table.total).toBe(1);
    selection = { element: { category: 'cast', key: '1' } };
    const mismatch = selectedHarness.session.send('Why is this prop here?');
    expect(mismatch.kind).toBe('unavailable');
    expect(mismatch.text).toContain('not a Props');
    selection = null;
    selectedHarness.session.send("What's linked to cast 1?");
    const recent = selectedHarness.session.send('Why is this cast member here?');
    expect(recent.kind).toBe('answer');
    expect(recent.text).toContain('1. MARA');
    expect(selectedHarness.dispatchCount).toBe(0);

    // Location revisits need the same location on two different shoot days.
    const revisits = makeFixture();
    revisits.scenes[0] = { ...revisits.scenes[0], location: 'STAGE 1' };
    const revisitReply = harness(revisits).session.send('What locations are used on more than one day?');
    expect(revisitReply.kind).toBe('answer');
    expect(revisitReply.text).toContain('1 location is used on more than one shoot day');
    if (revisitReply.card?.kind === 'collection') {
      expect(revisitReply.card.table.rows[0].cells.location).toBe('STAGE 1');
      expect(revisitReply.card.table.rows[0].cells.days).toBe('2');
    }

    // Department crew come from canonical role grouping; dept links are associations.
    const dept = makeFixture();
    dept.crewRoles = [
      { key: 'director', label: 'Director', builtin: true },
      { key: 'artDirector', label: 'Art Director', builtin: true },
    ];
    dept.crew = {
      director: [{ id: 'crew-1', name: 'Director Person' }],
      artDirector: [{ id: 'crew-2', name: 'Art Person', email: 'art@example.com' }],
    };
    dept.links = [{ id: 'l-dept', anchorKind: 'element', anchorCategory: 'props', anchorValue: 'GUN', linkedKind: 'department', linkedValue: 'Art' }];
    const deptHarness = harness(dept);
    const art = deptHarness.session.send('Who is in the art department?');
    expect(art.kind).toBe('answer');
    expect(art.text).toContain('1 crew member in Art');
    expect(art.card?.kind).toBe('collection');
    if (art.card?.kind === 'collection') {
      expect(art.card.table.rows[0].cells.name).toBe('Art Person');
      expect(art.card.table.rows[0].cells.role).toBe('Art Director');
      expect(art.card.table.rows[0].cells.contact).toBe('art@example.com');
      expect(art.card.notes?.join(' ')).toContain('associations');
      expect(art.card.notes?.join(' ')).toContain('7. GUN');
    }
    const camera = deptHarness.session.send('Who works in the camera department?');
    expect(camera.kind).toBe('answer');
    expect(camera.text).toContain('No crew are assigned to Camera');
    expect(deptHarness.dispatchCount).toBe(0);
  });

  it('rejects unsupported modifiers and keeps near-miss phrasings explicit', () => {
    const h = harness(makeFixture());
    const unsupported = h.session.send('Which scenes with cast 1 also starring nobody?');
    expect(unsupported.kind).toBe('unavailable');
    const selected = h.session.send('Show me selected scenes');
    expect(selected.kind).toBe('unavailable');
    expect(selected.text).toContain('No scenes are selected');
    const budget = h.session.send('Where is the budget?');
    expect(budget.kind).toBe('unavailable');
    expect(budget.text).not.toContain('the budget');
    expect(h.dispatchCount).toBe(0);
  });
});
