import { describe, expect, it, vi } from 'vitest';
import type { Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import { templateBudget } from '../budget/templates';
import { makeBudgetLine } from '../budget/model';
import { VioletSession, type VioletDeps } from '../violet/session';
import { snapshotSchedule } from '../violet/project';
import { violetAnnouncement, violetLabels } from '../violet/cards';
import type { VioletReply, VioletScope } from '../violet/types';

const NOW = new Date(2026, 11, 20, 12, 0, 0);

function projectWithDays(dayCount = 2): Project {
  const p = makeBlankProject('Violet Cards');
  p.calendarVersions[0].productionStart = '2026-12-21';
  const scenes = Array.from({ length: dayCount }, (_, i) => createBlankScene({
    id: `s${i}`, sceneNumber: String(i + 1), set: `SET ${i + 1}`, description: `Scene ${i + 1}.`,
  }));
  p.scenes = scenes;
  const pinned = p.versions[0].rows[0];
  p.versions[0].rows = [
    pinned,
    ...scenes.flatMap((scene, i) => [
      { id: `r${i}`, type: 'SCENE', containerId: 1, order: i * 2 + 1, sceneId: scene.id } as never,
      {
        id: `db${i}`, type: 'DAYBREAK', containerId: 1, order: i * 2 + 2,
        daybreakCallTime: i === 0 ? '08:00' : '07:30', daybreakLabel: 'DAYBREAK',
      } as never,
    ]),
  ];
  p.budget = templateBudget('blank', { currency: 'USD', currencySymbol: '$' });
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  p.budget.versions[0].lines = [makeBudgetLine({
    id: 'l1', accountId: 'a1', description: 'Camera', qty: 2, rateCents: 500000, multiplier: 1, unit: 'unit-each',
  })];
  return p;
}

function harness(project: Project) {
  let state = { past: [], present: project, future: [], _batchDepth: 0 } as never;
  const clock = { now: NOW };
  const scope: VioletScope = {
    key: 'project-cards:sched:cal:schedule', projectId: project.id, projectTitle: project.title,
    scheduleVersionId: project.activeVersionId, scheduleVersionName: project.versions[0].name,
    calendarVersionId: project.activeCalendarVersionId, calendarVersionName: project.calendarVersions[0].name,
    activeTab: 'schedule', now: NOW.getTime(), readOnly: false, canEdit: true, shared: false,
  };
  const navigate = vi.fn();
  let dispatchCount = 0;
  const deps: VioletDeps = {
    now: () => clock.now,
    getProject: () => (state as { present: Project }).present,
    getScope: () => scope,
    dispatch: action => { dispatchCount += 1; state = reducer(state as never, action) as never; },
    navigate,
  };
  const session = new VioletSession(deps);
  return {
    session, scope, clock, navigate,
    get project() { return (state as { present: Project }).present; },
    get dispatchCount() { return dispatchCount; },
    setProject(next: Project) { state = { ...(state as object), present: next } as never; },
  };
}

function lastReply(session: VioletSession): VioletReply {
  const history = session.getHistory();
  const violet = history.filter(message => message.role === 'violet');
  return violet[violet.length - 1].reply;
}

function replyById(session: VioletSession, id: string): VioletReply {
  return session.getHistory().find(message => message.id === id)!.reply;
}

describe('Violet cards — structured replies and scoped actions', () => {
  it('pages every shoot day and rejects superseded page actions', () => {
    const project = projectWithDays(30);
    expect(snapshotSchedule(project).days).toHaveLength(30);
    const h = harness(project);
    const first = h.session.send('How many shoot days do we have?');
    expect(first.card?.kind).toBe('collection');
    if (first.card?.kind !== 'collection') return;
    expect(first.card.table.total).toBe(30);
    expect(first.card.table.rows).toHaveLength(8);
    expect(first.card.table.previous).toBeUndefined();
    const next = first.card.table.next!;
    expect(next.id).toMatch(/^act-/);
    const seen = new Set(first.card.table.rows.map(row => row.id));
    const oldNext = next;
    let cursor = next;
    let guard = 0;
    while (cursor && guard++ < 10) {
      const page = h.session.act(cursor.id);
      expect(page.card?.kind).toBe('collection');
      if (page.card?.kind !== 'collection') return;
      page.card.table.rows.forEach(row => seen.add(row.id));
      if (!cursor.id.startsWith('act-')) break;
      cursor = page.card.table.next;
    }
    expect(seen.size).toBe(30);
    expect(h.session.act(oldNext.id).kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });

  it('renders zero, value, record, checklist and crew cards from canonical reads', () => {
    const empty = harness(makeBlankProject('Empty'));
    const zero = empty.session.send('How many shoot days do we have?');
    expect(zero.card?.kind).toBe('collection');
    if (zero.card?.kind === 'collection') {
      expect(zero.card.table.rows).toEqual([]);
      expect(zero.card.table.empty).toBe(violetLabels.empty);
    }

    const h = harness(projectWithDays(2));
    const calc = h.session.send("What's 15% of 25,000?");
    expect(calc.card).toMatchObject({ kind: 'value', display: '3,750', title: 'Calculation' });
    const call = h.session.send("What's tomorrow's call?");
    expect(call.card?.kind).toBe('record');
    if (call.card?.kind === 'record') {
      expect(call.card.facts.find(f => f.id === 'call')?.value).toBe('8:00 AM');
      const briefAction = call.card.actions?.find(a => a.label === violetLabels.brief);
      expect(briefAction).toBeTruthy();
      const brief = h.session.act(briefAction!.id);
      expect(brief.card?.kind).toBe('record');
      const freshOpen = brief.card?.actions?.find(a => a.label === violetLabels.day);
      expect(freshOpen).toBeTruthy();
      h.session.act(freshOpen!.id);
      expect(h.navigate).toHaveBeenCalledWith(expect.objectContaining({ tab: 'production', daySection: 1 }));
      expect(h.session.act(briefAction!.id).kind).toBe('unavailable');
    }
    const crew = h.session.send("Who's working tomorrow?");
    expect(crew.card?.kind).toBe('collection');
    if (crew.card?.kind === 'collection') expect(crew.card.table.empty).toContain('No crew or cast');
    const conflicts = h.session.send('Any conflicts this week?');
    expect(conflicts.card?.kind).toBe('checklist');
    expect(h.dispatchCount).toBe(0);
  });

  it('keeps selected choices in history and sanitises expired or replaced controls', () => {
    const h = harness(projectWithDays(2));
    const ask = h.session.send("Set Tuesday's day call to 7");
    expect(ask.kind).toBe('clarify');
    const choice = ask.choices![0];
    const preview = h.session.choose(choice.id);
    expect(preview.kind).toBe('preview');
    const history = h.session.getHistory();
    expect(history.some(m => m.role === 'user' && m.reply.text === choice.label)).toBe(true);
    const previewMessage = history[history.length - 1];
    const apply = previewMessage.reply.card?.actions?.find(a => a.label === violetLabels.apply);
    expect(apply?.id).toMatch(/^act-/);

    expect(h.session.send('hmm').proposalId).toBe(preview.proposalId);
    const clarify = lastReply(h.session);
    expect(clarify.proposalId).toBe(preview.proposalId);
    expect(clarify.card).toBeUndefined();
    const older = h.session.getHistory().find(m => m.id === previewMessage.id)!;
    expect(older.reply.card?.actions).toBeUndefined();
    if (older.reply.card?.kind === 'review') expect(older.reply.card.status).toBe(violetLabels.preview);
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(h.dispatchCount).toBe(1);
    expect(h.session.act(apply!.id).kind).toBe('unavailable');
  });

  it('invalidates a proposal on draft edits, validates fields and requires Review', () => {
    const h = harness(projectWithDays(2));
    const initial = h.session.send("Set tomorrow's day call to 07:00");
    expect(initial.kind).toBe('preview');
    const latestId = h.session.getHistory().at(-1)!.id;
    const before = h.session.getHistory().at(-1)!.reply;
    expect(before.card).toMatchObject({ kind: 'review', status: violetLabels.preview });
    if (before.card?.kind !== 'review') return;
    expect(before.card.table?.columns.find(c => c.key === 'call')?.editor).toBe('time');
    const oldApply = before.card.actions?.find(a => a.label === violetLabels.apply)!;

    // Protected / computed cells reject the whole operation and keep preview live.
    expect(h.session.editDraft(latestId, [{ rowId: 'call', key: 'day', value: 'Hacked' }])).toBe(false);
    expect(h.session.editDraft(latestId, [
      { rowId: 'call', key: 'call', value: '07:15' },
      { rowId: 'other', key: 'call', value: '07:15' },
    ])).toBe(false);
    expect(lastReply(h.session).proposalId).toBe(initial.proposalId);

    // Local edit invalidates preview; no dispatch or project write.
    expect(h.session.editDraft(latestId, [{ rowId: 'call', key: 'call', value: '07:15' }])).toBe(true);
    expect(h.dispatchCount).toBe(0);
    const draft = lastReply(h.session);
    expect(draft.proposalId).toBeUndefined();
    expect(draft.card).toMatchObject({ kind: 'review', status: violetLabels.draft });
    if (draft.card?.kind !== 'review') return;
    expect(draft.card.changes[0].value).toBe('7:15 AM');
    const review = draft.card.actions?.find(a => a.label === violetLabels.review);
    expect(review?.id).toMatch(/^act-/);
    expect(draft.card.actions?.some(a => a.id === oldApply.id)).toBe(false);

    // Invalid input stays local, disables Review and cannot apply via "yes".
    expect(h.session.editDraft(latestId, [{ rowId: 'call', key: 'call', value: '25:00' }])).toBe(true);
    const invalid = lastReply(h.session);
    expect(invalid.card?.kind).toBe('review');
    if (invalid.card?.kind === 'review') {
      expect(invalid.card.table?.rows[0].errors?.call).toBe(violetLabels.invalidTime);
      expect(invalid.card.warnings).toContain(violetLabels.invalidTime);
      expect(invalid.card.actions?.find(a => a.label === violetLabels.review)?.disabledReason).toBe(violetLabels.invalidTime);
    }
    expect(h.session.send('yes').kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
    expect(snapshotSchedule(h.project).days[0].callTime).toBe('08:00');
    // The draft keeps its controls after the informational refusal.
    const stillDraft = replyById(h.session, latestId);
    expect(stillDraft.card).toMatchObject({ kind: 'review', status: violetLabels.draft });
    expect(stillDraft.card?.actions?.some(a => a.label === violetLabels.review)).toBe(true);

    // Clear is an invalid edit too; a valid edit enables Review and rebuilds.
    expect(h.session.editDraft(latestId, [{ rowId: 'call', key: 'call', value: '' }])).toBe(true);
    expect((replyById(h.session, latestId).card as { warnings?: string[] }).warnings).toContain(violetLabels.invalidTime);
    expect(h.session.editDraft(latestId, [{ rowId: 'call', key: 'call', value: '07:20' }])).toBe(true);
    const freshDraft = replyById(h.session, latestId);
    const freshReview = freshDraft.card?.actions?.find(a => a.label === violetLabels.review)!;
    expect(freshReview.id).toBe(review!.id);
    const rebuilt = h.session.act(freshReview.id);
    expect(rebuilt.kind).toBe('preview');
    expect(rebuilt.proposalId).not.toBe(initial.proposalId);
    const rebuiltCard = rebuilt.card;
    if (rebuiltCard?.kind !== 'review') return;
    const apply = rebuiltCard.actions?.find(a => a.label === violetLabels.apply)!;
    const done = h.session.act(apply.id);
    expect(done.kind).toBe('outcome');
    expect(done.card).toMatchObject({ kind: 'review', status: violetLabels.applied });
    expect(h.dispatchCount).toBe(1);
    expect(snapshotSchedule(h.project).days[0].callTime).toBe('07:20');
    expect(h.session.act(oldApply.id).kind).toBe('unavailable');
  });

  it('rejects stale drafts after project changes and clears all controls on close/scope', () => {
    const h = harness(projectWithDays(2));
    h.session.send("Set tomorrow's day call to 07:00");
    const id = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(id, [{ rowId: 'call', key: 'call', value: '07:10' }])).toBe(true);
    const action = lastReply(h.session).card?.actions?.find(a => a.label === violetLabels.review)!;
    const changed: Project = {
      ...h.project,
      versions: h.project.versions.map(v => ({
        ...v,
        rows: v.rows.map((r, i) => i === 0 && r.type === 'DAYBREAK' ? { ...r, daybreakCallTime: '07:10' } : r),
      })),
    };
    h.setProject(changed);
    const stale = h.session.act(action.id);
    expect(stale.kind).toBe('unavailable');
    expect(stale.text).toContain('Nothing was changed');
    expect(h.dispatchCount).toBe(0);

    const hStale = harness(projectWithDays(2));
    hStale.session.send("Set tomorrow's day call to 07:00");
    const staleApply = lastReply(hStale.session).card?.actions?.find(a => a.label === violetLabels.apply)!;
    const moved = {
      ...hStale.project,
      versions: hStale.project.versions.map(v => ({
        ...v,
        rows: v.rows.map((r, i) => i === 0 && r.type === 'DAYBREAK' ? { ...r, daybreakCallTime: '06:45' } : r),
      })),
    };
    hStale.setProject(moved);
    expect(hStale.session.act(staleApply.id).kind).toBe('unavailable');
    expect(hStale.dispatchCount).toBe(0);

    const h2 = harness(projectWithDays(2));
    h2.session.send("Set tomorrow's day call to 07:00");
    const previewId = h2.session.getHistory().at(-1)!.id;
    const apply = lastReply(h2.session).card?.actions?.find(a => a.label === violetLabels.apply)!;
    h2.scope.key = 'project-cards:sched:cal:calendar';
    const afterScope = h2.session.getHistory().find(m => m.id === previewId)!;
    expect(afterScope.reply.card?.actions).toBeUndefined();
    if (afterScope.reply.card?.kind === 'review') expect(afterScope.reply.card.status).toBe(violetLabels.closed);
    expect(h2.session.act(apply.id).kind).toBe('unavailable');

    const h3 = harness(projectWithDays(2));
    h3.session.send("Set tomorrow's day call to 07:00");
    h3.session.editDraft(h3.session.getHistory().at(-1)!.id, [{ rowId: 'call', key: 'call', value: '07:10' }]);
    const cancel = lastReply(h3.session).card?.actions?.find(a => a.label === violetLabels.cancel)!;
    const cancelled = h3.session.act(cancel.id);
    expect(cancelled.kind).toBe('outcome');
    expect(h3.dispatchCount).toBe(0);
    expect(h3.session.act(cancel.id).kind).toBe('unavailable');

    // Expiry clears draft controls without changing project.
    const h4 = harness(projectWithDays(2));
    h4.session.send("Set tomorrow's day call to 07:10");
    const expireId = h4.session.getHistory().at(-1)!.id;
    h4.session.editDraft(expireId, [{ rowId: 'call', key: 'call', value: '07:20' }]);
    const review = lastReply(h4.session).card?.actions?.find(a => a.label === violetLabels.review)!;
    h4.clock.now = new Date(NOW.getTime() + 2 * 60 * 1000 + 1);
    const expiredReply = lastReply(h4.session);
    expect(expiredReply.card?.kind).toBe('review');
    if (expiredReply.card?.kind === 'review') expect(expiredReply.card.actions).toBeUndefined();
    expect(h4.session.act(review.id).kind).toBe('unavailable');
    expect(h4.dispatchCount).toBe(0);
  });

  it('shows scene-move previews as review cards with warnings before actions', () => {
    const h = harness(projectWithDays(2));
    const preview = h.session.send('Move scene 1 to Tuesday');
    expect(preview.kind).toBe('preview');
    expect(preview.card?.kind).toBe('review');
    if (preview.card?.kind !== 'review') return;
    expect(preview.card.actions?.map(a => a.label)).toEqual([violetLabels.apply, violetLabels.cancel]);
    expect(preview.card.changes[0].before).toContain('Monday');
    expect(preview.card.changes[0].value).toContain('Tuesday');
    expect(Array.isArray(preview.card.warnings || [])).toBe(true);
    expect(preview.details?.join(' ')).toContain('Monday');
    expect(violetAnnouncement(preview)).toContain('Tuesday');
  });

  it('keeps briefing content visible in card notes and warnings', () => {
    const project = projectWithDays(2);
    project.castMembers = [{ id: '1', name: 'MARA' }];
    project.scenes = project.scenes.map((scene, i) => i === 0 ? { ...scene, cast: '1' } : scene);
    project.rules = [{ id: 'rule-1', type: 'DATE_RESTRICTION', castId: '1', dates: ['2026-12-21'] }];
    const h = harness(project);
    const brief = h.session.send('Brief me on tomorrow');
    expect(brief.kind).toBe('answer');
    expect(brief.card?.kind).toBe('record');
    if (brief.card?.kind !== 'record') return;
    expect(brief.card.notes?.join(' ')).toContain('Scenes: Scene 1. SET 1');
    expect(brief.card.notes?.join(' ')).toContain('Cast: MARA');
    expect(brief.card.warnings?.join(' ')).toContain('MARA unavailable on this date');
    expect(violetAnnouncement(brief)).toContain('MARA unavailable on this date');
  });

  it('keeps the call-time consequence visible on day-call review cards', () => {
    const h = harness(projectWithDays(2));
    const preview = h.session.send("Set tomorrow's day call to 07:00");
    expect(preview.card?.kind).toBe('review');
    if (preview.card?.kind !== 'review') return;
    expect(preview.card.basis).toContain('Scene call times in this day follow the new start');
  });
});
