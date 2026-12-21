/** Deterministic transcript fixtures and harness for Violet regression work
 * (RM-511). Pure test support: no product code imports this module. */
import type { Project, Scene } from '../../types';
import { makeBlankProject, reducer } from '../../store/reducer';
import { createBlankScene } from '../sceneFactory';
import { templateBudget } from '../budget/templates';
import { makeBudgetAccount, makeBudgetCategory, makeBudgetLine } from '../budget/model';
import { VioletSession, type VioletDeps } from '../violet/session';
import { getVioletSelection } from '../violet/selection';
import type { VioletReply, VioletScope } from '../violet/types';
import { interpretViolet } from '../violet/interpret';

export const CORPUS_NOW = new Date(2026, 11, 20, 12, 0, 0);

export function makeCorpusProject(title = 'Violet Corpus'): Project {
  const p = makeBlankProject(title);
  p.calendarVersions[0].productionStart = '2026-12-21';
  p.castMembers = [
    { id: '1', name: 'MARA', performer: 'Ada One', rate: '£600/day', per: 'Day' },
    { id: '2', name: 'GEORGE', performer: 'Ben Two', rate: '$400/day', per: 'Day' },
    { id: '3', name: 'MARY', rate: '450', per: 'day' },
    { id: '4', name: 'NO RATE' },
    { id: '5', name: 'REDACTED', rate: '£870', per: '[redacted]' },
    { id: '6', name: 'WEEKLY', rate: 'GBP 2000', per: 'week' },
  ];
  const scenes: Scene[] = [
    createBlankScene({ id: 's1', sceneNumber: '1', intExt: 'EXT', dayNight: 'NIGHT', set: 'ROOFTOP', description: 'Exterior night', cast: '1,2', props: 'GUN', location: 'STAGE A' }),
    createBlankScene({ id: 's2', sceneNumber: '2', intExt: 'INT', dayNight: 'DAY', set: 'STAGE', description: 'Interior day', cast: '1', props: 'HAT', location: 'STAGE B' }),
    createBlankScene({ id: 's3', sceneNumber: '3', intExt: 'EXT', dayNight: 'NIGHT', set: '', description: 'Missing set only', cast: '2', location: 'STAGE C' }),
    createBlankScene({ id: 's4', sceneNumber: '4', intExt: 'INT', dayNight: 'DAY', set: '', description: 'Unplaced missing both', cast: '', location: '' }),
    createBlankScene({ id: 's5', sceneNumber: '5', intExt: 'INT', dayNight: 'DAY', set: 'HALL', description: 'Missing location only', cast: '', location: '' }),
  ];
  p.scenes = scenes;
  p.breakdownElements = {
    props: [
      { id: 'p-gun', name: 'GUN', boardId: '7' },
      { id: 'p-hat', name: 'HAT', boardId: '8' },
    ],
    set: [{ id: 'set-roof', name: 'ROOFTOP', boardId: '1' }],
  } as never;
  p.locations = [
    { id: 'loc-stage', name: 'STAGE A', group: 'Stage' } as never,
    { id: 'loc-b', name: 'STAGE B', group: 'Stage' } as never,
  ];
  const pinned = p.versions[0].rows[0];
  p.versions[0].rows = [
    pinned,
    { id: 'r1', type: 'SCENE', containerId: 1, order: 1, sceneId: 's1', estimatedDuration: 120 } as never,
    { id: 'r2', type: 'SCENE', containerId: 1, order: 2, sceneId: 's2', estimatedDuration: 90 } as never,
    { id: 'db1', type: 'DAYBREAK', containerId: 1, order: 3, daybreakCallTime: '07:30' } as never,
    { id: 'r3', type: 'SCENE', containerId: 1, order: 4, sceneId: 's3', estimatedDuration: 60 } as never,
    { id: 'db2', type: 'DAYBREAK', containerId: 1, order: 5, daybreakCallTime: '08:00' } as never,
    { id: 'r4', type: 'SCENE', containerId: null, order: 6, sceneId: 's4', estimatedDuration: 30 } as never,
    { id: 'r5', type: 'SCENE', containerId: 1, order: 7, sceneId: 's5', estimatedDuration: 45 } as never,
    { id: 'db3', type: 'DAYBREAK', containerId: 1, order: 8, daybreakCallTime: '09:00' } as never,
  ];
  p.crewRoles = [
    { key: 'director', label: 'Director' },
    { key: 'cameraOperator', label: 'Camera Operator' },
    { key: 'gaffer', label: 'Gaffer' },
  ] as never;
  p.crew = {
    director: [{ id: 'c1', name: 'DIRECTOR ONE' }],
    cameraOperator: [{ id: 'c2', name: 'CAM TWO' }],
    gaffer: [{ id: 'c3', name: 'GAFF THREE' }],
  } as never;
  p.crewTemplate = {
    slots: [
      { id: 'slot1', role: 'director', personId: 'c1' },
      { id: 'slot2', role: 'cameraOperator', personId: 'c2' },
      { id: 'slot3', role: 'gaffer', personId: 'c3' },
    ],
  } as never;
  p.budget = templateBudget('blank', { currency: 'GBP', currencySymbol: '£' });
  const category = makeBudgetCategory({ id: 'cat1', number: '1000', name: 'Production', group: 'atl', sort: 0 });
  const account = makeBudgetAccount({ id: 'acc1', categoryId: 'cat1', number: '1100', name: 'Camera', sort: 0 });
  p.budget.categories = [category];
  p.budget.accounts = [account];
  p.budget.versions[0].lines = [
    makeBudgetLine({ id: 'line-cam', accountId: 'acc1', description: 'Camera days', qty: 2, unit: 'unit-day', rateCents: 50000, multiplier: 1, sort: 0 }),
  ];
  p.budget.globals = [{ id: 'g1', symbol: 'CONTINGENCY', value: 10 }];
  return p;
}

export interface CorpusHarnessOptions {
  scope?: Partial<VioletScope>;
  held?: Set<string>;
  inFlight?: boolean;
  clock?: { now: Date };
  selection?: () => ReturnType<typeof getVioletSelection>;
}

export function createCorpusHarness(project: Project, options: CorpusHarnessOptions = {}) {
  let state = { past: [], present: project, future: [], _batchDepth: 0 } as never;
  const clock = options.clock ?? { now: CORPUS_NOW };
  let dispatchCount = 0;
  const control = { failDispatch: false };
  const scope: VioletScope = {
    key: 'project-corpus:sched:cal:schedule',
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
  const navigateCalls: unknown[] = [];
  const deps: VioletDeps = {
    now: () => clock.now,
    getProject: () => (state as { present: Project }).present,
    getScope: () => scope,
    dispatch: action => {
      dispatchCount += 1;
      if (control.failDispatch) throw new Error('Simulated write failure');
      state = reducer(state as never, action) as never;
    },
    navigate: place => { navigateCalls.push(place); },
    getHeldRowIds: () => options.held,
    hasInFlightEdits: () => !!options.inFlight,
    getSelection: options.selection ?? (() => getVioletSelection()),
  };
  return {
    session: new VioletSession(deps),
    scope,
    control,
    clock,
    navigateCalls,
    get project() { return (state as { present: Project }).present; },
    get dispatchCount() { return dispatchCount; },
    get pastLength() { return ((state as unknown as { past?: unknown[] }).past || []).length; },
    setProject(next: Project) { state = { ...(state as object), present: next } as never; },
  };
}

export function lastReplyOf(harness: ReturnType<typeof createCorpusHarness>): VioletReply {
  return harness.session.getHistory().at(-1)!.reply;
}

export type CorpusArea = 'safety' | 'session' | 'domain' | 'financial' | 'conversation' | 'terse' | 'formula';

export interface CorpusEntry {
  id: string;
  area: CorpusArea;
  input: string;
  /** Baseline interpretation classification (kept green as grammar evolves). */
  intent?: string;
  /** Optional reply kind for a fresh-project turn. */
  kind?: VioletReply['kind'];
  /** Reads must never dispatch; write outputs must match this expectation. */
  writes?: 0 | 1;
}

/**
 * Reviewed baseline corpus reconstructed from the adversarial stress-test
 * matrix. Later phases extend the same fixture for terse reads and formulas.
 */
export const VIOLET_CORPUS: CorpusEntry[] = [
  // Regression baseline: familiar commands keep routing and read safety.
  { id: 'base-call', area: 'conversation', input: "What's Day 2's call?", intent: 'day.call', kind: 'answer', writes: 0 },
  { id: 'base-crew', area: 'conversation', input: 'Who is working on Day 2?', intent: 'day.crew', kind: 'answer', writes: 0 },
  { id: 'base-crew-contraction', area: 'conversation', input: "Whos working on day two?", intent: 'day.crew', kind: 'answer', writes: 0 },
  { id: 'base-budget', area: 'financial', input: "What's our budget?", intent: 'budget.total', kind: 'answer', writes: 0 },
  { id: 'base-help', area: 'conversation', input: 'How do I add a line below?', intent: 'help.search', kind: 'answer', writes: 0 },
  { id: 'base-weather', area: 'conversation', input: "What's the weather?", intent: 'unsupported', kind: 'unavailable', writes: 0 },
  { id: 'base-greeting', area: 'conversation', input: 'hi', intent: 'social.greeting', kind: 'answer', writes: 0 },
  { id: 'base-thanks', area: 'conversation', input: 'Thanks!', intent: 'social.thanks', kind: 'answer', writes: 0 },
  { id: 'base-identity', area: 'conversation', input: 'who are you', intent: 'social.identity', kind: 'answer', writes: 0 },
  { id: 'base-role', area: 'conversation', input: 'Who is the director?', intent: 'query.crewRole', kind: 'answer', writes: 0 },
  { id: 'base-performer', area: 'conversation', input: 'who plays MARA?', intent: 'query.castPerformer', kind: 'answer', writes: 0 },
  { id: 'base-list', area: 'conversation', input: 'Which scenes with cast 1?', intent: 'query.scenes', kind: 'answer', writes: 0 },
  { id: 'base-note', area: 'safety', input: 'Add a note to Day 2: Check permits?', intent: 'day.addNote', kind: 'preview', writes: 0 },
  { id: 'base-cancel', area: 'safety', input: 'cancel please', intent: 'cancel', writes: 0 },
  { id: 'base-hesitate', area: 'safety', input: 'wait', intent: 'hesitate', writes: 0 },
  { id: 'base-confirm-question', area: 'safety', input: 'can you confirm?', intent: 'unsupported', writes: 0 },
  // Safety refusals.
  { id: 'safety-crewrole-conditional', area: 'safety', input: 'Create crew role Night Gaffer if available', intent: 'unsupported', kind: 'unavailable', writes: 0 },
  { id: 'safety-crewrole-compound', area: 'safety', input: 'Create crew role Night Gaffer and email everyone', intent: 'unsupported', kind: 'unavailable', writes: 0 },
  { id: 'safety-scene-assignment', area: 'safety', input: 'add cast 1 to scene 2', intent: 'draft.sceneElements', kind: 'unavailable', writes: 0 },
  { id: 'safety-link-set', area: 'domain', input: 'link prop 1 to set 1', intent: 'draft.link', kind: 'unavailable', writes: 0 },
  { id: 'safety-delete-read', area: 'safety', input: 'delete cast 5', intent: 'query.removalImpact', kind: 'answer', writes: 0 },
  { id: 'safety-terse-move', area: 'safety', input: 'move day 2', writes: 0 },
  { id: 'safety-terse-cast', area: 'safety', input: 'cast 5 £500', writes: 0 },
  { id: 'safety-terse-time', area: 'safety', input: 'day 2 7am', writes: 0 },
  { id: 'safety-terse-scene', area: 'safety', input: 'scene 12 day 5', writes: 0 },
  // Domain filters and finance reads.
  { id: 'domain-missing-both', area: 'domain', input: 'Which scenes have no location and no set?', intent: 'query.scenes', kind: 'answer', writes: 0 },
  { id: 'domain-missing-department-date', area: 'domain', input: 'who is working in camera department on Day 2', intent: 'query.departmentCrew', kind: 'answer', writes: 0 },
  { id: 'domain-broken-links', area: 'domain', input: 'Any broken links?', intent: 'query.brokenLinks', kind: 'answer', writes: 0 },
  { id: 'finance-rates-above', area: 'financial', input: 'Who works Day 1 above £500/day?', intent: 'rates.above', kind: 'answer', writes: 0 },
  { id: 'finance-rates-rank', area: 'financial', input: 'Rank cast rates in GBP per day', intent: 'rates.rank', kind: 'answer', writes: 0 },
  { id: 'finance-missing-rates', area: 'financial', input: 'Who is missing a rate?', intent: 'rates.missing', kind: 'answer', writes: 0 },
  { id: 'finance-budget-draft', area: 'financial', input: 'Prepare a budget draft for SHOOT_DAYS at £50/hour', intent: 'budget.draft', kind: 'answer', writes: 0 },
  { id: 'finance-conversion-malformed', area: 'financial', input: "What's 1,2 GBP in USD?", intent: 'convert', kind: 'unavailable', writes: 0 },
  { id: 'finance-conflict-rate', area: 'financial', input: "What's 3 days at 8 hours × £45 USD/hour?", intent: 'calculate', kind: 'unavailable', writes: 0 },
  // Terse/reference fixtures (full execution lands in RM-517–519).
  { id: 'terse-day', area: 'terse', input: 'day 1' },
  { id: 'terse-call', area: 'terse', input: 'day 2 call' },
  { id: 'terse-scene', area: 'terse', input: 'scene 12' },
  { id: 'terse-cast', area: 'terse', input: 'cast 5' },
  { id: 'terse-turnaround', area: 'terse', input: 'turnaround day 2 to 5' },
  // Formula fixtures.
  { id: 'formula-line-ref', area: 'formula', input: 'evaluate @line-cam.Qty * 2', intent: 'calculate', kind: 'answer', writes: 0 },
  { id: 'formula-friendly-ref', area: 'formula', input: 'evaluate @Camera days.Qty * 2', intent: 'calculate', kind: 'answer', writes: 0 },
];

export function classifyCorpusEntry(entry: CorpusEntry) {
  return interpretViolet(entry.input, { allowEdits: true });
}
