import { describe, expect, it, vi } from 'vitest';
import type { Project, Scene } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import { templateBudget } from '../budget/templates';
import { VioletSession, type VioletDeps } from '../violet/session';
import { snapshotSchedule } from '../violet/project';
import { removalImpact, resolveDayNumber } from '../violet';
import { resolveElementReference } from '../violet/references';
import { setVioletSelection, getVioletSelection } from '../violet/selection';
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
    const ambiguous = harness(p).session.send('What scenes is GEORGE in?');
    expect(ambiguous.kind).toBe('unavailable');
    expect(ambiguous.text).toContain('matches more than one element');
    expect(ambiguous.details?.join(' ')).toContain('2. GEORGE');
    expect(ambiguous.details?.join(' ')).toContain('4. GEORGE');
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
    setVioletSelection({ sceneIds: ['s1'] });
    expect(getVioletSelection().sceneIds).toEqual(['s1']);
    setVioletSelection(null);
    expect(getVioletSelection()).toEqual({});
  });
});
