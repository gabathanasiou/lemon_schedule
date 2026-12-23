import { describe, expect, it, vi } from 'vitest';
import type { Project } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import { templateBudget } from '../budget/templates';
import { makeBudgetLine, makeBudgetMarkup, makeExpense } from '../budget/model';
import { computeBudget } from '../budget/calc';
import { buildHelpIndex, helpModalForTab, resetHelpIndexForTests, searchHelp } from '../helpSearch';
import { interpretViolet } from '../violet/interpret';
import { resolveDate, resolveTime, localDateKey } from '../violet/dates';
import { calculateBudgetPercent, calculateExpression, calculateProjectFormula } from '../violet/calculate';
import { calculateBudgetLeft } from '../violet/budgetQuery';
import { calculateConversion, calculateRateExpression } from '../violet/rates';
import { VioletSession, type VioletDeps } from '../violet/session';
import { snapshotSchedule } from '../violet/project';
import type { VioletScope } from '../violet/types';

const NOW = new Date(2026, 11, 20, 12, 0, 0); // Sunday 20 December 2026, local noon

function makeVioletProject(): Project {
  const p = makeBlankProject('Violet Test');
  p.calendarVersions[0].productionStart = '2026-12-21';
  const s1 = createBlankScene({ id: 's1', sceneNumber: '12', set: 'COFFEE SHOP', description: 'MARA waits.' });
  const s2 = createBlankScene({ id: 's2', sceneNumber: '4', set: 'ROOFTOP', description: 'GEORGE looks out.' });
  p.scenes = [s1, s2];
  p.versions[0].rows = [
    ...p.versions[0].rows,
    { id: 'r1', type: 'SCENE', containerId: 1, order: 1, sceneId: s1.id } as never,
    { id: 'db2', type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '07:30', daybreakLabel: 'DAYBREAK' } as never,
    { id: 'r2', type: 'SCENE', containerId: 1, order: 3, sceneId: s2.id } as never,
    { id: 'db3', type: 'DAYBREAK', containerId: 1, order: 4, daybreakCallTime: '08:00', daybreakLabel: 'DAYBREAK' } as never,
  ];
  p.budget = templateBudget('blank', { currency: 'USD', currencySymbol: '$' });
  p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
  p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Production', sort: 0 }];
  p.budget.versions[0].lines = [makeBudgetLine({ id: 'l1', accountId: 'a1', description: 'Camera', qty: 2, rateCents: 500000, multiplier: 1, unit: 'unit-each' })];
  p.budget.globals = [{ id: 'g1', symbol: 'CONTINGENCY', value: 1000 }];
  return p;
}

interface HarnessOpts {
  scope?: Partial<VioletScope>;
  held?: Set<string>;
  inFlight?: boolean;
  clock?: { now: Date };
}
function withCostTracking(project: Project): Project {
  project.budget!.categories.push({ id: 'c2', number: '2000', name: 'Locations', group: 'other', sort: 1 });
  project.budget!.accounts.push({ id: 'a2', categoryId: 'c2', number: '2100', name: 'Locations', sort: 0 });
  project.budget!.versions[0].lines.push(makeBudgetLine({
    id: 'l2', accountId: 'a2', description: 'Location fees', qty: 2, rateCents: 200000, multiplier: 1, unit: 'unit-day', sort: 1,
  }));
  project.expenses = [
    makeExpense({ id: 'e1', lineId: 'l2', accountId: 'a2', amountCents: 50000, status: 'actual', date: '2026-12-10' }),
    makeExpense({ id: 'e2', lineId: 'l2', accountId: 'a2', amountCents: 25000, status: 'committed', date: '2026-12-15' }),
  ];
  return project;
}

function withEstimatedIncentive(project: Project, percent = 20): Project {
  project.budget!.markups = [makeBudgetMarkup({
    id: 'm-incentive', name: 'Estimated rebate', kind: 'credit', calc: 'percent', percent,
    appliesTo: { all: true }, estimatedIncentive: true, sort: 0,
  })];
  return project;
}

function harness(project: Project, options: HarnessOpts = {}) {
  let state = { past: [], present: project, future: [], _batchDepth: 0 } as never;
  const clock = options.clock ?? { now: NOW };
  const scope: VioletScope = {
    key: 'project-a:sched-a:cal-a:schedule',
    projectId: project.id,
    projectTitle: project.title,
    scheduleVersionId: project.activeVersionId,
    scheduleVersionName: project.versions[0].name,
    calendarVersionId: project.activeCalendarVersionId,
    calendarVersionName: project.calendarVersions[0].name,
    activeTab: 'schedule',
    now: clock.now.getTime(),
    readOnly: false,
    canEdit: true,
    shared: false,
    ...options.scope,
  };
  const navigate = vi.fn();
  let dispatchCount = 0;
  const deps: VioletDeps = {
    now: () => clock.now,
    getProject: () => (state as { present: Project }).present,
    getScope: () => scope,
    dispatch: action => {
      dispatchCount += 1;
      state = reducer(state as never, action) as never;
    },
    navigate,
    getHeldRowIds: () => options.held,
    hasInFlightEdits: () => !!options.inFlight,
  };
  const session = new VioletSession(deps);
  return {
    session, deps, scope, navigate, clock,
    get project() { return (state as { present: Project }).present; },
    get dispatchCount() { return dispatchCount; },
    setProject(next: Project) { state = { ...(state as object), present: next } as never; },
  };
}

describe('helpSearch — one index over live Help content', () => {
  it('builds searchable help, dictionary and formula entries', () => {
    resetHelpIndexForTests();
    const index = buildHelpIndex();
    expect(index.some(e => e.source.includes('Budget Help › Sheet') && e.title.includes('Add line below'))).toBe(true);
    expect(index.some(e => e.kind === 'dictionary' && e.title === 'Call time')).toBe(true);
    expect(index.some(e => e.kind === 'formula' && e.title === 'LINK_QTY')).toBe(true);
  });

  it('finds exact help answers and Formula Book definitions', () => {
    const line = searchHelp('add line below');
    expect(line[0].body.toLowerCase()).toContain('directly below the clicked line');
    expect(line[0].source).toContain('Budget Help › Sheet');
    const link = searchHelp('what does LINK_QTY mean?');
    expect(link[0].title).toBe('LINK_QTY');
    expect(link[0].body.toLowerCase()).toContain('schedule quantity');
    expect(searchHelp('pin').length).toBeGreaterThan(0);
    expect(searchHelp('zzzz-not-in-help')).toEqual([]);
  });

  it('returns exact excerpts identical to the source Help row', () => {
    const hits = searchHelp('add line below');
    expect(hits[0].body).toBe('Inserts a new line directly below the clicked line in its account');
  });

  it('scopes in-modal search and weights the current tab', () => {
    expect(helpModalForTab('schedule')).toBe('Schedule');
    expect(helpModalForTab('budget')).toBe('Budget');
    expect(helpModalForTab('breakdown')).toBeUndefined();
    const schedule = searchHelp('add line below', { scopeModal: 'Schedule' });
    expect(schedule.length).toBeGreaterThan(0);
    expect(schedule[0].modal).toBe('Schedule');
    expect(schedule.every(hit => hit.kind !== 'formula')).toBe(true);
    expect(searchHelp('add line below', { scopeModal: 'Budget' })[0].modal).toBe('Budget');
    expect(searchHelp('Schedule version', { scopeModal: 'Calendar' }).some(hit => hit.modal === 'Schedule')).toBe(true);
    expect(searchHelp('DOOD', { scopeModal: 'Schedule' }).some(hit => hit.title === 'DOOD')).toBe(true);
    expect(searchHelp('LINK_QTY', { scopeModal: 'Budget' }).some(hit => hit.kind === 'formula')).toBe(false);
    const base = searchHelp('line', { limit: 10 });
    const weighted = searchHelp('line', { modal: 'Budget', limit: 10 });
    const budgetHit = weighted.find(hit => hit.modal === 'Budget');
    if (budgetHit) {
      const plain = base.find(hit => hit.id === budgetHit.id);
      expect(budgetHit.score).toBeGreaterThan(plain ? plain.score : 0);
    }
  });
});

describe('interpretation and dates', () => {
  it('distinguishes help, calculation, project query and edits', () => {
    expect(interpretViolet('How do I add a line below?').intent).toBe('help.search');
    expect(interpretViolet('What does LINK_QTY mean?').slots.query).toBe('LINK_QTY');
    expect(interpretViolet("What's 15% of 25,000?").intent).toBe('calculate');
    expect(interpretViolet('15% of 25,000')).toMatchObject({ intent: 'calculate', slots: { expression: '15% of 25,000' } });
    expect(interpretViolet('(3 × 45) + 120')).toMatchObject({ intent: 'calculate', slots: { expression: '(3 × 45) + 120' } });
    expect(interpretViolet('what is 15% of our gross budget?')).toMatchObject({ intent: 'budget.percent', slots: { percent: '15', basis: 'gross' } });
    expect(interpretViolet("what's our gross budget?")).toMatchObject({ intent: 'budget.total', slots: { basis: 'gross' } });
    expect(interpretViolet("What's tomorrow's call?").intent).toBe('day.call');
    expect(interpretViolet('Set tomorrow’s day call to 07:30')).toMatchObject({ intent: 'day.setCall', slots: { date: 'tomorrow', time: '07:30' } });
    expect(interpretViolet('Move scene 12 to Monday')).toMatchObject({ intent: 'scene.move', slots: { number: '12', date: 'Monday' } });
    expect(interpretViolet('Move scene 12').slots.date).toBeUndefined();
    expect(interpretViolet('Open Day Manager').intent).toBe('navigate');
  });

  it('never turns compound, negated or conditional requests into edits', () => {
    expect(interpretViolet('Move scene 12 to Friday and email everyone').intent).not.toBe('scene.move');
    expect(interpretViolet("Don't move scene 12 to Friday").intent).not.toBe('scene.move');
    expect(interpretViolet('Should I move scene 12 to Friday?').intent).not.toBe('scene.move');
    expect(interpretViolet('Set tomorrow\'s day call to 07:30 and delete Friday').intent).not.toBe('day.setCall');
    expect(interpretViolet('Move scene "12" to Friday').intent).not.toBe('scene.move');
  });

  it('never mistakes dates or ordinary prose for arithmetic', () => {
    expect(interpretViolet("What's the call for 2026-12-21?")).toMatchObject({ intent: 'day.call', slots: { date: '2026-12-21' } });
    expect(interpretViolet("What's the day call for 12/21?").intent).toBe('day.call');
    expect(interpretViolet("What's happening on 2026-12-21?").intent).toBe('brief.day');
    expect(interpretViolet('2026-12-21').intent).not.toBe('calculate');
    expect(interpretViolet('12/21').intent).not.toBe('calculate');
    expect(interpretViolet('12/21/2026').intent).not.toBe('calculate');
    expect(interpretViolet('15% of the time').intent).not.toBe('calculate');
    expect(interpretViolet("What's 3 days at 8 hours × £45/hour?")).toMatchObject({ intent: 'calculate' });
    expect(interpretViolet('How much is left on the Locations account?')).toMatchObject({ intent: 'budget.left', slots: { target: 'the Locations account' } });
    expect(interpretViolet("What's £1,000 in EUR?")).toMatchObject({ intent: 'convert', slots: { from: '£1,000', to: 'EUR' } });
    expect(interpretViolet('Convert 5 days to hours')).toMatchObject({ intent: 'convert', slots: { from: '5 days', to: 'hours' } });
    expect(interpretViolet("What's 2 + 2?").intent).toBe('calculate');
    expect(interpretViolet("What's 1.5 hours plus 30 minutes?").intent).toBe('calculate');
    expect(interpretViolet('Yes, please').intent).toBe('confirm');
    expect(interpretViolet('No, thanks').intent).toBe('deny');
  });

  it('handles direct address without touching symbol case', () => {
    expect(interpretViolet('Violet, what does LINK_QTY mean?')).toMatchObject({ intent: 'help.search', slots: { query: 'LINK_QTY' } });
    expect(interpretViolet('Violet is a cast member').intent).not.toBe('help.search');
  });

  it('resolves local dates and asks about ambiguous numeric dates', () => {
    expect(resolveDate('today', NOW)).toEqual({ kind: 'resolved', date: '2026-12-20' });
    expect(resolveDate('tomorrow', NOW)).toEqual({ kind: 'resolved', date: '2026-12-21' });
    expect(resolveDate('Monday', NOW)).toEqual({ kind: 'resolved', date: '2026-12-21' });
    expect(resolveDate('2026-12-22', NOW)).toEqual({ kind: 'resolved', date: '2026-12-22' });
    const ambiguous = resolveDate('1/2', NOW);
    expect(ambiguous.kind).toBe('ambiguous');
    if (ambiguous.kind === 'ambiguous') expect(ambiguous.options.map(o => o.date)).toEqual(['2026-02-01', '2026-01-02']);
    expect(resolveDate('2026-02-31', NOW).kind).toBe('invalid');
    expect(localDateKey(NOW)).toBe('2026-12-20');
  });

  it('resolves explicit times and asks for AM/PM on a bare hour', () => {
    expect(resolveTime('07:30')).toEqual({ kind: 'resolved', time: '07:30' });
    expect(resolveTime('7:30pm')).toEqual({ kind: 'resolved', time: '19:30' });
    expect(resolveTime('12:00')).toEqual({ kind: 'resolved', time: '12:00' });
    expect(resolveTime('12').kind).toBe('ambiguous');
    expect(resolveTime('7').kind).toBe('ambiguous');
    expect(resolveTime('25:00').kind).toBe('invalid');
  });
});

describe('calculations and formulas', () => {
  it('evaluates arithmetic with precedence and explicit percentages', () => {
    const a = calculateExpression('(3 × 45) + 120');
    expect(a.ok && a.result.value).toBe(255);
    const pct = calculateExpression('15% of 25,000');
    expect(pct.ok && pct.result.value).toBeCloseTo(3750);
    expect(pct.ok && pct.result.display).toBe('3,750');
    const contingency = calculateExpression('3 × 500 with 10% contingency');
    expect(contingency.ok && contingency.result.value).toBeCloseTo(1650);
    expect(calculateExpression('1 ÷ 0').ok).toBe(false);
    expect(calculateExpression('2 ^ 10').ok).toBe(false);
    const rounded = calculateExpression('ROUND(10 / 3, 2)');
    expect(rounded.ok && rounded.result.value).toBeCloseTo(3.33);
    const max = calculateExpression('MAX(1,200)');
    expect(max.ok && max.result.value).toBe(200);
    const grouped = calculateExpression('25,000 × 2');
    expect(grouped.ok && grouped.result.value).toBe(50_000);
    expect(calculateExpression('not a calculation').ok).toBe(false);
    const time = calculateExpression('1.5 hours plus 30 minutes');
    expect(time.ok && time.result.value).toBe(120);
    expect(time.ok && time.result.display).toBe('120 minutes (2 hours)');
    expect(time.ok && time.details.some(line => line.includes('90 minutes'))).toBe(true);
  });

  it('uses computeBudget for budget percentages with exact money', () => {
    const project = makeVioletProject();
    const model = computeBudget(project)!;
    expect(model.totals.netTotalCents).toBe(1_000_000);
    const share = calculateBudgetPercent('10', project);
    expect(share.ok && share.result.value).toBe(100_000);
    expect(share.ok && share.result.display).toBe('$1,000.00');
    expect(share.ok && share.source).toContain('Budget');
  });

  it('keeps gross and net budget bases distinct for totals and percentages', () => {
    const project = withEstimatedIncentive(makeVioletProject(), 20);
    const model = computeBudget(project)!;
    expect(model.totals.grossTotalCents).toBe(1_000_000);
    expect(model.totals.estimatedIncentiveCents).toBe(-200_000);
    expect(model.totals.netTotalCents).toBe(800_000);
    const gross = calculateBudgetPercent('10', project, 'gross');
    expect(gross.ok && gross.result.value).toBe(100_000);
    expect(gross.ok && gross.result.display).toBe('$1,000.00');
    expect(gross.ok && gross.details.join(' ')).toContain('gross budget');
    const net = calculateBudgetPercent('10', project, 'net');
    expect(net.ok && net.result.value).toBe(80_000);

    const h = harness(project);
    const grossPct = h.session.send("What's 10% of our gross budget?");
    expect(grossPct.result?.value).toBe(100_000);
    expect(grossPct.details?.join(' ')).toContain('Gross estimate: $10,000.00');
    const evaluatedPct = h.session.send('evaluate 10% of our gross budget');
    expect(evaluatedPct.result?.value).toBe(100_000);
    const grossTotal = h.session.send("What's our gross budget?");
    expect(grossTotal.result?.value).toBe(1_000_000);
    expect(grossTotal.text).toContain('gross budget estimate');
    const grossTotalShort = h.session.send('show me our gross total');
    expect(grossTotalShort.result?.value).toBe(1_000_000);
    const netTotal = h.session.send("What's our net budget?");
    expect(netTotal.result?.value).toBe(800_000);
    expect(netTotal.text).toContain('net budget estimate');
    const plainPct = h.session.send("What's 10% of our budget?");
    expect(plainPct.result?.value).toBe(80_000);
    expect(h.dispatchCount).toBe(0);
  });

  it('evaluates project formulas with canonical globals and rejects missing values', () => {
    const project = makeVioletProject();
    const shot = calculateProjectFormula('SHOOT_DAYS * 2', project);
    expect(shot.ok && shot.result.value).toBe(4);
    expect(shot.ok && shot.details.some(line => line.includes('SHOOT_DAYS = 2'))).toBe(true);
    const contingency = calculateProjectFormula('CONTINGENCY + 250', project);
    expect(contingency.ok && contingency.result.value).toBe(1250);
    const missing = calculateProjectFormula('LINK_QTY + 1', project);
    expect(missing.ok).toBe(false);
    expect(calculateProjectFormula('SHOOT_DAYS * 2', null).ok).toBe(false);
    const ref = calculateProjectFormula('@l1.Qty * 2', project);
    expect(ref.ok && ref.result.value).toBe(4);
    expect(ref.ok && ref.details.join(' ')).toContain('Camera.Qty = 2');
    const linkedProject = makeVioletProject();
    linkedProject.budget!.versions[0].lines.push(makeBudgetLine({
      id: 'l-linked', accountId: 'a1', description: 'Location days', qty: 0, rateCents: 100000, unit: 'unit-day', source: { kind: 'shootDays' },
    }));
    const linkedLine = linkedProject.budget!.versions[0].lines.find(l => l.id === 'l-linked')!;
    const link = calculateProjectFormula('LINK_QTY * 2', linkedProject, { line: linkedLine });
    expect(link.ok && link.result.value).toBe(4);
    expect(link.ok && link.details.join(' ')).toContain('LINK_QTY = 2');
    const noContext = calculateProjectFormula('LINK_QTY * 2', linkedProject);
    expect(noContext.ok).toBe(false);
    if ('message' in noContext) expect(noContext.message).toContain('LINK_QTY');
    const brokenLink = makeVioletProject();
    brokenLink.budget!.versions[0].lines.push(makeBudgetLine({
      id: 'l-broken', accountId: 'a1', description: 'Broken source', qty: 0, rateCents: 100000, unit: 'unit-day', source: { kind: 'cast', castId: 'missing-cast' },
    }));
    const brokenLine = brokenLink.budget!.versions[0].lines.find(l => l.id === 'l-broken')!;
    const broken = calculateProjectFormula('LINK_QTY * 2', brokenLink, { line: brokenLine });
    expect(broken.ok).toBe(false);
    if ('message' in broken) expect(broken.message).toContain('valid schedule source');
    const unknownLine = calculateProjectFormula('@missing.Qty * 2', project);
    expect(unknownLine.ok).toBe(false);
    const hours = calculateProjectFormula('HOURS(Day)', project);
    expect(hours.ok && hours.result.value).toBe(10);
    const converted = calculateProjectFormula('CONVERT(5, Day, Hour)', project);
    expect(converted.ok && converted.result.value).toBe(50);
    const mismatch = calculateProjectFormula('CONVERT(5, Each, Day)', project);
    expect(mismatch.ok).toBe(false);
    const errored = makeVioletProject();
    errored.budget!.globals = [...errored.budget!.globals, { id: 'g2', symbol: 'BAD', formula: 'NOPE + 1' }];
    const bad = calculateProjectFormula('BAD * 2', errored);
    expect('message' in bad).toBe(true);
    if ('message' in bad) {
      expect(bad.message).toContain('BAD');
      expect(bad.message).not.toContain('0');
    }
  });
});

describe('VioletSession — answers', () => {
  it('answers day call, shoot-day count, budget and Help with sources', () => {
    const h = harness(makeVioletProject());
    const call = h.session.send("What's tomorrow's call?");
    expect(call.text).toContain('Monday, December 21, 2026');
    expect(call.text).toContain('8:00 AM');
    expect(call.source).toContain('Day Manager');
    const days = h.session.send('How many shoot days do we have?');
    expect(days.result?.value).toBe(2);
    const budget = h.session.send("What's our budget?");
    expect(budget.result?.display).toBe('$10,000.00');
    expect(budget.details?.join(' ')).toContain('Gross estimate');
    const pct = h.session.send("What's 15% of our budget?");
    expect(pct.result?.display).toBe('$1,500.00');
    const help = h.session.send('How do I add a line below?');
    expect(help.text).toContain('directly below');
    expect(help.source).toContain('Budget Help');
    expect(help.details?.join(' ') || '').not.toContain('Destination:');
    expect(h.dispatchCount).toBe(0);
  });

  it('answers formula/calculation questions and refuses missing context honestly', () => {
    const h = harness(makeVioletProject());
    const calc = h.session.send("What's 15% of 25,000?");
    expect(calc.result?.value).toBe(3750);
    expect(calc.details?.join(' ')).toContain('15%');
    expect(h.session.send('15% of 25,000').result?.value).toBe(3750);
    expect(h.session.send('(3 × 45) + 120').result?.value).toBe(255);
    expect(h.session.send('evaluate MAX(1,200)').result?.value).toBe(200);
    const formula = h.session.send('evaluate SHOOT_DAYS * 2');
    expect(formula.result?.value).toBe(4);
    const linkedProject = makeVioletProject();
    linkedProject.budget!.versions[0].lines.push(makeBudgetLine({
      id: 'l-linked', accountId: 'a1', description: 'Location days', qty: 0, rateCents: 100000, unit: 'unit-day', source: { kind: 'shootDays' },
    }));
    const lh = harness(linkedProject);
    const linkedAnswer = lh.session.send('evaluate LINK_QTY * 2 for Location days');
    expect(linkedAnswer.kind).toBe('answer');
    expect(linkedAnswer.result?.value).toBe(4);
    expect(linkedAnswer.details?.join(' ')).toContain('Context line: Location days');
    const linkedRef = lh.session.send('evaluate @l-linked.Qty * 2');
    expect(linkedRef.result?.value).toBe(4);
    const friendlyRef = lh.session.send('evaluate @Location days.Qty * 2');
    expect(friendlyRef.result?.value).toBe(4);
    expect(friendlyRef.details?.join(' ')).toContain('Location days.Qty = 2');
    const missingRef = lh.session.send('evaluate @Nonexistent.Qty * 2');
    expect(missingRef.kind).toBe('unavailable');
    expect(missingRef.text).toContain('No budget line matches');
    const missingLine = lh.session.send('evaluate LINK_QTY * 2 for Nonexistent line');
    expect(missingLine.kind).toBe('unavailable');
    expect(missingLine.text).toContain('No budget line matches');
    const missing = h.session.send('evaluate LINK_QTY + 1');
    expect(missing.kind).toBe('unavailable');
    expect(missing.text).toContain('LINK_QTY');
    const linkHelp = h.session.send('What does LINK_QTY mean?');
    expect(linkHelp.source).toContain('Formula Book');
    expect(linkHelp.text.toLowerCase()).toContain('schedule quantity');
    const time = h.session.send("What's 1.5 hours plus 30 minutes?");
    expect(time.result?.value).toBe(120);
    const badProject = makeVioletProject();
    badProject.budget!.globals = [...badProject.budget!.globals, { id: 'g2', symbol: 'BAD', formula: 'NOPE + 1' }];
    const bad = harness(badProject).session.send('evaluate BAD * 2');
    expect(bad.kind).toBe('unavailable');
    expect(bad.text).toContain('BAD');
    expect(bad.text).not.toContain('0');
  });

  it('answers account and line remaining balances from the Cost Report', () => {
    const project = withCostTracking(makeVioletProject());
    const h = harness(project);
    const account = h.session.send('How much is left on the Locations account?');
    expect(account.kind).toBe('answer');
    expect(account.text).toContain('Locations account');
    expect(account.text).toContain('$3,250.00');
    expect(account.result?.value).toBe(325000);
    expect(account.details?.join(' ')).toContain('Budget: $4,000.00');
    expect(account.details?.join(' ')).toContain('Actual (as of 2026-12-20): $500.00');
    expect(account.details?.join(' ')).toContain('Committed: $250.00');
    expect(account.details?.join(' ')).toContain('Estimate to Complete: $3,250.00');
    expect(account.details?.join(' ')).toContain('Estimated Final Cost (EFC): $4,000.00');
    const line = h.session.send("What's left on the Location fees line?");
    expect(line.result?.value).toBe(325000);
    expect(line.text).toContain('Location fees line in Locations');
    const production = h.session.send('How much is left on the Production account?');
    expect(production.result?.value).toBe(1000000);
    const missing = h.session.send('How much is left on the Nonexistent account?');
    expect(missing.kind).toBe('unavailable');
    expect(missing.text).toContain('No budget account matches');
    expect(h.dispatchCount).toBe(0);

    const overBudget = withCostTracking(makeVioletProject());
    overBudget.expenses!.push(makeExpense({
      id: 'e3', lineId: 'l2', accountId: 'a2', amountCents: 400000, status: 'actual', date: '2026-12-16',
    }));
    const overReply = harness(overBudget).session.send('How much is left on the Locations account?');
    expect(overReply.text).toContain('$750.00 over');
    expect(overReply.result?.value).toBe(-75000);
    expect(overReply.details?.join(' ')).toContain('Actual (as of 2026-12-20): $4,500.00');

    const ambiguous = withCostTracking(makeVioletProject());
    ambiguous.budget!.versions[0].lines.push(makeBudgetLine({
      id: 'l3', accountId: 'a2', description: 'Location parking', qty: 1, rateCents: 100000, multiplier: 1, unit: 'unit-day', sort: 2,
    }));
    const ambiguousReply = harness(ambiguous).session.send('How much is left on the Location line?');
    expect(ambiguousReply.kind).toBe('unavailable');
    expect(ambiguousReply.text).toContain('More than one budget line');
    expect(ambiguousReply.details?.join(' ')).toContain('Location fees');
    expect(calculateBudgetLeft('Locations account', ambiguous).ok).toBe(true);
  });

  it('evaluates unit-aware rates and conversions from Library data', () => {
    const project = makeVioletProject();
    const rate = calculateRateExpression('3 days at 8 hours × £45/hour', project);
    expect(rate.ok && rate.result.value).toBe(1080);
    expect(rate.ok && rate.result.display).toBe('£1,080');
    expect(rate.ok && rate.details.join(' ')).toContain('3 Days × 8 Hours = 24 Hours');
    const h = harness(project);
    const rateReply = h.session.send("What's 3 days at 8 hours × £45/hour?");
    expect(rateReply.kind).toBe('answer');
    expect(rateReply.result?.value).toBe(1080);
    const unit = calculateConversion('5 days', 'hours', project);
    expect(unit.ok && unit.result.value).toBe(50);
    expect(unit.ok && unit.result.display).toBe('50 Hours');
    const unitReply = h.session.send('Convert 5 days to hours');
    expect(unitReply.result?.value).toBe(50);
    project.budget!.currencies = project.budget!.currencies.map(c =>
      c.code === 'GBP' ? { ...c, rateToBase: 1.25 } : c.code === 'EUR' ? { ...c, rateToBase: 1.08 } : c);
    const currency = calculateConversion('£1,000', 'EUR', project);
    expect(currency.ok && currency.result.value).toBeCloseTo(1157.41);
    expect(currency.ok && currency.result.display).toBe('€1,157.41');
    const currencyReply = h.session.send("What's £1,000 in EUR?");
    expect(currencyReply.kind).toBe('answer');
    expect(currencyReply.result?.display).toBe('€1,157.41');
    const missingRate = calculateConversion('£100', 'USD', makeVioletProject());
    expect(missingRate.ok).toBe(false);
    if ('message' in missingRate) expect(missingRate.message).toContain('No exchange rate for GBP');
    const mixed = calculateConversion('5 days', 'USD', project);
    expect(mixed.ok).toBe(false);
    const noProject = calculateRateExpression('3 days at 8 hours × £45/hour', null);
    expect(noProject.ok).toBe(false);
    expect(h.dispatchCount).toBe(0);
  });

  it('answers crew, briefings, conflicts and navigation without writes', () => {
    const h = harness(makeVioletProject());
    const crew = h.session.send("Who's working tomorrow?");
    expect(crew.text.toLowerCase()).toContain('crew');
    const brief = h.session.send('Brief me on tomorrow');
    expect(brief.text).toContain('Brief for');
    expect(brief.text).toContain('8:00 AM');
    const conflicts = h.session.send('Any conflicts this week?');
    expect(conflicts.text).toContain('Week of');
    const nav = h.session.send('Open Day Manager');
    expect(nav.navigation?.place).toEqual({ tab: 'production', sub: 'days', mode: 'manager' });
    expect(h.navigate).toHaveBeenCalledWith({ tab: 'production', sub: 'days', mode: 'manager' });
    const unknownNav = h.session.send('Open the secret admin panel');
    expect(unknownNav.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });

  it('works without a project for Help and maths, but explains missing project data', () => {
    const h = harness(makeVioletProject());
    h.setProject(null as never);
    expect(h.session.send('What does LINK_QTY mean?').kind).toBe('answer');
    expect(h.session.send("What's 2 + 2?").result?.value).toBe(4);
    expect(h.session.send("What's our budget?").kind).toBe('unavailable');
    expect(h.session.send('Move scene 12 to Monday').kind).toBe('unavailable');
  });
});

describe('VioletSession — conversation and guarded edits', () => {
  it('changes a day call only after preview and confirmation, then verifies', () => {
    const h = harness(makeVioletProject());
    const draft = h.session.send("Set Tuesday's day call to 7");
    expect(draft.kind).toBe('clarify');
    expect(draft.choices?.map(c => c.value)).toEqual(['07:00', '19:00']);
    expect(h.dispatchCount).toBe(0);
    const preview = h.session.choose(draft.choices![0].id);
    expect(preview.kind).toBe('preview');
    expect(preview.details?.join(' ')).toContain('7:30 AM → 7:00 AM');
    expect(h.dispatchCount).toBe(0);
    const done = h.session.send('yes');
    expect(done.kind).toBe('outcome');
    expect(done.text).toContain('7:00 AM');
    expect(h.dispatchCount).toBe(1);
    const snap = snapshotSchedule(h.project);
    expect(snap.days.find(d => d.date === '2026-12-22')?.callTime).toBe('07:00');
    // Day 2 is governed by db2; the pinned Day 1 separator is untouched.
    const db2 = h.project.versions[0].rows.find(r => r.id === 'db2');
    expect(db2?.daybreakCallTime).toBe('07:00');
    expect(h.project.versions[0].rows.find(r => r.type === 'DAYBREAK' && r.pinned)?.daybreakCallTime).toBe('08:00');
    // Single-use: another yes does not write.
    expect(h.session.send('yes').kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(1);
  });

  it('edits Day 1 through the pinned day separator', () => {
    const h = harness(makeVioletProject());
    const preview = h.session.send("Set tomorrow's day call to 07:15");
    expect(preview.kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(snapshotSchedule(h.project).days.find(d => d.date === '2026-12-21')?.callTime).toBe('07:15');
    const pinned = h.project.versions[0].rows.find(r => r.type === 'DAYBREAK' && r.pinned);
    expect(pinned?.daybreakCallTime).toBe('07:15');
  });

  it('uses Day 1’s own 08:00 fallback when the pinned daybreak has no call time', () => {
    const legacy = makeVioletProject();
    legacy.versions[0].rows = legacy.versions[0].rows.map(r =>
      r.type === 'DAYBREAK' && r.pinned ? { ...r, daybreakCallTime: undefined } : r);
    const h = harness(legacy);
    const preview = h.session.send("Set tomorrow's day call to 07:00");
    expect(preview.kind).toBe('preview');
    expect(preview.details?.join(' ')).toContain('8:00 AM → 7:00 AM');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(snapshotSchedule(h.project).days.find(d => d.date === '2026-12-21')?.callTime).toBe('07:00');
  });

  it('cancels a preview without changing the project', () => {
    const h = harness(makeVioletProject());
    expect(h.session.send("Set tomorrow's day call to 07:00").kind).toBe('preview');
    const cancelled = h.session.send('no');
    expect(cancelled.kind).toBe('outcome');
    expect(cancelled.text).toContain('Cancelled');
    expect(h.dispatchCount).toBe(0);
    expect(h.session.send('yes').kind).toBe('unavailable');
  });

  it('accepts polite confirmation and does not discard a preview on unrecognised text', () => {
    const h = harness(makeVioletProject());
    expect(h.session.send("Set tomorrow's day call to 07:00").kind).toBe('preview');
    const unclear = h.session.send('hmm');
    expect(unclear.kind).toBe('clarify');
    expect(unclear.text).toContain('preview waiting');
    expect(h.dispatchCount).toBe(0);
    const done = h.session.send('Yes, please');
    expect(done.kind).toBe('outcome');
    expect(h.dispatchCount).toBe(1);
    const c = harness(makeVioletProject());
    expect(c.session.send("Set tomorrow's day call to 07:00").kind).toBe('preview');
    expect(c.session.send('No, thanks').kind).toBe('outcome');
    expect(c.dispatchCount).toBe(0);
  });

  it('resolves noon through the 12:00 PM choice without looping', () => {
    const h = harness(makeVioletProject());
    const ask = h.session.send("Set Tuesday's day call to 12");
    expect(ask.kind).toBe('clarify');
    const noon = ask.choices!.find(choice => choice.label === '12:00 PM')!;
    const preview = h.session.choose(noon.id);
    expect(preview.kind).toBe('preview');
    expect(preview.details?.join(' ')).toContain('12:00 PM');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(snapshotSchedule(h.project).days.find(d => d.date === '2026-12-22')?.callTime).toBe('12:00');
  });

  it('rejects a stale preview when the project changed after it', () => {
    const h = harness(makeVioletProject());
    expect(h.session.send("Set tomorrow's day call to 07:00").kind).toBe('preview');
    const changed: Project = {
      ...h.project,
      versions: h.project.versions.map(v => ({
        ...v,
        rows: v.rows.map(r => r.type === 'DAYBREAK' && r.pinned ? { ...r, daybreakCallTime: '07:45' } : r),
      })),
    };
    h.setProject(changed);
    const reply = h.session.send('yes');
    expect(reply.kind).toBe('unavailable');
    expect(reply.text).toContain('changed');
    expect(h.dispatchCount).toBe(0);
    expect(snapshotSchedule(h.project).days[0].callTime).toBe('07:45');
  });

  it('discards pending context on a scope change and expires after two minutes', () => {
    const h = harness(makeVioletProject());
    expect(h.session.send('Move scene 12').kind).toBe('clarify');
    h.scope.key = 'project-a:sched-b:cal-a:schedule';
    const expired = h.session.send('Monday');
    expect(expired.kind).not.toBe('preview');
    expect(h.dispatchCount).toBe(0);
    h.session.send("Set tomorrow's day call to 06:30");
    h.clock.now = new Date(NOW.getTime() + 2 * 60 * 1000 + 1);
    const stale = h.session.send('yes');
    expect(stale.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });

  it('keeps edits disabled for shared, read-only and in-flight states', () => {
    const shared = harness(makeVioletProject(), { scope: { shared: true } });
    expect(shared.session.send("Set tomorrow's day call to 07:00").kind).toBe('unavailable');
    expect(shared.dispatchCount).toBe(0);
    const ro = harness(makeVioletProject(), { scope: { canEdit: false } });
    expect(ro.session.send("Set tomorrow's day call to 07:00").text).toContain('read-only');
    const busy = harness(makeVioletProject(), { inFlight: true });
    expect(busy.session.send("Set tomorrow's day call to 07:00").kind).toBe('unavailable');
    // A preview made before typing begins is also refused at confirmation.
    const h = harness(makeVioletProject());
    let inFlight = false;
    const deps: VioletDeps = { ...h.deps, hasInFlightEdits: () => inFlight };
    const session = new VioletSession(deps);
    expect(session.send("Set tomorrow's day call to 07:00").kind).toBe('preview');
    inFlight = true;
    expect(session.send('yes').kind).toBe('unavailable');
    expect(session.send('yes').kind).toBe('unavailable');
  });

  it('accepts an ISO date fragment for a pending question without subtracting it', () => {
    const h = harness(makeVioletProject());
    expect(h.session.send('Move scene 12').kind).toBe('clarify');
    const preview = h.session.send('2026-12-22');
    expect(preview.kind).toBe('preview');
    expect(preview.text).toContain('Tuesday, December 22, 2026');
    expect(h.dispatchCount).toBe(0);
  });

  it('moves a scene to an existing shoot day with preview, warnings and verification', () => {
    const h = harness(makeVioletProject());
    const draft = h.session.send('Move scene 12');
    expect(draft.kind).toBe('clarify');
    const preview = h.session.send('Tuesday');
    expect(preview.kind).toBe('preview');
    expect(preview.text).toContain('Scene 12. COFFEE SHOP');
    expect(preview.text).toContain('Tuesday, December 22, 2026');
    expect(h.dispatchCount).toBe(0);
    const done = h.session.send('yes');
    expect(done.kind).toBe('outcome');
    expect(h.dispatchCount).toBe(1);
    const snap = snapshotSchedule(h.project);
    const target = snap.days.find(d => d.date === '2026-12-22');
    expect(target?.scenes.some(s => s.scene.id === 's1')).toBe(true);
    const rows = h.project.versions[0].rows.filter(r => r.type === 'SCENE' && r.sceneId === 's1');
    expect(rows).toHaveLength(1);
    // Day 1 still owns day metadata/call; moving a scene did not swap daybreaks.
    expect(snap.days.find(d => d.date === '2026-12-21')?.callTime).toBe('08:00');
  });

  it('rejects same-day moves, missing days, duplicate scene numbers and held rows', () => {
    const h = harness(makeVioletProject());
    const same = h.session.send('Move scene 12 to tomorrow');
    expect(same.kind).toBe('unavailable');
    expect(same.text).toContain('already scheduled');
    const missing = h.session.send('Move scene 12 to 2026-12-25');
    expect(missing.kind).toBe('unavailable');
    expect(missing.text).toContain('No existing shoot day');
    const held = harness(makeVioletProject(), { held: new Set(['r1']) });
    const heldMove = held.session.send('Move scene 12 to Tuesday');
    expect(heldMove.kind).toBe('unavailable');
    expect(held.dispatchCount).toBe(0);
    const dupProject = makeVioletProject();
    dupProject.scenes = [...dupProject.scenes, createBlankScene({ id: 's3', sceneNumber: '12', set: 'BACK ROOM' })];
    const dup = harness(dupProject).session.send('Move scene 12 to Tuesday');
    expect(dup.kind).toBe('unavailable');
    expect(dup.text).toContain('More than one scene');
  });

  it('cancels a pending edit on a complete new question and answers the new question', () => {
    const h = harness(makeVioletProject());
    expect(h.session.send('Move scene 12').kind).toBe('clarify');
    const answer = h.session.send("What's tomorrow's call?");
    expect(answer.kind).toBe('answer');
    expect(answer.text).toContain('8:00 AM');
    expect(h.dispatchCount).toBe(0);
  });

  it('lets a complete new question discard a preview without applying it', () => {
    const h = harness(makeVioletProject());
    expect(h.session.send("Set tomorrow's day call to 07:00").kind).toBe('preview');
    const answer = h.session.send('How many shoot days do we have?');
    expect(answer.kind).toBe('answer');
    expect(h.dispatchCount).toBe(0);
    expect(h.session.send('yes').kind).toBe('unavailable');
  });
});
