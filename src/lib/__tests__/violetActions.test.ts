import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import { templateBudget } from '../budget/templates';
import { VioletSession, type VioletDeps } from '../violet/session';
import { capabilitiesForScope, enabledCapabilityExamples } from '../violet/capabilities';
import {
  acknowledgeVioletSceneSelection, getVioletWorkspaceSnapshot, pruneSelectedRowIdsForFilter, resetVioletWorkspace, selectSceneRows,
} from '../violet/workspace';
import { clearVioletSelection, getVioletSelection, setVioletSelection } from '../violet/selection';
import type { VioletScope } from '../violet/types';
import { findDay, snapshotSchedule } from '../violet/project';

const NOW = new Date(2026, 11, 20, 12, 0, 0);

function makeProject(): Project {
  const p = makeBlankProject('Violet Actions');
  p.calendarVersions[0].productionStart = '2026-12-21';
  p.castMembers = [{ id: '1', name: 'MARA' }, { id: '2', name: 'GEORGE' }];
  p.scenes = [
    createBlankScene({ id: 's1', sceneNumber: '1', intExt: 'INT', dayNight: 'DAY', set: 'STAGE', location: 'STAGE A', cast: '1' }),
    createBlankScene({ id: 's2', sceneNumber: '2', intExt: 'EXT', dayNight: 'NIGHT', set: 'ROOF', location: 'STAGE A', cast: '1,2' }),
    createBlankScene({ id: 's3', sceneNumber: '3', intExt: 'INT', dayNight: 'DAY', set: 'ROOM', location: 'STAGE A', cast: '2' }),
    createBlankScene({ id: 's4', sceneNumber: '4', intExt: 'INT', dayNight: 'DAY', set: 'HALL', location: '', cast: '' }),
  ] as never;
  const pinned = p.versions[0].rows[0];
  p.versions[0].rows = [
    pinned,
    { id: 'r1', type: 'SCENE', containerId: 1, order: 1, sceneId: 's1', estimatedDuration: 60 } as never,
    { id: 'r2', type: 'SCENE', containerId: 1, order: 2, sceneId: 's2', estimatedDuration: 60 } as never,
    { id: 'db1', type: 'DAYBREAK', containerId: 1, order: 3, daybreakCallTime: '07:30' } as never,
    { id: 'r3', type: 'SCENE', containerId: 1, order: 4, sceneId: 's3', estimatedDuration: 60 } as never,
    { id: 'db2', type: 'DAYBREAK', containerId: 1, order: 5, daybreakCallTime: '08:00' } as never,
    { id: 'r4', type: 'SCENE', containerId: null, order: 6, sceneId: 's4', estimatedDuration: 30 } as never,
  ];
  p.locations = [{ id: 'loc-stage', name: 'STAGE A', type: 'stage' }];
  p.budget = templateBudget('blank', { currency: 'USD', currencySymbol: '$' });
  return p;
}

interface Opts {
  scope?: Partial<VioletScope>;
  held?: Set<string>;
  inFlight?: boolean;
  selection?: () => ReturnType<typeof getVioletSelection>;
}
function harness(project: Project, options: Opts = {}) {
  let state = { past: [], present: project, future: [], _batchDepth: 0 } as never;
  let dispatchCount = 0;
  const scope: VioletScope = {
    key: 'project-a:sched-a:cal-a:schedule', projectId: project.id, projectTitle: project.title,
    scheduleVersionId: project.activeVersionId, scheduleVersionName: project.versions[0].name,
    calendarVersionId: project.activeCalendarVersionId, calendarVersionName: project.calendarVersions[0].name,
    activeTab: 'schedule', now: NOW.getTime(), readOnly: false, canEdit: true, shared: false,
    ...options.scope,
  };
  const navigate = vi.fn();
  const deps: VioletDeps = {
    now: () => NOW,
    getProject: () => (state as { present: Project }).present,
    getScope: () => scope,
    dispatch: action => { dispatchCount += 1; state = reducer(state as never, action) as never; },
    navigate,
    getHeldRowIds: () => options.held,
    hasInFlightEdits: () => !!options.inFlight,
    getSelection: options.selection,
  };
  return {
    session: new VioletSession(deps), navigate, scope,
    get project() { return (state as { present: Project }).present; },
    get dispatchCount() { return dispatchCount; },
    get pastLength() { return ((state as unknown as { past?: unknown[] }).past || []).length; },
    setProject(next: Project) { state = { ...(state as object), present: next } as never; },
  };
}

afterEach(() => {
  resetVioletWorkspace();
  clearVioletSelection();
});

describe('Violet — capabilities and workspace actions (RM-503)', () => {
  it('registers action levels and derives availability from scope', () => {
    const p = makeProject();
    const scope: VioletScope = {
      key: 'k', projectId: p.id, projectTitle: p.title, scheduleVersionId: p.activeVersionId,
      scheduleVersionName: p.versions[0].name, calendarVersionId: p.activeCalendarVersionId,
      calendarVersionName: p.calendarVersions[0].name, activeTab: 'schedule', now: NOW.getTime(),
      readOnly: false, canEdit: true, shared: false,
    };
    const local = capabilitiesForScope(scope);
    expect(local.some(entry => entry.capability.level === 0 && entry.enabled)).toBe(true);
    expect(local.find(entry => entry.capability.id === 'change.dayCall')?.enabled).toBe(true);
    expect(local.find(entry => entry.capability.id === 'prepare.cleanup')?.capability.level).toBe(0);
    expect(enabledCapabilityExamples(scope, 40).some(example => /^Set Day 2/.test(example))).toBe(true);
    const shared = capabilitiesForScope({ ...scope, shared: true });
    expect(shared.find(entry => entry.capability.id === 'change.dayCall')?.enabled).toBe(false);
    expect(shared.find(entry => entry.capability.id === 'view.select')?.enabled).toBe(true);
    const viewer = capabilitiesForScope({ ...scope, canEdit: false });
    expect(viewer.find(entry => entry.capability.id === 'view.select')?.enabled).toBe(true);
    expect(enabledCapabilityExamples({ ...scope, shared: true }, 40).some(example => /^Set Day 2/.test(example))).toBe(false);

    const h = harness(p);
    const caps = h.session.send('What can you do?');
    expect(caps.kind).toBe('answer');
    expect(caps.card?.kind).toBe('checklist');
    expect(caps.text).toContain('explicit level');
    expect(caps.card?.notes?.join(' ')).toContain('Level 0 reads');
    expect(caps.examples).toContain('Select those scenes');
    expect(caps.examples).toContain('Filter schedule to those scenes');
    expect(caps.examples).toContain('Create crew role Night Gaffer in Grip & Electric');
    expect(caps.examples?.some(example => /^Set Day 2/.test(example))).toBe(true);
    if (caps.card?.kind === 'checklist') {
      expect(caps.card.items.some(item => item.label.includes('0 · Read'))).toBe(true);
      expect(caps.card.items.some(item => item.label.includes('3 · Change'))).toBe(true);
      expect(caps.card.items.some(item => item.label.includes('4 · Sensitive — Duplicate'))).toBe(false);
    }
    const sharedCaps = harness(p, { scope: { shared: true } }).session.send('What can you do?');
    expect(sharedCaps.text).toContain('Shared-project edits stay disabled');
    expect(sharedCaps.card?.kind === 'checklist' && sharedCaps.card.items.some(item => item.id === 'change.dayCall' && item.detail.includes('Unavailable'))).toBe(true);
    expect(h.dispatchCount).toBe(0);
  });

  it('selects, filters, reports hidden matches and clears through the workspace bridge', () => {
    const p = makeProject();
    const h = harness(p, { scope: { activeTab: 'calendar' } });
    const scenes = h.session.send('What scenes is cast 1 in?');
    expect(scenes.kind).toBe('answer');
    expect(scenes.card?.kind === 'collection' && scenes.card.actions?.some(a => a.label === 'Select scenes')).toBe(true);

    const select = h.session.send('Select those scenes');
    expect(select.kind).toBe('answer');
    expect(select.text).toContain('Selecting 2 scene');
    expect(h.navigate).toHaveBeenCalledWith({ tab: 'schedule' });
    const snapshot = getVioletWorkspaceSnapshot();
    expect(snapshot.pendingSelection?.sceneIds.sort()).toEqual(['s1', 's2']);
    expect(h.dispatchCount).toBe(0);

    // Host applies after mount and acknowledges exact keys.
    const planned = selectSceneRows(p.versions[0].rows, p.scenes, snapshot.pendingSelection!.sceneIds);
    expect(planned.sceneIds.sort()).toEqual(['s1', 's2']);
    expect(planned.rowIds.sort()).toEqual(['r1', 'r2']);
    const ack = acknowledgeVioletSceneSelection(snapshot.pendingSelection!.id, planned.sceneIds, planned.hidden);
    expect(ack?.appliedSceneIds.sort()).toEqual(['s1', 's2']);
    expect(getVioletWorkspaceSnapshot().pendingSelection).toBeNull();
    setVioletSelection({ sceneIds: planned.sceneIds }, 'schedule');
    const selected = h.session.send('What scenes are selected?');
    expect(selected.text).toContain('2 selected scenes');

    // Filter schedule to those scenes.
    const filter = h.session.send('Filter schedule to those scenes');
    expect(filter.kind).toBe('answer');
    expect(filter.text).toMatch(/Filtered .* to 2 of 4 scene rows; 2 hidden/);
    expect(getVioletWorkspaceSnapshot().filter?.sceneIds.sort()).toEqual(['s1', 's2']);
    const clearFilter = h.session.send('Clear filter');
    expect(clearFilter.text).toContain('Cleared the filter');
    expect(getVioletWorkspaceSnapshot().filter).toBeNull();

    // Clear selection issues a view-only clear request.
    const clearSelection = h.session.send('Clear selection');
    expect(clearSelection.text).toContain('Cleared the selection');
    expect(getVioletWorkspaceSnapshot().pendingSelection?.clear).toBe(true);
    expect(getVioletWorkspaceSnapshot().pendingSelection?.sceneIds).toEqual([]);
    expect(h.dispatchCount).toBe(0);
  });

  it('reports stale, boneyard, clipboard, held, filtered and in-flight selection limits', () => {
    // Mixed containers: s4 is in the Boneyard, so only s1/s2 are selectable.
    const p = makeProject();
    const mixed = selectSceneRows(p.versions[0].rows, p.scenes, ['s1', 's2', 's3', 's4', 'missing']);
    expect(mixed.sceneIds).toEqual(['s1', 's2', 's3']);
    expect(mixed.hidden.find(bucket => bucket.reason === 'In the Boneyard')?.sceneIds).toEqual(['s4']);
    expect(mixed.hidden.find(bucket => bucket.reason === 'No longer in the project')?.sceneIds).toEqual(['missing']);

    // Clipboard rows and held rows are hidden, not guessed.
    const rows = p.versions[0].rows.map(row => row.id === 'r2' ? { ...row, containerId: -1 } : row);
    const blocked = selectSceneRows(rows, p.scenes, ['s1', 's2', 's3'], { heldRowIds: new Set(['r1']) });
    expect(blocked.sceneIds).toEqual(['s3']);
    expect(blocked.hidden.find(bucket => bucket.reason === 'On the clipboard')?.sceneIds).toEqual(['s2']);
    expect(blocked.hidden.find(bucket => bucket.reason === 'Held by another edit')?.sceneIds).toEqual(['s1']);

    // Hidden by active filter.
    const filtered = selectSceneRows(p.versions[0].rows, p.scenes, ['s1', 's2'], { filterSceneIds: ['s1'] });
    expect(filtered.sceneIds).toEqual(['s1']);
    expect(filtered.hidden[0].reason).toBe('Hidden by the active temporary filter');

    // In-flight edits refuse selection (no request, no dispatch).
    const inFlight = harness(p, { inFlight: true });
    inFlight.session.send('What scenes is cast 1 in?');
    const refused = inFlight.session.send('Select those scenes');
    expect(refused.kind).toBe('unavailable');
    expect(refused.text).toContain('edit is still being typed');
    expect(getVioletWorkspaceSnapshot().pendingSelection).toBeNull();

    // Stale membership after the query: delete s2 before selecting.
    const stale = harness(p);
    stale.session.send('What scenes is cast 1 in?');
    stale.setProject({ ...p, scenes: p.scenes.filter(scene => scene.id !== 's2') });
    const partial = stale.session.send('Select those scenes');
    expect(partial.kind).toBe('answer');
    expect(partial.text).toContain('1 of 2 matching scene');
    expect(partial.details?.join(' ')).toContain('No longer in the project');
    expect(getVioletWorkspaceSnapshot().pendingSelection?.sceneIds).toEqual(['s1']);

    // No recent scene result.
    const none = harness(p).session.send('Select those scenes');
    expect(none.kind).toBe('unavailable');
    expect(none.text).toContain('Ask for scenes first');
  });

  it('opens that day through allow-listed navigation without writes', () => {
    const p = makeProject();
    const h = harness(p);
    const call = h.session.send("What's Day 2's call?");
    expect(call.kind).toBe('answer');
    const open = h.session.send('Open that day');
    expect(open.kind).toBe('answer');
    expect(open.text).toContain('Opening Day 2');
    expect(open.navigation?.place).toMatchObject({ tab: 'production', sub: 'days', mode: 'manager' });
    expect(h.navigate).toHaveBeenCalledWith(expect.objectContaining({ tab: 'production', sub: 'days', mode: 'manager', daySection: 2 }));
    const openByNumber = h.session.send('Open Day 1');
    expect(openByNumber.text).toContain('Opening Day 1');
    expect(h.navigate).toHaveBeenLastCalledWith(expect.objectContaining({ tab: 'production', sub: 'days', mode: 'manager', daySection: 1 }));
    const missing = h.session.send('Open 2026-12-30');
    expect(missing.kind).toBe('answer');
    expect(missing.text).toContain('No shoot is scheduled');
    expect(h.dispatchCount).toBe(0);
  });

  it('filters selected scenes from the live selection, reports mount acks and prunes hidden selection', () => {
    const p = makeProject();
    setVioletSelection({ sceneIds: ['s3'] }, 'schedule');
    const h = harness(p);
    h.session.send('What scenes is cast 1 in?');
    const filtered = h.session.send('Filter schedule to the selected scenes');
    expect(filtered.kind).toBe('answer');
    expect(getVioletWorkspaceSnapshot().filter?.sceneIds).toEqual(['s3']);
    expect(getVioletWorkspaceSnapshot().filter?.label).toBe('selected scenes');
    resetVioletWorkspace();
    clearVioletSelection();

    const h2 = harness(makeProject());
    h2.session.send('What scenes is cast 1 in?');
    h2.session.send('Select those scenes');
    const pending = getVioletWorkspaceSnapshot().pendingSelection!;
    const ack = acknowledgeVioletSceneSelection(pending.id, ['s1'], [{
      reason: 'Held by another edit', sceneIds: ['s2'], labels: ['Scene 2. ROOF'],
    }]);
    expect(ack?.hidden).toHaveLength(1);
    const first = h2.session.syncWorkspaceAck();
    expect(first?.kind).toBe('answer');
    expect(first?.text).toContain('1 of 2');
    expect(first?.card?.kind === 'checklist' && first.card.items.some(item => item.ok === false)).toBe(true);
    expect(h2.session.syncWorkspaceAck()).toBeNull();

    resetVioletWorkspace();
    h2.session.send('What scenes is cast 1 in?');
    h2.session.send('Select those scenes');
    const second = getVioletWorkspaceSnapshot().pendingSelection!;
    acknowledgeVioletSceneSelection(second.id, [], [{
      reason: 'An edit is still being typed', sceneIds: ['s1', 's2'], labels: ['Scene 1. STAGE', 'Scene 2. ROOF'],
    }]);
    const refused = h2.session.syncWorkspaceAck();
    expect(refused?.kind).toBe('unavailable');
    expect(refused?.text).toContain('could not select');

    const rows = makeProject().versions[0].rows;
    const selection = new Set(['r1', 'r2', 'r3']);
    const pruned = pruneSelectedRowIdsForFilter(rows, selection, ['s1']);
    expect([...pruned]).toEqual(['r1']);
    expect(pruneSelectedRowIdsForFilter(rows, pruned, ['s1'])).toBe(pruned);
  });
});

describe('Violet — reviewed scheduling and Day Manager actions (RM-504)', () => {
  it('previews, applies and verifies selected-scene moves with one undo entry', () => {
    const p = makeProject();
    setVioletSelection({ sceneIds: ['s1', 's2'] }, 'schedule');
    const h = harness(p);
    const preview = h.session.send('Move selected scenes to Day 2');
    expect(preview.kind).toBe('preview');
    expect(preview.card?.kind).toBe('review');
    if (preview.card?.kind === 'review') {
      expect(preview.card.changes).toHaveLength(2);
      expect(preview.card.changes.map(change => change.label)).toEqual(['Scene 1. STAGE', 'Scene 2. ROOF']);
      expect(preview.card.actions?.map(action => action.label)).toEqual(['Apply change', 'Cancel']);
    }
    expect(h.dispatchCount).toBe(0);
    expect(preview.details?.join(' ')).toContain('Calls:');
    expect(preview.details?.join(' ')).toContain('wrap 10:00 AM → 8:00 AM');
    expect(preview.details?.join(' ')).toContain('wrap 8:30 AM → 10:30 AM');
    expect(snapshotSchedule(h.project).days[1].scenes.map(entry => entry.scene.id)).toEqual(['s3']);

    const applied = h.session.send('yes');
    expect(applied.kind).toBe('outcome');
    expect(applied.text).toContain('2 selected scenes moved');
    expect(h.dispatchCount).toBe(1);
    expect(h.pastLength).toBe(1);
    const snap = snapshotSchedule(h.project);
    expect(snap.days[0].scenes.map(entry => entry.scene.id)).toEqual([]);
    expect(snap.days[1].scenes.map(entry => entry.scene.id)).toEqual(['s3', 's1', 's2']);
  });

  it('rejects stale, held, in-flight, shared and invalid selected moves without writes', () => {
    const p = makeProject();
    setVioletSelection({ sceneIds: ['s1', 's2'] }, 'schedule');
    const held = new Set(['r1']);
    const heldH = harness(p, { held });
    const heldPreview = heldH.session.send('Move selected scenes to Day 2');
    expect(heldPreview.kind).toBe('unavailable');
    expect(heldPreview.details?.join(' ')).toContain('held');
    expect(heldH.dispatchCount).toBe(0);

    const inFlight = harness(p, { inFlight: true }).session.send('Move selected scenes to Day 2');
    expect(inFlight.kind).toBe('unavailable');
    expect(inFlight.text).toContain('edit is still being typed');

    const shared = harness(p, { scope: { shared: true } }).session.send('Move selected scenes to Day 2');
    expect(shared.kind).toBe('unavailable');
    expect(shared.text).toContain('Shared-project edits stay disabled');

    const readOnly = harness(p, { scope: { readOnly: true } }).session.send('Move selected scenes to Day 2');
    expect(readOnly.kind).toBe('unavailable');
    expect(readOnly.text).toContain('read-only');

    const h = harness(p);
    const preview = h.session.send('Move selected scenes to Day 2');
    expect(preview.kind).toBe('preview');
    const changed: Project = {
      ...p,
      versions: p.versions.map(version => ({
        ...version,
        rows: version.rows.map(row => row.id === 'r1' ? { ...row, order: 2.5 } : row),
      })),
    };
    h.setProject(changed);
    const stale = h.session.send('yes');
    expect(stale.kind).toBe('unavailable');
    expect(stale.text).toContain('project changed after that preview');
    expect(h.dispatchCount).toBe(0);

    clearVioletSelection();
    const none = harness(p).session.send('Move selected scenes to Day 2');
    expect(none.kind).toBe('unavailable');
    expect(none.text).toContain('No scenes are selected');
    setVioletSelection({ sceneIds: ['s4'] }, 'schedule');
    const boneyard = harness(p).session.send('Move selected scenes to Day 2');
    expect(boneyard.kind).toBe('unavailable');
    expect(boneyard.details?.join(' ')).toContain('not on the stripboard');
  });

  it('previews and applies day notes, breaks and scene durations', () => {
    const p = makeProject();
    const h = harness(p);
    const note = h.session.send('Add a note to Day 2: Check permits');
    expect(note.kind).toBe('preview');
    expect(note.card?.kind === 'review' && note.card.changes[0].value).toBe('Check permits');
    expect(findDay(snapshotSchedule(h.project), '2026-12-22')?.notes).toHaveLength(0);
    const appliedNote = h.session.send('yes');
    expect(appliedNote.kind).toBe('outcome');
    expect(appliedNote.text).toContain('Added the note');
    expect(findDay(snapshotSchedule(h.project), '2026-12-22')?.notes.map(n => n.text)).toEqual(['Check permits']);
    expect(h.pastLength).toBe(1);

    const brk = h.session.send('Add a 30 minute break to Day 2');
    expect(brk.kind).toBe('preview');
    expect(brk.details?.join(' ')).toContain('Day wrap: 8:30 AM → 9:00 AM');
    const appliedBreak = h.session.send('yes');
    expect(appliedBreak.kind).toBe('outcome');
    const afterBreak = findDay(snapshotSchedule(h.project), '2026-12-22')!;
    expect(afterBreak.breaks.some(item => item.label === 'BREAK' && item.duration === 30)).toBe(true);
    expect(afterBreak.wrap).toBe('09:00');

    const lunch = h.session.send('Add a 45 min lunch break to Day 1');
    expect(lunch.kind).toBe('preview');
    expect(lunch.card?.kind === 'review' && lunch.card.changes[0].value).toBe('LUNCH · 45m');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(findDay(snapshotSchedule(h.project), '2026-12-21')?.breaks.some(item => item.label === 'LUNCH' && item.duration === 45)).toBe(true);

    const badBreak = h.session.send('Add a break to Day 2');
    expect(badBreak.kind).toBe('invalid');
    expect(badBreak.text).toContain('break duration');

    const dur = h.session.send('Set scene 3 duration to 90 minutes');
    expect(dur.kind).toBe('preview');
    expect(dur.card?.kind === 'review' && dur.card.changes[0].before === '1h').toBe(true);
    expect(dur.card?.kind === 'review' && dur.card.changes[0].value === '1h 30m').toBe(true);
    expect(h.session.send('yes').kind).toBe('outcome');
    const snap = snapshotSchedule(h.project);
    expect(h.project.versions[0].rows.find(row => row.id === 'r3')?.estimatedDuration).toBe(90);
    expect(findDay(snap, '2026-12-22')?.wrap).toBe('09:30');
    expect(h.dispatchCount).toBe(4);
    expect(h.pastLength).toBe(4);
  });

  it('warns when a duration change introduces a rule conflict', () => {
    const p = makeProject();
    p.rules = [{ id: 'rule-hours', type: 'MAX_HOURS', castId: '1', maxHours: 2.5 }];
    const h = harness(p);
    expect(snapshotSchedule(p).days[0].violations).toHaveLength(0);
    const preview = h.session.send('Set scene 1 duration to 120 minutes');
    expect(preview.kind).toBe('preview');
    expect(preview.card?.kind === 'review' ? preview.card.warnings?.join(' ') : '').toContain('Can only work 2.5h');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect((snapshotSchedule(h.project).days[0].violations || []).map(item => item.message).join(' ')).toContain('Can only work 2.5h');
  });

  it('routes unsupported day swaps, day types and crew copies to their owning editors', () => {
    const p = makeProject();
    const h = harness(p);
    const swap = h.session.send('Swap Day 1 and Day 2');
    expect(swap.kind).toBe('unavailable');
    expect(swap.text).toContain('Nothing was changed');
    expect(swap.text).toContain('Calendar');
    expect(swap.card?.kind === 'record' && swap.card.actions?.[0].label).toBe('Open Calendar');
    const swapAction = swap.card?.kind === 'record' ? swap.card.actions?.[0] : undefined;
    if (swapAction) h.session.act(swapAction.id);
    expect(h.navigate).toHaveBeenCalledWith({ tab: 'calendar', sub: 'calendar' });

    const type = h.session.send('Mark Day 2 as holiday');
    expect(type.kind).toBe('unavailable');
    expect(type.text).toContain('Calendar');
    const copy = h.session.send('Copy crew from Day 1 to Day 2');
    expect(copy.kind).toBe('unavailable');
    expect(copy.text).toContain('Day Manager');
    expect(copy.card?.kind === 'record' && copy.card.actions?.[0].label).toBe('Open Day Manager');
    const shift = h.session.send('Shift Day 2 to Day 3');
    expect(shift.kind).toBe('unavailable');
    expect(shift.text).toContain('Nothing was changed');
    expect(h.dispatchCount).toBe(0);
  });
});

describe('Violet — drafts, handoffs and cleanup checks (RM-505)', () => {
  it('previews, validates, cancels and applies crew role drafts with guards', () => {
    const p = makeProject();
    const h = harness(p);
    const beforeCount = (p.crewRoles || []).length;
    const draft = h.session.send('Create crew role Night Gaffer in Grip & Electric');
    expect(draft.kind).toBe('preview');
    expect(draft.card?.kind).toBe('review');
    expect(draft.text).toContain('Night Gaffer');
    expect((h.project.crewRoles || []).length).toBe(beforeCount);
    expect(h.dispatchCount).toBe(0);
    const applied = h.session.send('yes');
    expect(applied.kind).toBe('outcome');
    expect(applied.text).toContain('“Night Gaffer” was created');
    expect(h.dispatchCount).toBe(1);
    expect(h.pastLength).toBe(1);
    const created = (h.project.crewRoles || []).find(role => role.key === 'nightgaffer');
    expect(created).toMatchObject({ key: 'nightgaffer', label: 'Night Gaffer', department: 'Grip & Electric' });

    const duplicate = h.session.send('Create crew role Night Gaffer');
    expect(duplicate.kind).toBe('unavailable');
    expect(duplicate.text).toContain('already exists');
    expect(duplicate.text).toContain('Nothing was changed');
    const builtin = h.session.send('Create crew role Director');
    expect(builtin.kind).toBe('unavailable');
    expect(builtin.text).toContain('already exists');
    const badDept = h.session.send('Create crew role Best Boy in Nowhere');
    expect(badDept.kind).toBe('unavailable');
    expect(badDept.text).toContain('not a known crew department');
    expect(badDept.details?.join(' ')).toContain('Grip & Electric');

    const cancelHarness = harness(makeProject());
    const preview = cancelHarness.session.send('Create crew role Night Gaffer');
    expect(preview.kind).toBe('preview');
    const cancelled = cancelHarness.session.send('no');
    expect(cancelled.kind).toBe('outcome');
    expect(cancelled.text).toContain('Cancelled');
    expect(cancelHarness.dispatchCount).toBe(0);

    for (const scope of [{ shared: true }, { readOnly: true }, { canEdit: false }]) {
      const blocked = harness(makeProject(), { scope });
      const handoff = blocked.session.send('Create crew role Night Gaffer');
      expect(handoff.kind).toBe('answer');
      expect(handoff.card?.kind).toBe('record');
      expect(handoff.card?.kind === 'record' && handoff.card.actions?.[0].label).toBe('Open Crew Manager');
      expect(blocked.dispatchCount).toBe(0);
    }
    const inFlight = harness(makeProject(), { inFlight: true }).session.send('Create crew role Night Gaffer');
    expect(inFlight.kind).toBe('unavailable');
    expect(inFlight.text).toContain('edit is still being typed');

    // Stale preview: add the role elsewhere before confirming.
    const staleHarness = harness(makeProject());
    expect(staleHarness.session.send('Create crew role Night Gaffer').kind).toBe('preview');
    const raced = staleHarness.project;
    staleHarness.setProject({
      ...raced,
      crewRoles: [...(raced.crewRoles || []), { key: 'nightgaffer', label: 'Night Gaffer' }],
    });
    const stale = staleHarness.session.send('yes');
    expect(stale.kind).toBe('unavailable');
    expect(stale.text).toContain('already exists');
    expect(staleHarness.dispatchCount).toBe(0);
  });

  it('edits and applies booking, link, rule, location and announcement drafts with verification', () => {
    const p = makeProject();
    p.castMembers[0].rate = '£600/day';
    p.castMembers[0].per = 'Day';
    p.breakdownElements = { props: [{ id: 'GUN', name: 'GUN', boardId: '1' }, { id: 'HAT', name: 'HAT', boardId: '2' }] } as never;
    p.scenes = p.scenes.map(scene => scene.id === 's1' ? { ...scene, props: 'GUN' } : scene);
    const h = harness(p);
    const lastReply = () => h.session.getHistory().at(-1)!.reply;

    const review = h.session.send('Review links for cast 1');
    expect(review.kind).toBe('answer');
    expect(review.card?.kind).toBe('record');
    expect(review.card?.title).toContain('Linked-element review');
    expect(review.card?.kind === 'record' && review.card.actions?.[0].label).toBe('Open Element Manager');

    const linkDraft = h.session.send('Prepare a link from cast 1 to prop 1');
    expect(linkDraft.kind).toBe('preview');
    expect(linkDraft.card?.kind).toBe('review');
    expect(linkDraft.card?.kind === 'review' && linkDraft.card.status).toBe('Draft');
    expect(linkDraft.card?.kind === 'review' && linkDraft.card.table?.columns.some(column => column.key === 'anchor' && column.editor === 'text')).toBe(true);
    expect(linkDraft.card?.warnings?.join(' ')).toContain('propagate scene elements');
    expect(h.dispatchCount).toBe(0);
    const draftMessageId = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(draftMessageId, [{ rowId: 'form', key: 'linked', value: 'prop 999' }])).toBe(true);
    const invalid = lastReply();
    expect(invalid.card?.kind === 'review' && invalid.card.table?.rows[0].errors?.linked).toContain('No Props matches');
    expect(invalid.card?.kind === 'review' && invalid.card.actions?.find(action => action.label === 'Review change')?.disabledReason).toBeTruthy();
    expect(h.session.editDraft(draftMessageId, [{ rowId: 'form', key: 'linked', value: 'prop 1' }])).toBe(true);
    const fixed = lastReply();
    expect(fixed.card?.kind === 'review' && fixed.card.table?.rows[0].errors).toBeUndefined();
    const reviewAction = fixed.card?.kind === 'review' ? fixed.card.actions?.find(action => action.label === 'Review change') : undefined;
    expect(h.session.act(reviewAction!.id).kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect((h.project.links || []).some(link => link.anchorCategory === 'cast' && link.anchorValue === '1' && link.linkedCategory === 'props' && link.linkedValue === 'GUN')).toBe(true);
    expect(h.dispatchCount).toBe(1);
    expect(h.pastLength).toBe(1);

    const booking = h.session.send('Prepare booking terms for cast 1 at £500/day');
    expect(booking.kind).toBe('preview');
    expect(booking.card?.kind === 'review' && booking.card.table?.rows[0].cells.rate).toBe('£500');
    expect(booking.card?.warnings?.join(' ')).toContain('pay rates and daily reports');
    const bookingId = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(bookingId, [{ rowId: 'form', key: 'rate', value: '£550' }])).toBe(true);
    const bookingAction = lastReply().card?.kind === 'review' ? lastReply().card.actions?.find(action => action.label === 'Review change') : undefined;
    expect(h.session.act(bookingAction!.id).kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(h.project.castMembers[0].rate).toBe('£550');
    expect(h.project.castMembers[0].per).toBe('Day');

    const bookingProp = h.session.send('Prepare booking terms for prop 1');
    expect(bookingProp.kind).toBe('unavailable');
    expect(bookingProp.text).toContain('Booking terms apply to cast members');

    const rule = h.session.send('Prepare an availability rule for cast 1 on Day 2');
    expect(rule.kind).toBe('preview');
    const ruleId = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(ruleId, [{ rowId: 'form', key: 'date', value: 'Day 1' }])).toBe(true);
    const afterRuleEdit = lastReply();
    expect(afterRuleEdit.card?.kind === 'review' && afterRuleEdit.card.table?.rows[0].cells.date).toBe('Day 1');
    const ruleAction = lastReply().card?.kind === 'review' ? lastReply().card.actions?.find(action => action.label === 'Review change') : undefined;
    expect(h.session.act(ruleAction!.id).kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect((h.project.rules || []).some(item => item.type === 'DATE_RESTRICTION' && item.castId === '1' && item.dates.includes('2026-12-21'))).toBe(true);
    const dupRule = h.session.send('Prepare an availability rule for cast 1 on Day 1');
    expect(dupRule.kind).toBe('unavailable');
    expect(dupRule.text).toContain('already has an availability rule');
    const ruleProp = h.session.send('Prepare an availability rule for prop 1 on Day 2');
    expect(ruleProp.kind).toBe('unavailable');
    expect(ruleProp.text).toContain('Availability rules target cast members');
    const badRuleDate = h.session.send('Prepare an availability rule for cast 1 on 2026-02-31');
    expect(badRuleDate.kind).toBe('invalid');

    const locDraft = h.session.send('Prepare a location draft for Day 2: STAGE A');
    expect(locDraft.kind).toBe('preview');
    expect(locDraft.card?.kind === 'review' && locDraft.card.table?.rows[0].cells.location).toBe('STAGE A');
    const locAction = locDraft.card?.kind === 'review' ? locDraft.card.actions?.find(action => action.label === 'Review change') : undefined;
    expect(h.session.act(locAction!.id).kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(findDay(snapshotSchedule(h.project), '2026-12-22')?.masterLocation?.name).toBe('STAGE A');
    expect(findDay(snapshotSchedule(h.project), '2026-12-22')?.meta.locationIds).toContain('loc-stage');

    const announce = h.session.send('Prepare an announcement for Day 2: Lunch at 13:00');
    expect(announce.kind).toBe('preview');
    const announceId = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(announceId, [{ rowId: 'form', key: 'text', value: 'Lunch at 13:30' }])).toBe(true);
    const announceAction = lastReply().card?.kind === 'review' ? lastReply().card.actions?.find(action => action.label === 'Review change') : undefined;
    expect(h.session.act(announceAction!.id).kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(findDay(snapshotSchedule(h.project), '2026-12-22')?.meta.note).toBe('Lunch at 13:30');

    const readOnly = harness(p, { scope: { readOnly: true } });
    const readOnlyDraft = readOnly.session.send('Prepare booking terms for cast 1 at £500/day');
    expect(readOnlyDraft.kind).toBe('preview');
    expect(readOnlyDraft.card?.kind === 'review' && readOnlyDraft.card.actions?.find(action => action.label === 'Review change')?.disabledReason).toContain('read-only');
    expect(readOnlyDraft.card?.actions?.some(action => action.label === 'Open Element Manager')).toBe(true);
    expect(readOnly.dispatchCount).toBe(0);
  });

  it('creates cast and role-assignment drafts and scene-element handoffs', () => {
    const p = makeProject();
    p.crew = { keyGrip: [{ id: 'p1', name: 'SAM', phone: '555' }] } as never;
    const h = harness(p);
    const lastReply = () => h.session.getHistory().at(-1)!.reply;

    const cast = h.session.send('Create cast member MARY at £300/day');
    expect(cast.kind).toBe('preview');
    expect(cast.card?.kind === 'review' && cast.card.table?.rows[0].cells.name).toBe('MARY');
    expect(cast.card?.kind === 'review' && cast.card.table?.rows[0].cells.rate).toBe('£300');
    const castId = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(castId, [{ rowId: 'form', key: 'name', value: 'RUTH' }])).toBe(true);
    const castAction = lastReply().card?.kind === 'review' ? lastReply().card.actions?.find(action => action.label === 'Review change') : undefined;
    expect(h.session.act(castAction!.id).kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect((h.project.castMembers || []).find(member => member.name === 'RUTH')).toMatchObject({ id: '3', rate: '£300', per: 'Day' });
    const duplicateCast = h.session.send('Create cast member RUTH');
    expect(duplicateCast.kind).toBe('unavailable');
    expect(duplicateCast.text).toContain('already exists');

    const assignment = h.session.send('Assign SAM to role Gaffer');
    expect(assignment.kind).toBe('preview');
    expect(assignment.card?.kind === 'review' && assignment.card.table?.rows[0].cells.person).toBe('SAM');
    const assignAction = assignment.card?.kind === 'review' ? assignment.card.actions?.find(action => action.label === 'Review change') : undefined;
    expect(h.session.act(assignAction!.id).kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(h.project.crew.gaffer?.some(person => person.id === 'p1' && person.phone === '555')).toBe(true);
    expect(h.project.crew.keyGrip?.some(person => person.id === 'p1')).toBe(false);

    const sceneDraft = h.session.send('Prepare scene 2 props: GUN, HAT');
    expect(sceneDraft.kind).toBe('preview');
    expect(sceneDraft.card?.kind).toBe('review');
    const sceneCard = sceneDraft.card;
    expect(sceneCard?.kind === 'review' && sceneCard.actions?.some(action => action.label === 'Review change')).toBe(false);
    expect(sceneCard?.kind === 'review' && sceneCard.table?.rows[0].cells.category).toBe('props');
    const sceneMsg = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(sceneMsg, [{ rowId: 'form', key: 'value', value: 'GUN, HAT, WHIP' }])).toBe(true);
    const openSheet = lastReply().card?.kind === 'review' ? lastReply().card.actions?.find(action => action.label === 'Open Scene Sheet') : undefined;
    expect(openSheet).toBeTruthy();
    expect(h.session.act(openSheet!.id).text).toContain('Opening');
    expect(h.navigate).toHaveBeenCalledWith({ tab: 'breakdown', sub: 'sheet', sceneId: 's2' });
    expect(h.project.scenes.find(scene => scene.id === 's2')?.props || '').toBe('');
    expect(h.dispatchCount).toBe(2);
  });

  it('reports duplicate identities and unused elements read-only with an editor handoff', () => {
    const p = makeProject();
    p.castMembers.push({ id: '3', name: 'MARA' }, { id: '4', name: 'LONELY' });
    p.breakdownElements = {
      props: [
        { id: 'GUN', name: 'GUN', boardId: '1' },
        { id: 'HAT', name: 'HAT', boardId: '2' },
        { id: 'HAT2', name: 'HAT', boardId: '3' },
        { id: 'WAND', name: 'WAND', boardId: '4' },
      ],
    } as never;
    p.scenes = p.scenes.map(scene => scene.id === 's1' ? { ...scene, props: 'GUN' } : scene);
    p.budget.versions[0].lines = [
      { id: 'b1', accountId: 'acc', description: 'Cast fee', qty: 1, unit: 'day', rateCents: 1000, multiplier: 1, sort: 0, source: { kind: 'cast', castId: '4' } },
      { id: 'b2', accountId: 'acc', description: 'Wand', qty: 1, unit: 'ea', rateCents: 1000, multiplier: 1, sort: 1, source: { kind: 'element', category: 'props', key: 'WAND' } },
    ] as never;
    const h = harness(p);

    const duplicates = h.session.send('Find duplicate elements');
    expect(duplicates.kind).toBe('answer');
    expect(duplicates.card?.kind).toBe('collection');
    if (duplicates.card?.kind === 'collection') {
      const castRow = duplicates.card.table.rows.find(row => row.cells.kind === 'Duplicate name' && row.cells.category === 'Cast');
      expect(castRow?.cells.target).toBe('mara');
      expect(castRow?.cells.detail).toContain('MARA');
      const propRow = duplicates.card.table.rows.find(row => row.cells.kind === 'Duplicate name' && row.cells.category === 'Props');
      expect(propRow?.cells.target).toBe('hat');
    }
    expect(duplicates.card?.notes?.join(' ')).toContain('Read-only');

    const unused = h.session.send('Find unused elements');
    expect(unused.kind).toBe('answer');
    expect(unused.card?.kind).toBe('collection');
    if (unused.card?.kind === 'collection') {
      expect(unused.card.table.rows.some(row => row.cells.target === '2. HAT')).toBe(true);
      expect(unused.card.table.rows.some(row => row.cells.target === '1. GUN')).toBe(false);
      expect(unused.card.table.rows.some(row => row.cells.target === '1. MARA')).toBe(false);
      expect(unused.card.table.rows.some(row => row.cells.target === '4. WAND')).toBe(false);
      expect(unused.card.table.rows.some(row => row.cells.target.includes('LONELY'))).toBe(false);
      expect(unused.card.actions?.[0].label).toBe('Open Element Manager');
    }
    const action = unused.card?.kind === 'collection' ? unused.card.actions?.[0] : undefined;
    if (action) h.session.act(action.id);
    expect(h.navigate).toHaveBeenCalledWith({ tab: 'breakdown', sub: 'elements' });
    expect(h.dispatchCount).toBe(0);
  });
});
