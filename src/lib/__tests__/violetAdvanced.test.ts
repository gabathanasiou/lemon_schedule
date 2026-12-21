import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import { templateBudget } from '../budget/templates';
import { computeBudget } from '../budget/calc';
import { makeBudgetAccount, makeBudgetCategory, makeBudgetLine } from '../budget/model';
import { formatMoneyExact } from '../violet/calculate';
import { VioletSession, type VioletDeps } from '../violet/session';
import { clearVioletSelection, getVioletSelection, setVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { dayHeading, displayTime, findDay, snapshotSchedule } from '../violet/project';
import { prepareCallSheetChecklist, prepareDepartmentReportDraft, validateReportDesign } from '../violet/reportDrafts';
import { buildDuplicateSchedulePlan, type DuplicateStep } from '../violet/duplicateSchedule';
import { sceneLabel } from '../a11yLabels';
import type { VioletScope } from '../violet/types';

const NOW = new Date(2026, 11, 20, 12, 0, 0);

function makeProject(): Project {
  const p = makeBlankProject('Violet Advanced');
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
  p.budget = templateBudget('blank', { currency: 'GBP', currencySymbol: '£' });
  return p;
}

function enableBudgetGlobal(project: Project): void {
  const category = makeBudgetCategory({ id: 'cat1', number: '1000', name: 'Test Category', group: 'atl', sort: 0 });
  const account = makeBudgetAccount({ id: 'acc1', categoryId: 'cat1', number: '1001', name: 'Contingency', sort: 0 });
  const line = makeBudgetLine({
    id: 'line1', accountId: 'acc1', description: 'Contingency line', kind: 'labor',
    qty: 1, unit: 'unit-day', rateCents: 10000, multiplier: 1,
    multiplierFormula: 'CONTINGENCY/10', sort: 0,
  });
  project.budget!.categories = [category];
  project.budget!.accounts = [account];
  project.budget!.versions[0].lines = [line];
  project.budget!.globals = [{ id: 'g1', symbol: 'CONTINGENCY', value: 10 }];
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
  const control = { failDispatch: false };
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
    dispatch: action => {
      dispatchCount += 1;
      if (control.failDispatch) throw new Error('Simulated write failure');
      state = reducer(state as never, action) as never;
    },
    navigate,
    getHeldRowIds: () => options.held,
    hasInFlightEdits: () => !!options.inFlight,
    getSelection: options.selection,
  };
  return {
    session: new VioletSession(deps), navigate, scope, control,
    get project() { return (state as { present: Project }).present; },
    get dispatchCount() { return dispatchCount; },
    get pastLength() { return ((state as unknown as { past?: unknown[] }).past || []).length; },
    setProject(next: Project) { state = { ...(state as object), present: next } as never; },
  };
}

function lastReply(h: ReturnType<typeof harness>) {
  return h.session.getHistory().at(-1)!.reply;
}

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — budget, call sheet and report drafts (RM-506)', () => {
  it('evaluates schedule-linked quantity/rate budgets with working, locks and missing dependencies', () => {
    const p = makeProject();
    const before = JSON.stringify(p);
    const h = harness(p);
    const reply = h.session.send('Prepare a budget draft for SHOOT_DAYS + 2 at £500/day');
    expect(reply.kind).toBe('answer');
    expect(reply.card?.kind).toBe('record');
    const facts = reply.card?.kind === 'record' ? Object.fromEntries(reply.card.facts.map(fact => [fact.id, fact.value])) : {};
    expect(facts.formula).toBe('SHOOT_DAYS + 2 = 4');
    expect(facts.quantity).toBe('4 Days');
    expect(facts.rate).toBe('£500.00 per Day');
    expect(facts.total).toBe('£2,000.00');
    const details = reply.details?.join('\n') || '';
    expect(details).toContain('SHOOT_DAYS = 2');
    expect(details).toContain('4 Days × £500.00 = £2,000.00');
    expect(reply.card?.kind === 'record' && reply.card.actions?.map(action => action.label)).toEqual(['Open Budget', 'Open Expenses']);
    const openBudget = reply.card?.kind === 'record' ? reply.card.actions?.[0] : undefined;
    if (openBudget) h.session.act(openBudget.id);
    expect(h.navigate).toHaveBeenCalledWith({ tab: 'budget', sub: 'budget' });
    expect(h.dispatchCount).toBe(0);
    expect(JSON.stringify(h.project)).toBe(before);

    const lockedProject = makeProject();
    lockedProject.budget!.versions[0].locked = true;
    const locked = harness(lockedProject).session.send('Prepare a budget draft for SHOOT_DAYS + 2 at £500/day');
    expect(locked.kind).toBe('answer');
    expect(locked.card?.warnings?.join(' ')).toContain('locked');
    expect(locked.card?.kind === 'record' && locked.card.facts.find(fact => fact.id === 'version')?.value).toContain('locked');

    const missing = h.session.send('Prepare a budget draft for SHOOT_DAYS + UNKNOWN_GLOBAL at £500/day');
    expect(missing.kind).toBe('unavailable');
    expect(missing.text).toContain('UNKNOWN_GLOBAL');
    expect(h.dispatchCount).toBe(0);

    const badUnit = h.session.send('Prepare a budget draft for SHOOT_DAYS + 2 at £500/smeg');
    expect(badUnit.kind).toBe('unavailable');
    expect(badUnit.text).toContain('Unknown rate unit');

    const converted = h.session.send('Prepare a budget draft for SHOOT_DAYS + 2 weeks at £50/hour');
    expect(converted.kind).toBe('answer');
    const convertedFacts = converted.card?.kind === 'record' ? Object.fromEntries(converted.card.facts.map(fact => [fact.id, fact.value])) : {};
    // SHOOT_DAYS = 2 days (20 Hours) + 2 weeks (100 Hours) = 120 Hours.
    expect(convertedFacts.quantity).toBe('120 Hours');
    expect(convertedFacts.total).toBe('£6,000.00');
    expect(converted.text).toContain('120 Hours × £50.00 per Hour = £6,000.00');
    expect(converted.text).not.toContain('4 Weeks ×');
    expect(h.dispatchCount).toBe(0);

    const fxProject = makeProject();
    const usd = fxProject.budget!.currencies.find(currency => currency.code === 'USD')!;
    usd.rateToBase = 1.25;
    const fxHarness = harness(fxProject);
    for (const rate of ['500 USD/day', '500 usd/day', '500 Usd/day']) {
      const fxReply = fxHarness.session.send(`Prepare a budget draft for SHOOT_DAYS + 2 at ${rate}`);
      expect(fxReply.kind).toBe('answer');
      const fxFacts = fxReply.card?.kind === 'record'
        ? Object.fromEntries(fxReply.card.facts.map(fact => [fact.id, fact.value]))
        : {};
      expect(fxFacts.total).toBe('$2,000.00');
      const fxWarnings = fxReply.card?.warnings?.join(' ') || '';
      expect(fxWarnings).toContain('USD → GBP at 1.25');
      expect(fxWarnings).toContain('£2,500.00');
    }
    const unknownCode = fxHarness.session.send('Prepare a budget draft for SHOOT_DAYS + 2 at 500 xyz/day');
    expect(unknownCode.kind).toBe('unavailable');
    expect(unknownCode.text).toContain('Currency XYZ is not in Library');

    const malformedGrouping = fxHarness.session.send('Prepare a budget draft for SHOOT_DAYS + 2 at £12,50/hour');
    expect(malformedGrouping.kind).toBe('unavailable');
    expect(malformedGrouping.text).toContain('commas only for thousands');

    const conflictingCurrency = fxHarness.session.send('Prepare a budget draft for SHOOT_DAYS + 2 at £500 USD/day');
    expect(conflictingCurrency.kind).toBe('unavailable');
    expect(conflictingCurrency.text).toContain('conflicting currency code');

    const matchingSymbolCode = fxHarness.session.send('Prepare a budget draft for SHOOT_DAYS + 2 at $500 USD/day');
    expect(matchingSymbolCode.kind).toBe('answer');
    const matchingFacts = matchingSymbolCode.card?.kind === 'record'
      ? Object.fromEntries(matchingSymbolCode.card.facts.map(fact => [fact.id, fact.value]))
      : {};
    expect(matchingFacts.total).toBe('$2,000.00');
    expect(matchingSymbolCode.card?.warnings?.join(' ')).toContain('£2,500.00');

    const validThousands = fxHarness.session.send('Prepare a budget draft for SHOOT_DAYS + 2 at £1,000/day');
    expect(validThousands.kind).toBe('answer');
    const thousandFacts = validThousands.card?.kind === 'record'
      ? Object.fromEntries(validThousands.card.facts.map(fact => [fact.id, fact.value]))
      : {};
    expect(thousandFacts.total).toBe('£4,000.00');
    expect(fxHarness.dispatchCount).toBe(0);
  });

  it('checks a day call sheet against the report registry and prepares a scoped department report', () => {
    const p = makeProject();
    p.crew = { cameraOperator: [{ id: 'p1', name: 'CAM OP' }] } as never;
    p.reportDesigns = p.reportDesigns || [];
    const before = JSON.stringify(p);
    const h = harness(p);
    const reply = h.session.send('Prepare a call sheet checklist for Day 2');
    expect(reply.kind).toBe('answer');
    expect(reply.card?.kind).toBe('checklist');
    const items = reply.card?.kind === 'checklist' ? Object.fromEntries(reply.card.items.map(item => [item.id, item])) : {};
    expect(items.design.ok).toBe(true);
    expect(items.design.detail).toContain('saved design');
    expect(items.registry.ok).toBe(true);
    expect(items.call.ok).toBe(true);
    expect(items.scenes.ok).toBe(true);
    expect(reply.card?.kind === 'checklist' && reply.card.actions?.map(action => action.label)).toEqual(['Open Call Sheet', 'Open Report Designer']);
    const openCallSheet = reply.card?.kind === 'checklist' ? reply.card.actions?.[0] : undefined;
    if (openCallSheet) h.session.act(openCallSheet.id);
    expect(h.navigate).toHaveBeenCalledWith({ tab: 'production', sub: 'days', mode: 'callsheet', daySection: 2 });
    expect(h.dispatchCount).toBe(0);

    const badDesign: Project = {
      ...p,
      reportDesigns: (p.reportDesigns || []).map(design => /call\s*sheet/i.test(design.name)
        ? {
            ...design,
            blocks: [...design.blocks, {
              id: 'bad-table', type: 'table', collection: 'scenes', columns: [{ id: 'bad-col', field: 'notAField', width: 100 }],
            } as never],
          }
        : design),
    };
    const badCheck = prepareCallSheetChecklist(badDesign, '2026-12-22');
    expect(badCheck.ok).toBe(true);
    if (badCheck.ok) {
      const registry = badCheck.result.items.find(item => item.id === 'registry');
      expect(registry?.ok).toBe(false);
      expect(registry?.detail).toContain('notAField');
    }

    const badTokenDesign: Project = {
      ...p,
      reportDesigns: (p.reportDesigns || []).map(design => /call\s*sheet/i.test(design.name)
        ? {
            ...design,
            blocks: [
              { id: 'bad-text', type: 'text', text: 'Hello {{bogusField}} and {{alsoNotReal}}' } as never,
              {
                id: 'bad-custom', type: 'table', custom: true, columns: [],
                customRows: [{ id: 'custom-row', cells: ['{{thirdUnknown}}'] }],
              } as never,
              ...design.blocks,
            ],
          }
        : design),
    };
    const badTokenCheck = prepareCallSheetChecklist(badTokenDesign, '2026-12-22');
    expect(badTokenCheck.ok).toBe(true);
    if (badTokenCheck.ok) {
      const registry = badTokenCheck.result.items.find(item => item.id === 'registry');
      expect(registry?.ok).toBe(false);
      expect(registry?.detail).toContain('bogusField');
      expect(registry?.detail).toContain('alsoNotReal');
      expect(registry?.detail).toContain('thirdUnknown');
    }

    const draft = prepareDepartmentReportDraft(p, 'Camera');
    expect(draft.ok).toBe(true);
    if (draft.ok) {
      const table = draft.result.design.blocks.find(block => block.type === 'table');
      expect(table?.collection).toBe('departments');
      expect(table?.itemFilter).toEqual({ field: 'deptLabel', values: ['Camera'] });
      expect(draft.result.fields.map(field => field.key)).toEqual(['deptLabel', 'deptPrecall', 'deptCall', 'deptCrewCount', 'deptCrew']);
      expect(draft.result.fields.every(field => field.scope === 'departments')).toBe(true);
      expect(validateReportDesign(p, draft.result.design).unknownFields).toEqual([]);
    }
    const reportReply = h.session.send('Prepare a department report draft for Camera');
    expect(reportReply.kind).toBe('answer');
    expect(reportReply.card?.kind).toBe('record');
    expect(reportReply.card?.kind === 'record' && reportReply.card.facts.find(fact => fact.id === 'scope')?.value).toBe('Only Camera (deptLabel filter)');
    expect(reportReply.card?.kind === 'record' && reportReply.card.actions?.map(action => action.label)).toEqual(['Open Report Designer', 'Open Reports']);
    const unknownDept = h.session.send('Prepare a department report draft for Nowhere');
    expect(unknownDept.kind).toBe('unavailable');
    expect(unknownDept.text).toContain('No department named');
    expect(h.dispatchCount).toBe(0);
    expect(JSON.stringify(h.project)).toBe(before);
  });
});

describe('Violet — isolated what-if simulations (RM-507)', () => {
  it('simulates selected moves and call changes read-only, then reviews a fresh live proposal', () => {
    const p = makeProject();
    setVioletSelection({ sceneIds: ['s1', 's2'] }, 'schedule');
    const h = harness(p);
    const before = JSON.stringify(p);
    const sim = h.session.send('What if we move selected scenes to Day 2?');
    expect(sim.kind).toBe('answer');
    expect(sim.card?.kind).toBe('collection');
    expect(h.dispatchCount).toBe(0);
    expect(h.navigate).not.toHaveBeenCalled();
    expect(JSON.stringify(h.project)).toBe(before);
    expect(sim.card?.notes?.join(' ')).toContain('Crew calls, budget quantities');
    expect(sim.card?.notes?.join(' ')).toContain('Simulation only');
    const rows = sim.card?.kind === 'collection'
      ? Object.fromEntries(sim.card.table.rows.map(row => [row.cells.area, row]))
      : {};
    const snapBefore = snapshotSchedule(p);
    const day1Heading = dayHeading(snapBefore.days[0]);
    const day2Heading = dayHeading(snapBefore.days[1]);
    expect(rows[`${day1Heading} · call`].cells.before).toBe(displayTime(snapBefore.days[0].callTime));
    expect(rows[`${day2Heading} · scenes`].cells.before).toBe(sceneLabel(snapBefore.days[1].scenes[0].scene!).replace(/^/, '') || 'None');
    expect(rows[`${day1Heading} · cast`].cells.before).toContain('MARA');
    const review = sim.card?.kind === 'collection' ? sim.card.actions?.find(action => action.label === 'Review move') : undefined;
    expect(review).toBeTruthy();
    const preview = h.session.act(review!.id);
    expect(preview.kind).toBe('preview');
    expect(h.dispatchCount).toBe(0);
    expect(JSON.stringify(h.project)).toBe(before);
    const applied = h.session.send('yes');
    expect(applied.kind).toBe('outcome');
    expect(h.dispatchCount).toBe(1);
    expect(h.pastLength).toBe(1);
    const snapAfter = snapshotSchedule(h.project);
    const afterDay1 = findDay(snapAfter, '2026-12-21')!;
    const afterDay2 = findDay(snapAfter, '2026-12-22')!;
    expect(rows[`${dayHeading(afterDay2)} · call`].cells.after).toBe(displayTime(afterDay2.callTime));
    expect(rows[`${dayHeading(afterDay2)} · wrap`].cells.after).toBe(afterDay2.wrap ? displayTime(afterDay2.wrap) : 'Missing');
    expect(rows[`${dayHeading(afterDay2)} · scenes`].cells.after).toBe(afterDay2.scenes.map(entry => sceneLabel(entry.scene!)).join('; '));
    expect(rows[`${dayHeading(afterDay2)} · cast`].cells.after).toContain('GEORGE');
    expect(rows[`${dayHeading(afterDay1)} · warnings`].cells.after).toBe(afterDay1.violations.length ? afterDay1.violations.map(v => v.message).join('; ') : 'None');

    const p2 = makeProject();
    const h2 = harness(p2);
    const callBefore = snapshotSchedule(p2).days[1].callTime;
    const callSim = h2.session.send('What if Day 2 call is 06:30?');
    expect(callSim.kind).toBe('answer');
    const callRows = callSim.card?.kind === 'collection'
      ? Object.fromEntries(callSim.card.table.rows.map(row => [row.cells.area, row]))
      : {};
    expect(callRows[`${day2Heading} · call`].cells.before).toBe(displayTime(callBefore));
    expect(callRows[`${day2Heading} · call`].cells.after).toBe('6:30 AM');
    expect(h2.dispatchCount).toBe(0);
    const callReview = callSim.card?.kind === 'collection' ? callSim.card.actions?.find(action => action.label === 'Review call change') : undefined;
    expect(h2.session.act(callReview!.id).kind).toBe('preview');
    expect(h2.session.send('yes').kind).toBe('outcome');
    expect(findDay(snapshotSchedule(h2.project), '2026-12-22')?.callTime).toBe('06:30');
    expect(h2.dispatchCount).toBe(1);
    expect(h2.pastLength).toBe(1);

    const ruleProject = makeProject();
    ruleProject.rules = [{ id: 'rule-date', type: 'DATE_RESTRICTION', castId: '1', dates: ['2026-12-22'] }];
    const ruleSim = harness(ruleProject).session.send('What if we move scene 1 to Day 2?');
    expect(ruleSim.kind).toBe('answer');
    const warningLines = (ruleSim.details || []).filter(line => line.startsWith('New warnings:'));
    expect(warningLines).toHaveLength(1);
    expect(warningLines[0]).toContain('unavailable on this date');
    expect(ruleSim.card?.warnings?.length).toBeGreaterThan(0);
  });

  it('uses stale source safety, read-only scopes and canonical budget-global recalculation', () => {
    const p = makeProject();
    const h = harness(p);
    const sim = h.session.send('What if we move scene 1 to Day 2?');
    expect(sim.kind).toBe('answer');
    const review = sim.card?.kind === 'collection' ? sim.card.actions?.find(action => action.label === 'Review move') : undefined;
    const stale = { ...p, scenes: p.scenes.filter(scene => scene.id !== 's1') };
    h.setProject(stale);
    const refused = h.session.act(review!.id);
    expect(refused.kind).toBe('unavailable');
    expect(refused.text).toContain('could not find scene 1');
    expect(h.dispatchCount).toBe(0);

    const shared = harness(p, { scope: { shared: true } });
    const sharedSim = shared.session.send('What if Day 2 call is 06:30?');
    expect(sharedSim.kind).toBe('answer');
    expect(sharedSim.card?.actions?.some(action => action.label.startsWith('Review')) || false).toBe(false);
    expect(sharedSim.card?.notes?.join(' ')).toContain('Shared-project edits stay disabled');
    expect(shared.dispatchCount).toBe(0);

    const readOnly = harness(p, { scope: { readOnly: true } });
    const readOnlySim = readOnly.session.send('What if Day 2 call is 06:30?');
    expect(readOnlySim.card?.actions?.some(action => action.label.startsWith('Review')) || false).toBe(false);
    expect(readOnlySim.card?.notes?.join(' ')).toContain('read-only');
    expect(readOnly.dispatchCount).toBe(0);

    const budgetProject = makeProject();
    enableBudgetGlobal(budgetProject);
    const budgetBefore = JSON.stringify(budgetProject);
    const bh = harness(budgetProject);
    const beforeModel = computeBudget(budgetProject)!;
    const budgetSim = bh.session.send('What if the CONTINGENCY global is 20?');
    expect(budgetSim.kind).toBe('answer');
    expect(budgetSim.card?.kind).toBe('collection');
    const rows = budgetSim.card?.kind === 'collection'
      ? Object.fromEntries(budgetSim.card.table.rows.map(row => [row.cells.area, row]))
      : {};
    expect(rows['Global CONTINGENCY'].cells.before).toBe('10');
    expect(rows['Global CONTINGENCY'].cells.after).toBe('20');
    expect(rows['Net estimate'].cells.before).toBe(formatMoneyExact(beforeModel.totals.netTotalCents, beforeModel.settings));
    expect(budgetSim.card?.notes?.join(' ')).toContain('Expenses, approvals and payments are not simulated');
    expect(bh.dispatchCount).toBe(0);
    expect(JSON.stringify(bh.project)).toBe(budgetBefore);
    const reviewGlobal = budgetSim.card?.kind === 'collection' ? budgetSim.card.actions?.find(action => action.label === 'Review budget global') : undefined;
    expect(bh.session.act(reviewGlobal!.id).kind).toBe('preview');
    expect(bh.dispatchCount).toBe(0);
    expect(JSON.stringify(bh.project)).toBe(budgetBefore);
    expect(bh.session.send('yes').kind).toBe('outcome');
    expect(bh.dispatchCount).toBe(1);
    expect(bh.pastLength).toBe(1);
    expect(bh.project.budget!.globals?.find(global => global.id === 'g1')?.value).toBe(20);
    expect(bh.project.budget!.globals?.find(global => global.id === 'g1')?.formula).toBeUndefined();
    const afterModel = computeBudget(bh.project)!;
    expect(rows['Net estimate'].cells.after).toBe(formatMoneyExact(afterModel.totals.netTotalCents, afterModel.settings));
    expect(afterModel.totals.netTotalCents).not.toBe(beforeModel.totals.netTotalCents);

    const lockedProject = makeProject();
    enableBudgetGlobal(lockedProject);
    lockedProject.budget!.versions[0].locked = true;
    const locked = harness(lockedProject).session.send('What if the CONTINGENCY global is 20?');
    expect(locked.kind).toBe('unavailable');
    expect(locked.text).toContain('locked');
    const missingGlobal = bh.session.send('What if the NOT_A_GLOBAL global is 20?');
    expect(missingGlobal.kind).toBe('unavailable');
    expect(missingGlobal.text).toContain('No project budget global');

    const warningBudget = makeProject();
    enableBudgetGlobal(warningBudget);
    warningBudget.budget!.versions[0].lines[0].multiplierFormula = '1/CONTINGENCY';
    warningBudget.budget!.globals![0].value = 0;
    expect(computeBudget(warningBudget)!.formulaErrorCount).toBe(1);
    const warningHarness = harness(warningBudget);
    const resolvedSim = warningHarness.session.send('What if the CONTINGENCY global is 20?');
    expect(resolvedSim.kind).toBe('answer');
    const resolvedRows = resolvedSim.card?.kind === 'collection'
      ? Object.fromEntries(resolvedSim.card.table.rows.map(row => [row.cells.area, row]))
      : {};
    expect(resolvedRows['Formula errors'].cells.before).toBe('1 line');
    expect(resolvedRows['Formula errors'].cells.after).toBe('0 lines');
    const resolvedLines = (resolvedSim.details || []).filter(line => line.startsWith('Resolved warnings:'));
    expect(resolvedLines).toHaveLength(1);
    expect(resolvedLines[0].length).toBeGreaterThan('Resolved warnings:'.length);
    expect(warningHarness.dispatchCount).toBe(0);
  });
});

describe('Violet — reviewed duplicate-schedule workflow (RM-508)', () => {
  it('previews all steps, publishes atomically with one undo and verifies the unchanged original', () => {
    const p = makeProject();
    const beforeJson = JSON.stringify(p);
    const originalBefore = JSON.stringify(p.versions[0]);
    const h = harness(p);
    const preview = h.session.send('Duplicate the schedule and move scenes 1 and 2 to Day 2');
    expect(preview.kind).toBe('preview');
    expect(preview.card?.kind).toBe('review');
    if (preview.card?.kind === 'review') {
      expect(preview.card.changes.map(change => change.label)).toEqual([
        '1. Duplicate version', '2. Move on copy', '3. Conflicts on copy', '4. Atomic publish',
      ]);
      expect(preview.card.changes[1].value).toContain('Scene 1. STAGE');
      expect(preview.card.changes[1].value).toContain('Scene 2. ROOF');
    }
    const details = preview.details?.join(' ') || '';
    expect(details).toContain('1. Duplicate: v01 → v01 (copy)');
    expect(details).toContain('4. Publish atomically');
    expect(h.dispatchCount).toBe(0);
    expect(JSON.stringify(h.project)).toBe(beforeJson);
    const applyActionId = preview.card?.kind === 'review' ? preview.card.actions?.find(action => action.label === 'Apply change')?.id : undefined;

    const applied = h.session.send('yes');
    expect(applied.kind).toBe('outcome');
    expect(applied.text).toContain('v01 (copy)');
    expect(h.dispatchCount).toBe(1);
    expect(h.pastLength).toBe(1);
    expect(h.project.versions).toHaveLength(2);
    const originalAfter = h.project.versions.find(version => version.id === p.versions[0].id)!;
    expect(JSON.stringify(originalAfter)).toBe(originalBefore);
    const copy = h.project.versions.find(version => version.id !== p.versions[0].id)!;
    expect(copy.name).toBe('v01 (copy)');
    expect(copy.id).toBe(h.project.activeVersionId);
    const originalRowIds = new Set(p.versions[0].rows.map(row => row.id));
    expect(copy.rows.every(row => !originalRowIds.has(row.id))).toBe(true);
    const snap = snapshotSchedule(h.project);
    expect(snap.days[0].scenes).toHaveLength(0);
    expect(snap.days[1].scenes.map(entry => entry.scene?.id)).toEqual(['s3', 's1', 's2']);
    expect(JSON.stringify(h.project.versions.find(version => version.id === p.versions[0].id))).toBe(JSON.stringify(p.versions[0]));

    const duplicateConfirm = h.session.send('yes');
    expect(duplicateConfirm.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(1);
    if (applyActionId) {
      const staleAct = h.session.act(applyActionId);
      expect(staleAct.kind).toBe('unavailable');
      expect(h.dispatchCount).toBe(1);
    }

    const selectionHarness = harness(makeProject());
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    const selectedPreview = selectionHarness.session.send('Duplicate the schedule and move selected scenes to Day 2');
    expect(selectedPreview.kind).toBe('preview');
    clearVioletSelection();

    const conflictProject = makeProject();
    conflictProject.rules = [{ id: 'rule-date', type: 'DATE_RESTRICTION', castId: '1', dates: ['2026-12-22'] }];
    const conflictPreview = harness(conflictProject).session.send('Duplicate the schedule and move scenes 1 and 2 to Day 2');
    expect(conflictPreview.kind).toBe('preview');
    expect(conflictPreview.card?.warnings?.join(' ')).toContain('unavailable on this date');
    expect(conflictPreview.card?.kind === 'review' && conflictPreview.card.changes[2].value).toContain('1 new rule warning');
  });

  it('rejects stale, duplicate, held, shared and injected duplicate-schedule failures without partial effects', () => {
    const p = makeProject();
    const staleHarness = harness(p);
    expect(staleHarness.session.send('Duplicate the schedule and move scenes 1 and 2 to Day 2').kind).toBe('preview');
    const changed: Project = {
      ...p,
      versions: p.versions.map(version => ({
        ...version,
        rows: version.rows.map(row => row.id === 'r1' ? { ...row, order: 2.5 } : row),
      })),
    };
    staleHarness.setProject(changed);
    const stale = staleHarness.session.send('yes');
    expect(stale.kind).toBe('unavailable');
    expect(stale.text).toContain('project changed after that preview');
    expect(staleHarness.dispatchCount).toBe(0);
    expect(staleHarness.project.versions).toHaveLength(1);

    const held = harness(p, { held: new Set(['r1']) });
    const heldPreview = held.session.send('Duplicate the schedule and move scenes 1 and 2 to Day 2');
    expect(heldPreview.kind).toBe('unavailable');
    expect(heldPreview.details?.join(' ')).toContain('held');
    expect(held.dispatchCount).toBe(0);

    const heldDestination = harness(p, { held: new Set(['r3']) });
    const heldDestinationPreview = heldDestination.session.send('Duplicate the schedule and move scene 1 to Day 2');
    expect(heldDestinationPreview.kind).toBe('unavailable');
    expect(heldDestinationPreview.text).toContain('destination day');
    expect(heldDestination.dispatchCount).toBe(0);
    for (const scope of [{ shared: true }, { readOnly: true }, { canEdit: false }]) {
      const blocked = harness(p, { scope });
      const reply = blocked.session.send('Duplicate the schedule and move scenes 1 and 2 to Day 2');
      expect(reply.kind).toBe('unavailable');
      expect(reply.text).toContain('Nothing was changed');
      expect(blocked.dispatchCount).toBe(0);
    }

    const request = {
      kind: 'duplicateSchedule' as const,
      token: 't1',
      at: 123456,
      sourceVersionId: p.versions[0].id,
      newVersionId: 'violet-dup-t1',
      name: 'v01 copy',
      sceneIds: ['s1', 's2'],
      targetDate: '2026-12-22',
    };
    const original = JSON.stringify(p);
    for (const step of ['clone', 'move', 'conflicts', 'publish', 'verify'] as DuplicateStep[]) {
      const result = buildDuplicateSchedulePlan(request, p, undefined, { failAt: step });
      expect('message' in result).toBe(true);
      if ('message' in result) expect(result.message).toContain(`Injected failure at ${step}`);
      expect(JSON.stringify(p)).toBe(original);
    }

    const writeFailure = harness(p);
    expect(writeFailure.session.send('Duplicate the schedule and move scenes 1 and 2 to Day 2').kind).toBe('preview');
    writeFailure.control.failDispatch = true;
    const failed = writeFailure.session.send('yes');
    expect(failed.kind).toBe('unavailable');
    expect(failed.text).toContain('Lemon refused the change');
    expect(writeFailure.project.versions).toHaveLength(1);
    expect(JSON.stringify(writeFailure.project)).toBe(original);
    expect(writeFailure.pastLength).toBe(0);

    const verifyProject = makeProject();
    const verifyBuilt = buildDuplicateSchedulePlan({
      ...request,
      token: 'verify-token',
      sourceVersionId: verifyProject.versions[0].id,
      newVersionId: 'violet-dup-verify',
      name: 'v01 verify',
    }, verifyProject);
    expect('ok' in verifyBuilt && verifyBuilt.ok).toBe(true);
    if ('ok' in verifyBuilt && verifyBuilt.ok) {
      const plan = verifyBuilt.plan;
      (verifyProject.versions[0].rows[1] as unknown as { order: number }).order = 99;
      const state = { past: [], present: verifyProject, future: [], _batchDepth: 0 } as never;
      const afterState = reducer(state, plan.action) as unknown as { present: Project };
      expect(plan.verify(afterState.present)).toBe(false);
    }
  });
});

describe('Violet — final phrasing sweep regressions', () => {
  it('handles day-call, exclusion, shared-scene, polite and malformed-link phrasings', () => {
    const h = harness(makeProject());
    const day1 = h.session.send('What is Day 1 call?');
    expect(day1.kind).toBe('answer');
    expect(day1.text).toContain('Day 1');
    const day2 = h.session.send('Day 2 call');
    expect(day2.kind).toBe('answer');
    expect(day2.text).toContain('Day 2');
    const excluded = h.session.send('Which scenes are without GEORGE?');
    expect(excluded.kind).toBe('answer');
    expect(excluded.text).toContain('without');
    const shared = h.session.send('Where do MARA and GEORGE both appear?');
    expect(shared.kind).toBe('answer');
    expect(shared.text).toContain('MARA');
    expect(shared.text).toContain('GEORGE');
    expect(h.session.send('Add a 30-minute break to Day 2').kind).toBe('preview');
    expect(h.session.send('Set Day 2 call to 06:45').kind).toBe('preview');
    expect(h.session.send('Please move scene 1 to Day 2').kind).toBe('preview');
    expect(h.session.send('Could you show me cast rates?').kind).toBe('answer');

    const crewProject = makeProject();
    crewProject.crewRoles = [
      { key: 'gaffer', label: 'Gaffer' },
      { key: 'cameraOperator', label: 'Camera Operator' },
    ] as never;
    crewProject.crew = { gaffer: [{ id: 'p1', name: 'ALEX' }] } as never;
    expect(harness(crewProject).session.send('Move ALEX to Camera Operator').kind).toBe('preview');

    const malformed = makeProject();
    malformed.links = [{
      id: 'broken', anchorKind: 'element', anchorCategory: 'props',
      linkedKind: 'element', linkedCategory: 'sets',
    }] as never;
    expect(harness(malformed).session.send('Find duplicate elements').kind).toBe('answer');
  });
});
