/**
 * Violet session — deterministic conversation + guarded execution (RM-484–490).
 * All state is in memory; nothing is persisted. Project handling is injected so
 * the same session runs headless in tests and inside the app's minimal host.
 */
import type { AppPlace } from '../appNav';
import { placeLabel } from '../appNav';
import type { Action } from '../../store/reducer';
import type { BudgetLine, Project } from '../../types';
import { computeBudget } from '../budget/calc';
import { formatMoney } from '../budget/format';
import { formulaSymbols } from '../budget/formula';
import { helpModalForTab, searchHelp, type HelpSearchHit } from '../helpSearch';
import { calculateBudgetLeft, resolveBudgetLine, resolveFriendlyLineRefs } from './budgetQuery';
import { calculateBudgetPercent, calculateExpression, calculateProjectFormula, formatMoneyExact, formatNumber, type BudgetBasis } from './calculate';
import { addDaysToKey, cleanDatePhrase, formatDateKey, localDateKey, resolveDate, resolveTime, type DateResolution } from './dates';
import { interpretViolet, normalizeVioletInput, RATE_CALC_RE, stripDirectAddress } from './interpret';
import { calculateConversion, calculateRateExpression } from './rates';
import { buildPlan, samePlan, type VioletEditRequest, type VioletPlan } from './plans';
import { dayHeading, displayTime, findDay, nonShootOn, resolvePlace, snapshotSchedule } from './project';
import type {
  Interpretation, VioletChoice, VioletMessage, VioletReply, VioletScope,
} from './types';
import { sceneLabel } from '../a11yLabels';
import { violetLabels, type CardAction, type DraftEdit, type VioletCard, type VioletTable } from './cards';
import { ELEMENT_CATEGORIES, getFieldItems } from '../categories';
import {
  categoryLabel, resolveCategoryWord, resolveDayNumber, resolveElementReference,
  resolveSelectedElementReference, sceneHasElement,
  type ElementReference, type ElementResolution,
} from './references';
import {
  brokenLinks, crewForDepartment, daySceneCounts, departmentAssociationLinks, daysForElement, filterScenes,
  linksForElement, locationRevisits, rankElementsByScenes, removalImpact, resolveDepartmentName,
  scenesByNumber, scenesForDay, scenesForElement, sceneInfos, sharedScenes, type SceneInfo,
} from './queries';
import {
  companyMoveBetween, crewCallRows, crewWorkload, dayLocationNames, dayTiming, earliestClock,
  emptyShootDays, explainElementCall, isEarlierClock, longestDays, overrideRows, precallRows,
  turnaroundBetween,
} from './calls';
import {
  aboveThreshold, appearancesWithRates, castRateClassifications, formatRateValue, normalizeRateUnit,
  parseRateThreshold, projectBaseCurrency, rateBasisLabel, rateCompareLabel,
  type AppearanceRateRow, type RateClassification, type RateUnit,
} from './castRates';
import {
  budgetFormulaIssues, compareBudgetVersions, explainLineDependencies, staleQuantityReport,
} from './budgetExplain';
import { compareDaysData, compareScheduleVersions } from './comparisons';
import { productionHealthCheck, type HealthStatus } from './health';
import { getVioletSelection, type VioletSelection } from './selection';

export interface VioletDeps {
  now: () => Date;
  getProject: () => Project | null;
  getScope: () => VioletScope;
  dispatch: (action: Action) => void;
  navigate?: (place: AppPlace) => void;
  /** Optional held-row ids (drag/edit locks) for finer-grained blocking. */
  getHeldRowIds?: () => ReadonlySet<string> | undefined;
  /** True while any surface has uncommitted typed text. */
  hasInFlightEdits?: () => boolean;
  /** Canonical selection published by owning views (or injected in tests). */
  getSelection?: () => VioletSelection | undefined;
  searchHelp?: (query: string, options?: { modal?: string; limit?: number }) => HelpSearchHit[];
}

const PENDING_TTL_MS = 2 * 60 * 1000;

export const VIOLET_EXAMPLES = [
  'What’s tomorrow’s call?',
  'Who’s working tomorrow?',
  'How many shoot days do we have?',
  'What’s our budget?',
  'What’s 15% of our budget?',
  'What’s 15% of 25,000?',
  'Evaluate 3 × 500 with 10% contingency',
  'How do I add a line below?',
  'What does LINK_QTY mean?',
  'Open Day Manager',
  'Set tomorrow’s day call to 07:30',
  'Move scene 12 to Monday',
  'Brief me on tomorrow',
  'Any conflicts this week?',
  "What's Day 2's call?",
  'Who is cast 1?',
  'Which scenes with cast 1 have no location?',
  'What is linked to cast 1?',
];

type EditKind = 'day.setCall' | 'scene.move';
type DateQueryIntent = 'day.call' | 'day.crew' | 'brief.day' | 'brief.conflicts';

type Pending =
  | {
      type: 'edit';
      scopeKey: string;
      createdAt: number;
      kind: EditKind;
      sceneNumber?: string;
      date?: string;
      time?: string;
      rawTime?: string;
      missing: 'date' | 'time';
      question: string;
      choices?: VioletChoice[];
    }
  | {
      type: 'query';
      scopeKey: string;
      createdAt: number;
      intent: DateQueryIntent;
      date?: string;
      range?: string;
      missing: 'date';
      question: string;
      choices?: VioletChoice[];
    };

interface StoredPreview {
  id: string;
  scopeKey: string;
  createdAt: number;
  plan: VioletPlan;
}

interface StoredDraft {
  scopeKey: string;
  createdAt: number;
  messageId: string;
  request: VioletEditRequest;
  time: string;
  cell: string;
  error?: string;
  reviewActionId?: string;
  cancelActionId?: string;
}

type SceneQuerySpec = {
  kind: 'scenesFilter';
  intExt?: string;
  dayNight?: string;
  element?: string;
  exclude?: string;
  missing?: string;
};

type QuerySpec =
  | SceneQuerySpec
  | { kind: 'entityScenes'; element: string }
  | { kind: 'entityDays'; element: string }
  | { kind: 'sceneCount'; element: string }
  | { kind: 'compareScenes'; a: string; b: string }
  | { kind: 'dayCount'; element: string }
  | { kind: 'entityInfo'; element: string }
  | { kind: 'links'; element: string }
  | { kind: 'removalImpact'; element: string }
  | { kind: 'sceneCast'; number: string }
  | { kind: 'sharedScenes'; a: string; b: string }
  | { kind: 'castSetScenes'; ids: string[]; removed?: number }
  | { kind: 'selectedScenes' }
  | { kind: 'dayScenes'; date: string }
  | { kind: 'dayCrew'; date: string }
  | { kind: 'dayCall'; date: string }
  | { kind: 'daySceneCounts'; order?: string }
  | { kind: 'rankElements'; category?: string; order: string }
  | { kind: 'locationRevisits' }
  | { kind: 'departmentCrew'; department: string };

type ActionTarget =
  | { kind: 'pageShootDays'; offset: number }
  | { kind: 'query'; intent: DateQueryIntent; date: string; range?: string }
  | { kind: 'runQuery'; query: QuerySpec; offset?: number; replace?: boolean }
  | { kind: 'openDay'; date: string }
  | { kind: 'apply'; proposalId: string }
  | { kind: 'cancel' }
  | { kind: 'reviewDraft' };

interface VioletContext {
  scopeKey: string;
  lastDayDate?: string;
  lastQuery?: QuerySpec;
  lastResult?: { kind: 'cast'; ids: string[] };
  selectionRevision?: string;
}

const DEICTIC_ELEMENT_RE = /^(?:this|that|the\s+selected|selected)(?:\s+([A-Za-z][A-Za-z &'/]*?))?$/i;

interface StoredAction {
  scopeKey: string;
  createdAt: number;
  target: ActionTarget;
}

const SHOOT_DAYS_PAGE = 8;
const QUERY_PAGE = 8;

function scopeKeyOf(scope: VioletScope): string {
  return scope.key || `${scope.projectId ?? 'none'}:${scope.scheduleVersionId}:${scope.calendarVersionId}:${scope.activeTab}`;
}

/** “evaluate LINK_QTY * 2 for Camera” → expression + line target. */
function splitFormulaLineContext(expr: string): { expression: string; target?: string } {
  const text = expr.trim();
  const match = /^(.*?)\s+(?:for|on)\s+(?:the\s+)?(.+?)(?:\s+line)?\s*$/.exec(text);
  if (!match || !match[1].trim()) return { expression: text };
  return { expression: match[1].trim(), target: match[2].trim() };
}

function money(cents: number, settings: Parameters<typeof formatMoney>[1]): string {
  return formatMoneyExact(cents, settings);
}

export class VioletSession {
  private pending: Pending | null = null;
  private preview: StoredPreview | null = null;
  private draft: StoredDraft | null = null;
  private context: VioletContext | null = null;
  private serial = 0;
  private actionSerial = 0;
  private messages: VioletMessage[] = [];
  private actions = new Map<string, StoredAction>();

  constructor(private deps: VioletDeps) {}

  /** Sanitised copy: only controls owned by live state remain actionable. */
  getHistory(): VioletMessage[] {
    const { key } = this.currentScope();
    this.syncScope(key);
    this.expireContext();
    const last = this.messages[this.messages.length - 1];
    return this.messages.map(message => ({
      ...message,
      reply: message.role === 'violet'
        ? this.presentReply(message.id, message.reply, message.id === last?.id)
        : { ...message.reply },
    }));
  }

  clearContext(): void {
    this.pending = null;
    this.preview = null;
    this.draft = null;
    this.context = null;
  }

  /** Host close / project, version or access change: discard context + transcript. */
  resetConversation(): void {
    this.pending = null;
    this.preview = null;
    this.draft = null;
    this.context = null;
    this.messages = [];
    this.actions.clear();
  }

  private nextId(prefix: string): string {
    this.serial += 1;
    return `${prefix}-${this.serial}`;
  }

  private actionTargets(reply: VioletReply): string[] {
    const ids: string[] = [];
    const add = (action?: CardAction) => { if (action && !action.disabledReason) ids.push(action.id); };
    for (const action of reply.card?.actions || []) add(action);
    const table = reply.card && 'table' in reply.card ? reply.card.table : undefined;
    if (table) {
      add(table.previous);
      add(table.next);
      for (const row of table.rows) add(row.action);
    }
    for (const action of reply.choices || []) ids.push(action.id);
    return ids;
  }

  private issueAction(label: string, target: ActionTarget, disabledReason?: string): CardAction {
    if (disabledReason) return { id: '', label, disabledReason };
    this.actionSerial += 1;
    const id = `act-${this.actionSerial}`;
    const { key } = this.currentScope();
    this.actions.set(id, { scopeKey: key, createdAt: this.nowMs(), target });
    if (this.actions.size > 400) {
      const first = this.actions.keys().next().value;
      if (first) this.actions.delete(first);
    }
    return { id, label };
  }

  private isActionLive(id: string): boolean {
    const stored = this.actions.get(id);
    if (!stored) return false;
    const { key } = this.currentScope();
    if (stored.scopeKey !== key) return false;
    const latest = this.messages[this.messages.length - 1];
    if (latest && latest.role === 'violet' && this.actionTargets(latest.reply).includes(id)) return true;
    // An active review draft keeps its own controls even after a newer
    // informational reply (for example “Review the changed draft first”).
    if (!this.draft) return false;
    const owner = this.messages.find(message => message.id === this.draft!.messageId);
    return !!owner && owner.role === 'violet' && this.actionTargets(owner.reply).includes(id);
  }

  private isChoiceLive(id: string): boolean {
    if (!this.pending) return false;
    const { key } = this.currentScope();
    return this.pending.scopeKey === key && !!this.pending.choices?.some(c => c.id === id);
  }

  /** Strip controls that can no longer act without altering stored facts. */
  private presentReply(messageId: string, source: VioletReply, latest: boolean): VioletReply {
    const reply: VioletReply = JSON.parse(JSON.stringify(source));
    const activePreview = !!this.preview && reply.proposalId === this.preview.id;
    const activeDraft = !!this.draft && this.draft.messageId === messageId;
    if (!latest) delete reply.examples;
    if (reply.choices) {
      reply.choices = reply.choices.filter(choice => latest && this.isChoiceLive(choice.id));
      if (!reply.choices.length) delete reply.choices;
    }
    if (reply.proposalId && !activePreview) delete reply.proposalId;
    if (reply.kind === 'clarify' && activePreview && reply.proposalId) {
      reply.proposalId = this.preview!.id;
    }
    const card = reply.card;
    if (card) {
      const editableReview = activeDraft && card.kind === 'review';
      const previewCard = latest && activePreview && card.kind === 'review';
      const reviewActive = card.kind === 'review' && (editableReview || previewCard);
      if (card.actions) {
        card.actions = card.actions.filter(action => {
          if (card.kind === 'review') {
            if (action.disabledReason) return !!editableReview;
            return !!reviewActive && this.isActionLive(action.id);
          }
          return !action.disabledReason && latest && this.isActionLive(action.id);
        });
        if (!card.actions.length) delete card.actions;
      }
      if (card.kind === 'review') {
        if (!activePreview && !editableReview && !previewCard && !this.isFinalReviewStatus(card.status)) {
          card.status = violetLabels.closed;
        }
      }
      if ('table' in card && card.table) {
        const tableEditable = editableReview || previewCard;
        if (!tableEditable) {
          card.table.columns = card.table.columns.map(column => {
            const { editor: _editor, ...plain } = column;
            return plain;
          });
        }
        card.table.previous = card.table.previous && latest && this.isActionLive(card.table.previous.id)
          ? card.table.previous : undefined;
        card.table.next = card.table.next && latest && this.isActionLive(card.table.next.id)
          ? card.table.next : undefined;
        for (const row of card.table.rows) {
          if (row.action && !(latest && this.isActionLive(row.action.id))) delete row.action;
        }
      }
    }
    return reply;
  }

  private isFinalReviewStatus(status: string): boolean {
    return status === violetLabels.applied || status === violetLabels.cancelled;
  }

  private nowMs(): number {
    return this.deps.now().getTime();
  }

  private currentScope(): { scope: VioletScope; key: string; project: Project | null } {
    const scope = this.deps.getScope();
    return { scope, key: scopeKeyOf(scope), project: this.deps.getProject() };
  }

  private syncScope(key: string): void {
    if (this.pending && this.pending.scopeKey !== key) this.pending = null;
    if (this.preview && this.preview.scopeKey !== key) this.preview = null;
    if (this.draft && this.draft.scopeKey !== key) this.draft = null;
    if (this.context && this.context.scopeKey !== key) this.context = null;
  }

  private readSelection(): VioletSelection {
    return this.deps.getSelection?.() ?? getVioletSelection();
  }

  private selectionRevisionOf(selection: VioletSelection): string {
    if (selection.revision) return selection.revision;
    return [
      [...(selection.sceneIds || [])].sort().join(','),
      selection.dayDate || '',
      selection.daySection ?? '',
      [...(selection.budgetLineIds || [])].sort().join(','),
      selection.element ? `${selection.element.category}:${selection.element.key}` : '',
    ].join('|');
  }

  /** Update/revision-check context against the live selection before a turn. */
  private syncSelection(): VioletSelection {
    const selection = this.readSelection();
    const revision = this.selectionRevisionOf(selection);
    if (this.context) {
      if (this.context.selectionRevision !== undefined && this.context.selectionRevision !== revision) {
        this.context.lastResult = undefined;
        if (this.context.lastQuery?.kind === 'selectedScenes') this.context.lastQuery = undefined;
      }
      this.context.selectionRevision = revision;
    }
    return selection;
  }

  private contextForScope(): VioletContext {
    const { key } = this.currentScope();
    this.syncScope(key);
    if (!this.context) {
      this.context = { scopeKey: key, selectionRevision: this.selectionRevisionOf(this.readSelection()) };
    }
    return this.context;
  }

  private rememberDay(date: string): void {
    const context = this.contextForScope();
    context.lastDayDate = date;
  }

  private rememberQuery(query: QuerySpec): void {
    const context = this.contextForScope();
    context.lastQuery = query;
    if (query.kind === 'dayScenes' || query.kind === 'dayCrew' || query.kind === 'dayCall') context.lastDayDate = query.date;
  }

  private rememberCastResult(ids: string[]): void {
    const context = this.contextForScope();
    context.lastResult = { kind: 'cast', ids };
  }

  private clearCastResult(): void {
    if (this.context) this.context.lastResult = undefined;
  }

  /** Drop ids of cast members that have since been removed from the roster. */
  private reconcileCastIds(ids: string[], project: Project): { ids: string[]; removed: number } {
    const existing = new Set((project.castMembers || []).map(member => String(member.id)));
    const kept = ids.filter(id => existing.has(String(id)));
    return { ids: kept, removed: ids.length - kept.length };
  }

  /** Resolve authored date phrases, relative dates, selected day, last day and Day N. */
  private resolveDateRef(raw: string): DateResolution {
    const text = raw.trim();
    const lower = text.toLowerCase();
    const selection = this.syncSelection();
    if (lower === 'this day' || lower === 'selected day' || lower === 'the selected day') {
      if (selection.dayDate) {
        this.rememberDay(selection.dayDate);
        return { kind: 'resolved', date: selection.dayDate };
      }
      return { kind: 'invalid', message: 'No day is selected. Say a day number such as Day 2, or give a date.' };
    }
    if (lower === 'that day') {
      const date = this.context?.lastDayDate;
      if (date) return { kind: 'resolved', date };
      return { kind: 'invalid', message: 'Which day do you mean? Say a day number such as Day 2, or give a date.' };
    }
    const dayNumber = /^day\s+(\d{1,3})$/i.exec(text);
    if (dayNumber) {
      const project = this.deps.getProject();
      if (!project) return { kind: 'invalid', message: 'Open a project to look up a day number.' };
      const day = resolveDayNumber(snapshotSchedule(project), Number(dayNumber[1]));
      if (!day) return { kind: 'invalid', message: `There is no Day ${dayNumber[1]} in the active schedule.` };
      this.rememberDay(day.date);
      return { kind: 'resolved', date: day.date };
    }
    const res = resolveDate(raw, this.deps.now());
    if (res.kind === 'resolved') this.rememberDay(res.date);
    return res;
  }

  private expireContext(): boolean {
    const now = this.nowMs();
    let expired = false;
    if (this.pending && now - this.pending.createdAt > PENDING_TTL_MS) { this.pending = null; expired = true; }
    if (this.preview && now - this.preview.createdAt > PENDING_TTL_MS) { this.preview = null; expired = true; }
    if (this.draft && now - this.draft.createdAt > PENDING_TTL_MS) { this.draft = null; expired = true; }
    return expired;
  }

  private reply(reply: VioletReply): VioletReply {
    this.messages = [...this.messages.slice(-39), {
      id: this.nextId('msg'), role: 'violet', reply,
    }];
    return reply;
  }

  private replaceLastReply(reply: VioletReply): VioletReply {
    const last = this.messages[this.messages.length - 1];
    if (!last || last.role !== 'violet') return this.reply(reply);
    this.messages = [...this.messages.slice(0, -1), { ...last, reply }];
    return reply;
  }

  private answer(text: string, extra: Partial<VioletReply> = {}): VioletReply {
    return this.reply({ kind: 'answer', text, ...extra });
  }

  private clarify(text: string, choices?: VioletChoice[], extra: Partial<VioletReply> = {}): VioletReply {
    return this.reply({ kind: 'clarify', text, ...(choices ? { choices } : {}), ...extra });
  }

  private unavailable(text: string, extra: Partial<VioletReply> = {}): VioletReply {
    return this.reply({ kind: 'unavailable', text, ...extra });
  }

  private invalid(text: string, extra: Partial<VioletReply> = {}): VioletReply {
    return this.reply({ kind: 'invalid', text, ...extra });
  }

  /** Public entry: interpret and respond to one message. */
  send(raw: string): VioletReply {
    const normalized = normalizeVioletInput(raw);
    const { key, scope, project } = this.currentScope();
    this.syncScope(key);
    this.syncSelection();
    this.expireContext();

    if (!normalized) return this.invalid('Type a question or request.');
    if (raw.length > 500) return this.invalid('That message is too long. Keep Violet requests under 500 characters.');
    this.messages = [...this.messages.slice(-39), {
      id: this.nextId('msg'), role: 'user', reply: { kind: 'answer', text: normalized },
    }];

    const direct = interpretViolet(normalized, { allowEdits: true });

    // An active review draft still requires its own Review action. Typing
    // "yes" explains that; cancel discards it; a new complete request
    // supersedes the local draft without writing to the project.
    if (this.draft) {
      if (direct.intent === 'confirm') return this.unavailable(violetLabels.reviewing);
      if (direct.intent === 'deny' || direct.intent === 'cancel') {
        this.draft = null;
        return this.reply({ kind: 'outcome', text: 'Cancelled. Nothing changed.' });
      }
      if (direct.intent === 'unsupported') return this.unavailable(violetLabels.reviewing);
      this.draft = null;
    }

    // Preview state: yes/no, cancel or a complete new request.
    if (this.preview) {
      if (direct.intent === 'confirm') return this.commitPreview();
      if (direct.intent === 'deny' || direct.intent === 'cancel') {
        this.preview = null;
        return this.reply({ kind: 'outcome', text: 'Cancelled. Nothing changed.' });
      }
      // Unrecognised text never cancels a pending edit. Only a complete new
      // request discards the preview before routing.
      if (direct.intent === 'unsupported') {
        return this.clarify('I still have a preview waiting. Reply “yes” to confirm, “no” to cancel, or ask a new question.', undefined, this.preview ? { proposalId: this.preview.id } : {});
      }
      this.preview = null;
      this.draft = null;
    } else if (this.pending) {
      if (direct.intent === 'cancel' || direct.intent === 'deny') {
        this.pending = null;
        return this.reply({ kind: 'outcome', text: 'Cancelled. Nothing changed.' });
      }
      if (direct.intent === 'confirm') {
        return this.clarify(this.pending.question, this.pending.choices);
      }
      const fragmentReply = this.tryPendingFragment(normalized);
      if (fragmentReply) return fragmentReply;
      // A complete new request cancels the pending question.
      if (direct.intent !== 'unsupported') {
        this.pending = null;
      } else {
        return this.clarify(this.pending?.question || 'Could you give me that again?', this.pending?.choices);
      }
    } else if (direct.intent === 'confirm' || direct.intent === 'deny' || direct.intent === 'cancel') {
      if (this.draft && direct.intent === 'confirm') return this.unavailable(violetLabels.reviewing);
      return this.unavailable(direct.intent === 'confirm' ? 'Nothing is waiting for confirmation.' : 'Nothing to cancel.');
    }

    return this.route(direct, normalized, scope, project, key);
  }

  /** Choose a labelled clarification option. */
  choose(choiceId: string): VioletReply {
    const { key } = this.currentScope();
    this.syncScope(key);
    this.syncSelection();
    const expired = this.expireContext();
    if (!this.pending) {
      return this.unavailable(expired ? 'That question expired. Please ask again.' : 'There is no question waiting for a choice.');
    }
    const choice = this.pending.choices?.find(c => c.id === choiceId);
    if (!choice) return this.unavailable('That choice is no longer available. Ask again.');
    // Keep the chosen label in the visible transcript (value stays session-only).
    this.messages = [...this.messages.slice(-39), {
      id: this.nextId('msg'), role: 'user', reply: { kind: 'answer', text: choice.label },
    }];
    return this.resolvePendingValue(choice.value);
  }

  /** Activate an opaque action owned by the session's latest reply. */
  act(actionId: string): VioletReply {
    const { key, project } = this.currentScope();
    this.syncScope(key);
    this.syncSelection();
    const expired = this.expireContext();
    if (!this.isActionLive(actionId)) {
      return this.unavailable(expired ? violetLabels.expired : 'That action is no longer available. Ask again.');
    }
    const stored = this.actions.get(actionId)!;
    if (stored.scopeKey !== key) return this.unavailable('That action was for another project or view. Ask again.');
    const target = stored.target;
    switch (target.kind) {
      case 'pageShootDays':
        return this.shootDaysReply(target.offset, true);
      case 'query':
        return this.answerDateQuery(target.intent, target.date, target.range);
      case 'runQuery':
        return this.runQuery(target.query, target.offset ?? 0, target.replace ?? false);
      case 'openDay': {
        if (!project) return this.unavailable('Open a project to view this day.');
        const day = findDay(snapshotSchedule(project), target.date);
        if (!day) return this.unavailable('That shoot day is no longer in the active schedule.');
        this.deps.navigate?.({ tab: 'production', sub: 'days', mode: 'manager', daySection: day.sectionIndex });
        return this.answer(`Opening ${dayHeading(day)}.`, {
          navigation: { kind: 'internal', place: { tab: 'production', sub: 'days', mode: 'manager', daySection: day.sectionIndex } },
        });
      }
      case 'apply':
        if (!this.preview || this.preview.id !== target.proposalId) {
          return this.unavailable(`${violetLabels.expired} Nothing was changed.`);
        }
        return this.commitPreview(target.proposalId);
      case 'cancel':
        if (!this.preview && !this.draft) return this.unavailable('Nothing is waiting for confirmation.');
        this.preview = null;
        this.draft = null;
        return this.reply({ kind: 'outcome', text: 'Cancelled. Nothing changed.' });
      case 'reviewDraft':
        return this.reviewDraft();
    }
  }

  /**
   * Edit the active review draft locally (never a project write). Edited
   * values invalidate the proposal until Review rebuilds a fresh plan.
   */
  editDraft(messageId: string, edits: DraftEdit[]): boolean {
    const { key } = this.currentScope();
    this.syncScope(key);
    this.expireContext();
    if (!edits.length) return false;
    const latest = this.messages[this.messages.length - 1];
    const preview = this.preview;
    const activePreview = !!preview && latest?.id === messageId && latest.reply.proposalId === preview.id;
    const draft = this.draft;
    const activeDraft = !!draft && draft.messageId === messageId;
    if (!activePreview && !activeDraft) return false;
    const request = activePreview ? preview!.plan.request : draft!.request;
    if (request.kind !== 'day.setCall') return false;
    // Only the call cell is writable; reject the whole operation if any cell
    // belongs to another row, a protected column or an unknown field.
    for (const edit of edits) {
      if (edit.rowId !== 'call' || edit.key !== 'call') return false;
    }
    const priorCell = activePreview ? displayTime(request.time) : draft!.cell;
    const changed = edits.some(edit => edit.value !== priorCell);
    if (!changed) return false;

    const next: StoredDraft = activeDraft && draft
      ? { ...draft }
      : {
          scopeKey: key, createdAt: this.nowMs(), messageId, request,
          time: request.time, cell: displayTime(request.time),
        };
    if (activePreview) this.preview = null;
    for (const edit of edits) {
      const raw = edit.value.trim();
      const resolved = resolveTime(raw);
      if (resolved.kind === 'resolved') {
        next.time = resolved.time;
        next.request = { ...request, time: resolved.time };
        next.cell = displayTime(resolved.time);
        next.error = undefined;
      } else {
        next.cell = raw;
        next.error = violetLabels.invalidTime;
      }
    }
    next.createdAt = this.nowMs();
    this.draft = next;
    this.updateDraftReply(next);
    return true;
  }

  private updateDraftReply(draft: StoredDraft): void {
    const index = this.messages.findIndex(message => message.id === draft.messageId);
    const owner = index >= 0 ? this.messages[index] : undefined;
    if (!owner || owner.role !== 'violet') return;
    const request = draft.request;
    if (request.kind !== 'day.setCall') return;
    const { project } = this.currentScope();
    const snap = project ? snapshotSchedule(project) : null;
    const day = snap ? findDay(snap, request.date) : undefined;
    const title = day ? dayHeading(day) : formatDateKey(request.date);
    const before = displayTime(day?.callTime || '08:00');
    const after = displayTime(draft.time);
    if (!draft.reviewActionId) draft.reviewActionId = this.issueAction(violetLabels.review, { kind: 'reviewDraft' }).id;
    if (!draft.cancelActionId) draft.cancelActionId = this.issueAction(violetLabels.cancel, { kind: 'cancel' }).id;
    const reviewAction: CardAction = draft.error
      ? { id: '', label: violetLabels.review, disabledReason: violetLabels.invalidTime }
      : { id: draft.reviewActionId, label: violetLabels.review };
    const cancelAction: CardAction = { id: draft.cancelActionId, label: violetLabels.cancel };
    const card: VioletCard = {
      kind: 'review',
      title,
      status: violetLabels.draft,
      changes: [{ id: 'call', label: 'Day call', before, value: after }],
      warnings: draft.error ? [draft.error] : [],
      table: {
        columns: [
          { key: 'day', label: 'Shoot day', width: 230 },
          { key: 'call', label: 'Day call', width: 140, align: 'center', editor: 'time' },
        ],
        rows: [{
          id: 'call',
          cells: { day: title, call: draft.cell },
          ...(draft.error ? { errors: { call: draft.error } } : {}),
        }],
        total: 1, offset: 0, empty: '',
      },
      actions: [reviewAction, cancelAction],
    };
    const { proposalId: _old, ...withoutProposal } = owner.reply;
    this.messages = this.messages.map((message, i) => i === index ? {
      ...message,
      reply: {
        ...withoutProposal,
        kind: 'preview',
        text: draft.error ? 'Check the highlighted time before reviewing.' : `Day call for ${title} is ready to review at ${after}.`,
        card,
      },
    } : message);
  }

  private reviewDraft(): VioletReply {
    const draft = this.draft;
    if (!draft) return this.unavailable(`This preview expired. ${violetLabels.reviewing}`);
    const { scope, project, key } = this.currentScope();
    this.syncScope(key);
    if (!this.draft || this.draft.scopeKey !== key) return this.unavailable(`${violetLabels.closed}. Nothing was changed.`);
    if (this.draft.error) return this.unavailable(`${violetLabels.invalidTime} Nothing was changed.`);
    const gate = this.editGate(scope, project);
    if (gate) {
      this.draft = null;
      return this.unavailable(`${gate} Nothing was changed.`);
    }
    if (!project) {
      this.draft = null;
      return this.unavailable('Open a project before asking Violet to change it. Nothing was changed.');
    }
    const planned = buildPlan(draft.request, project, this.deps.getHeldRowIds?.());
    if ('message' in planned) {
      this.draft = null;
      return this.unavailable(`${planned.message} Nothing was changed.`, planned.details ? { details: planned.details } : {});
    }
    const preview: StoredPreview = {
      id: this.nextId('proposal'), scopeKey: key, createdAt: this.nowMs(), plan: planned.plan,
    };
    this.preview = preview;
    this.draft = null;
    this.pending = null;
    return this.reply(this.previewReply(preview));
  }

  /** Pure date/time input for the pending slot, before general interpretation. */
  private isPurePendingFragment(input: string): boolean {
    const pending = this.pending;
    if (!pending) return false;
    if (pending.missing === 'date') {
      const cleaned = cleanDatePhrase(input);
      return /^(?:today|tomorrow|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun|day\s+\d{1,3}|that day|this day|(?:the )?selected day|\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2})$/i.test(cleaned);
    }
    if (pending.type === 'edit' && pending.missing === 'time') {
      return /^\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?$/i.test(input);
    }
    return false;
  }

  private tryPendingFragment(input: string): VioletReply | null {
    if (!this.pending) return null;
    // Resolve a bracketed date/time answer before any arithmetic rule can see
    // it (an ISO date like 2026-12-21 must answer the question, not subtract).
    if (this.isPurePendingFragment(input)) return this.resolvePendingValue(input);
    const direct = interpretViolet(input, { allowEdits: true });
    if (direct.intent === 'confirm' || direct.intent === 'deny' || direct.intent === 'cancel') return null;
    const choice = this.pending.choices?.find(c =>
      c.id.toLowerCase() === input.toLowerCase()
      || c.label.toLowerCase() === input.toLowerCase()
      || c.value.toLowerCase() === input.toLowerCase());
    if (choice) return this.resolvePendingValue(choice.value);
    if (direct.intent !== 'unsupported') return null;
    return this.resolvePendingValue(input);
  }

  private resolvePendingValue(value: string): VioletReply {
    const pending = this.pending;
    if (!pending) return this.unavailable('That question expired. Please ask again.');
    if (pending.type === 'edit') {
      if (pending.missing === 'date') {
        return this.handleEditDate(pending, value, true);
      }
      return this.handleEditTime(pending, value, true);
    }
    // Query date follow-up
    const res = this.resolveDateRef(value);
    if (res.kind === 'ambiguous') {
      const choices = res.options.map(o => ({ id: this.nextId('choice'), label: o.label, value: o.date }));
      this.pending = { ...pending, createdAt: this.nowMs(), choices };
      return this.clarify('Which date did you mean?', choices);
    }
    if (res.kind !== 'resolved') {
      this.pending = { ...pending, createdAt: this.nowMs() };
      return this.clarify(`${res.kind === 'invalid' ? res.message : 'Which date?'} ${pending.question}`, pending.choices);
    }
    this.pending = null;
    return this.answerDateQuery(pending.intent, res.date, pending.range);
  }

  private route(
    direct: Interpretation,
    input: string,
    scope: VioletScope,
    project: Project | null,
    scopeKey: string,
  ): VioletReply {
    switch (direct.intent) {
      case 'capabilities': {
        const canEditHere = !scope.shared && !scope.readOnly && scope.canEdit;
        return this.answer('Ask about this project, run a calculation or search Help. You’ll review any edits first.', {
          details: ['No AI: answers come from Lemon’s data, Help and formula engine. Edits always show a preview first.'],
          examples: canEditHere ? VIOLET_EXAMPLES : VIOLET_EXAMPLES.filter(example => !/^(?:Set|Move)\b/i.test(example)),
        });
      }
      case 'unsupported': {
        if (direct.reason === 'too_long') return this.invalid('That request is too long. Keep Violet requests under 500 characters.');
        return this.unavailable('I didn’t catch that. Try one of these questions.', { examples: VIOLET_EXAMPLES.slice(0, 4) });
      }
      case 'help.search': {
        const query = direct.slots.query || input;
        const hits = (this.deps.searchHelp || searchHelp)(query, { modal: helpModalForTab(scope.activeTab), limit: 3 });
        if (hits.length === 0) {
          return this.answer(`I could not find a Help entry for “${query}”.`, {
            details: ['Try rephrasing with a term from Lemon, such as “day break”, “LINK_QTY” or “call time”.'],
          });
        }
        const top = hits[0];
        const others = hits.slice(1).filter(h => h.score >= top.score - 8);
        const details: string[] = [];
        if (top.destination) details.push(`Destination: ${placeLabel(top.destination as AppPlace)}`);
        if (others.length > 0) details.push(`Also: ${others.map(h => `${h.title} — ${h.source}`).join('; ')}`);
        return this.answer(`${top.title}: ${top.body}`, { source: top.source, ...(details.length ? { details } : {}) });
      }
      case 'calculate': {
        const split = splitFormulaLineContext(direct.slots.expression || '');
        let expr = split.expression;
        if (/@[^@\n]+?\.(?:qty|rate|mult|total)\b/i.test(expr)) {
          const rewritten = resolveFriendlyLineRefs(expr, project);
          if ('message' in rewritten) {
            return this.unavailable(rewritten.message, rewritten.details ? { details: rewritten.details } : {});
          }
          expr = rewritten.expression;
        }
        const budgetPct = /^(\d+(?:\.\d+)?)%\s+of\s+(?:our|the|my)\s+(?:(total|net|gross|grand)\s+)?budget$/i.exec(expr.trim());
        const budgetBasis: BudgetBasis = budgetPct?.[2]?.toLowerCase() === 'gross' ? 'gross' : 'net';
        const isRatePhrase = RATE_CALC_RE.test(expr.trim());
        let lineContext: BudgetLine | undefined;
        if (split.target && !budgetPct && !isRatePhrase) {
          const lookup = resolveBudgetLine(project, split.target);
          if ('message' in lookup) {
            return this.unavailable(lookup.message, lookup.details ? { details: lookup.details } : {});
          }
          lineContext = lookup.resolved.line;
        }
        const localWords = new Set(['hour', 'hours', 'hr', 'hrs', 'h', 'minute', 'minutes', 'min', 'mins', 'm', 'plus', 'minus', 'with', 'contingency', 'of']);
        const isProjectFormula = !!lineContext
          || /@[A-Za-z0-9_-]+\./.test(expr)
          || /\b(?:HOURS|CONVERT)\s*\(/i.test(expr)
          || formulaSymbols(expr).some(symbol => !localWords.has(symbol.toLowerCase()));
        const outcome = budgetPct
          ? calculateBudgetPercent(budgetPct[1], project, budgetBasis)
          : isRatePhrase
            ? calculateRateExpression(expr, project)
            : isProjectFormula
              ? calculateProjectFormula(expr, project, { line: lineContext })
              : calculateExpression(expr);
        if ('message' in outcome) return this.unavailable(outcome.message);
        return this.answer(outcome.result.display, {
          details: outcome.details, source: outcome.source, result: outcome.result,
          card: { kind: 'value', title: 'Calculation', display: outcome.result.display, steps: outcome.details },
        });
      }
      case 'convert': {
        const outcome = calculateConversion(direct.slots.from || '', direct.slots.to || '', project);
        if ('message' in outcome) return this.unavailable(outcome.message);
        return this.answer(outcome.result.display, {
          details: outcome.details, source: outcome.source, result: outcome.result,
          card: { kind: 'value', title: 'Conversion', display: outcome.result.display, steps: outcome.details },
        });
      }
      case 'budget.left': {
        const outcome = calculateBudgetLeft(direct.slots.target || '', project, { asOf: localDateKey(this.deps.now()) });
        if ('message' in outcome) return this.unavailable(outcome.message, outcome.details ? { details: outcome.details } : {});
        return this.answer(outcome.text, {
          details: outcome.details, source: outcome.source, result: outcome.result,
          card: { kind: 'value', title: 'Remaining balance', display: outcome.result.display, steps: outcome.details },
        });
      }
      case 'budget.percent': {
        const basis: BudgetBasis = direct.slots.basis?.toLowerCase() === 'gross' ? 'gross' : 'net';
        const outcome = calculateBudgetPercent(direct.slots.percent || '', project, basis);
        if ('message' in outcome) return this.unavailable(outcome.message);
        return this.answer(outcome.result.display, {
          details: outcome.details, source: outcome.source, result: outcome.result,
          card: { kind: 'value', title: 'Budget share', display: outcome.result.display, steps: outcome.details },
        });
      }
      case 'budget.total': {
        if (!project) return this.unavailable('Open a project to see its budget.');
        if (!project.budget) return this.unavailable('This project has no budget yet.');
        const model = computeBudget(project);
        if (!model) return this.unavailable('This project has no budget version to read.');
        const basis: BudgetBasis = direct.slots.basis?.toLowerCase().startsWith('gross') ? 'gross' : 'net';
        const t = model.totals;
        const settings = model.settings;
        const net = money(t.netTotalCents, settings);
        const gross = money(t.grossTotalCents, settings);
        const headlineValue = basis === 'gross' ? t.grossTotalCents : t.netTotalCents;
        const headlineLabel = basis === 'gross' ? 'gross' : 'net';
        const headline = basis === 'gross' ? gross : net;
        const details = [
          `Gross estimate: ${gross}`,
          `Estimated incentives: ${money(t.estimatedIncentiveCents, settings)}`,
          `Net estimate: ${net}`,
          ...(t.estimatedIncentiveCents === 0 ? [] : ['Estimated incentives are shown separately from gross.']),
          ...(model.totalsIncomplete ? ['Totals are incomplete: some formula cells have errors.'] : []),
        ];
        return this.answer(`The ${headlineLabel} budget estimate is ${headline}.`, {
          details,
          source: `Budget › ${model.version.name} · ${headlineLabel} estimate${model.totalsIncomplete ? ' (incomplete — formula errors exist)' : ''}`,
          result: { value: headlineValue, display: headline },
          card: {
            kind: 'value', title: basis === 'gross' ? 'Gross estimate' : 'Net estimate', display: headline, steps: details,
            ...(model.totalsIncomplete ? { warnings: ['Totals are incomplete: some formula cells have errors.'] } : {}),
          },
        });
      }
      case 'schedule.shootDays':
        return this.shootDaysReply(0, false);
      case 'day.call':
      case 'day.crew':
      case 'brief.day':
      case 'brief.conflicts':
        return this.handleDateQuery(direct, scope, project, scopeKey);
      case 'query.scenes': {
        const element = direct.slots.element || direct.slots.elementOnly;
        const missing = direct.slots.missing || direct.slots.missingAnd || direct.slots.missingOnly;
        return this.runQuery({
          kind: 'scenesFilter',
          ...(direct.slots.intExt ? { intExt: direct.slots.intExt } : {}),
          ...(direct.slots.dayNight ? { dayNight: direct.slots.dayNight } : {}),
          ...(element ? { element } : {}),
          ...(direct.slots.exclude ? { exclude: direct.slots.exclude } : {}),
          ...(missing ? { missing } : {}),
        });
      }
      case 'query.entityScenes':
        return this.runQuery({ kind: 'entityScenes', element: direct.slots.element || '' });
      case 'query.entityDays':
        return this.runQuery({ kind: 'entityDays', element: direct.slots.element || '' });
      case 'query.sceneCount':
        return this.runQuery({ kind: 'sceneCount', element: direct.slots.element || '' });
      case 'query.compareScenes':
        return this.runQuery({ kind: 'compareScenes', a: direct.slots.a || '', b: direct.slots.b || '' });
      case 'query.entityDayCount':
        return this.runQuery({ kind: 'dayCount', element: direct.slots.element || '' });
      case 'query.daySceneCounts':
        return this.runQuery({ kind: 'daySceneCounts', ...(direct.slots.order ? { order: direct.slots.order } : {}) });
      case 'query.rankElements':
        return this.runQuery({
          kind: 'rankElements',
          ...(direct.slots.category ? { category: direct.slots.category } : {}),
          order: direct.slots.order || 'most',
        });
      case 'query.entityInfo':
        return this.answerEntityInfo(direct.slots.element || '');
      case 'query.sceneCast':
        return this.runQuery({ kind: 'sceneCast', number: direct.slots.number || '' });
      case 'query.links':
        return this.runQuery({ kind: 'links', element: direct.slots.element || '' });
      case 'query.removalImpact':
        return this.runQuery({ kind: 'removalImpact', element: direct.slots.element || '' });
      case 'query.locationRevisits':
        return this.runQuery({ kind: 'locationRevisits' });
      case 'query.departmentCrew':
        return this.runQuery({ kind: 'departmentCrew', department: direct.slots.department || '' });
      case 'query.brokenLinks':
        return this.answerBrokenLinks();
      case 'explain.elementCall':
        return this.answerElementCall(direct);
      case 'explain.dayTiming':
        return this.answerDayTiming(direct.slots.date);
      case 'explain.longestDays':
        return this.answerLongestDays();
      case 'explain.earliestCall':
        return this.answerEarliestCall(direct.slots.date);
      case 'explain.precalls':
        return this.answerPrecalls(direct.slots.date);
      case 'explain.overrides':
        return this.answerOverrides(direct.slots.date);
      case 'explain.turnaround':
        return this.answerTurnaround(direct.slots);
      case 'explain.companyMove':
        return this.answerCompanyMove(direct.slots.a, direct.slots.b);
      case 'explain.crewCalls':
        return this.answerCrewCalls(direct.slots.date || direct.slots.date2);
      case 'explain.crewWorkload':
        return this.answerCrewWorkload();
      case 'explain.emptyDays':
        return this.answerEmptyDays();
      case 'rates.above':
        return this.answerRatesAbove(direct.slots);
      case 'rates.rank':
        return this.answerRatesRank(direct.slots);
      case 'rates.missing':
        return this.answerMissingRates();
      case 'budget.dependencies': {
        const line = direct.slots.line || direct.slots.line2 || direct.slots.line3 || direct.slots.line4 || direct.slots.line5 || '';
        return this.answerBudgetDependencies(line);
      }
      case 'budget.formulaIssues':
        return this.answerBudgetFormulaIssues();
      case 'budget.staleQuantities':
        return this.answerStaleQuantities();
      case 'compare.days':
        return this.answerCompareDays(direct.slots.a || direct.slots.c || '', direct.slots.b || direct.slots.d || '');
      case 'compare.scheduleVersions':
        return this.answerCompareScheduleVersions(
          direct.slots.a || direct.slots.c || direct.slots.e || '',
          direct.slots.b || direct.slots.d || direct.slots.f || '',
        );
      case 'compare.budgetVersions':
        return this.answerCompareBudgetVersions(
          direct.slots.a || direct.slots.c || direct.slots.e || '',
          direct.slots.b || direct.slots.d || direct.slots.f || '',
        );
      case 'health.check':
        return this.answerHealthCheck(direct.slots.date);
      case 'query.sharedScenes':
        return this.runQuery({ kind: 'sharedScenes', a: direct.slots.a || '', b: direct.slots.b || '' });
      case 'query.selected':
        return this.runQuery({ kind: 'selectedScenes' });
      case 'query.dayScenes': {
        const rawDate = direct.slots.date || '';
        const resolved = this.resolveDateRef(rawDate);
        if (resolved.kind !== 'resolved') return this.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day do you mean?');
        return this.runQuery({ kind: 'dayScenes', date: resolved.date });
      }
      case 'query.followup':
        return this.answerFollowup(direct, project, scope);
      case 'navigate': {
        const place = resolvePlace(direct.slots.target || '');
        if (!place) {
          return this.unavailable(`I cannot open “${direct.slots.target || ''}”. I only open known Lemon places.`, {
            examples: ['Open Day Manager', 'Open Budget', 'Open Calendar'],
          });
        }
        this.deps.navigate?.(place);
        return this.answer(`Opening ${placeLabel(place)}.`, { navigation: { kind: 'internal', place } });
      }
      case 'day.setCall': {
        const gate = this.editGate(scope, project);
        if (gate) return this.unavailable(gate);
        return this.handleEditDate({
          type: 'edit', kind: 'day.setCall', scopeKey, createdAt: this.nowMs(), missing: 'date',
          rawTime: direct.slots.time, question: 'Which day should I change the call for?',
        }, direct.slots.date || '', false);
      }
      case 'scene.move': {
        const gate = this.editGate(scope, project);
        if (gate) return this.unavailable(gate);
        const base: Pending = {
          type: 'edit', kind: 'scene.move', sceneNumber: direct.slots.number, scopeKey,
          createdAt: this.nowMs(), missing: 'date', question: `Which existing shoot day should scene ${direct.slots.number} move to?`,
        };
        if (!direct.slots.date) {
          this.pending = base;
          return this.clarify(base.question, undefined, { examples: ['Day 2', 'Monday', '2026-12-21'] });
        }
        return this.handleEditDate(base, direct.slots.date, false);
      }
      default:
        return this.unavailable('I cannot help with that yet.', { examples: VIOLET_EXAMPLES.slice(0, 3) });
    }
  }

  private shootDaysReply(offset: number, replace: boolean): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to count shoot days.');
    const snap = snapshotSchedule(project);
    const days = snap.days;
    const count = days.length;
    if (!Number.isInteger(offset) || offset < 0 || offset % SHOOT_DAYS_PAGE !== 0 || (count > 0 && offset >= count)) {
      return this.unavailable('That page is no longer available. Ask again.');
    }
    const undated = snap.productionSections.filter(s => !snap.sectionDateMap.get(s.index)).length;
    const details: string[] = [];
    if (count > 0) {
      const shown = days.slice(0, 8).map(d => `${dayHeading(d)} (${displayTime(d.callTime)})`);
      details.push(shown.join(' · ') + (count > 8 ? ` · …and ${count - 8} more` : ''));
    }
    if (undated > 0) details.push(`${undated} production section${undated === 1 ? '' : 's'} have no date and are not counted.`);
    if (count === 0) details.push('No production days are scheduled in the active version.');
    const notes: string[] = [];
    if (undated > 0) notes.push(`${undated} production section${undated === 1 ? '' : 's'} have no date and are not counted.`);
    if (count === 0) notes.push('No production days are scheduled in the active version.');
    const rows = days.slice(offset, offset + SHOOT_DAYS_PAGE).map(day => ({
      id: `${day.sectionIndex}:${day.date}`,
      cells: {
        day: dayHeading(day),
        call: displayTime(day.callTime),
        scenes: String(day.scenes.length),
      },
    }));
    const table: VioletTable = {
      columns: [
        { key: 'day', label: 'Shoot day', width: 245 },
        { key: 'call', label: 'Call', width: 110, align: 'center' },
        { key: 'scenes', label: 'Scenes', width: 80, align: 'right' },
      ],
      rows,
      total: count,
      offset,
      ...(offset > 0 ? { previous: this.issueAction(violetLabels.previous, { kind: 'pageShootDays', offset: Math.max(0, offset - SHOOT_DAYS_PAGE) }) } : {}),
      ...(offset + SHOOT_DAYS_PAGE < count ? { next: this.issueAction(violetLabels.next, { kind: 'pageShootDays', offset: offset + SHOOT_DAYS_PAGE }) } : {}),
      empty: violetLabels.empty,
    };
    const reply: VioletReply = {
      kind: 'answer',
      text: count ? `${count} shoot day${count === 1 ? '' : 's'}.` : 'No shoot days have dates yet.',
      details,
      source: `Schedule ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
      result: { value: count, display: String(count) },
      card: { kind: 'collection', title: 'Shoot days', table, ...(notes.length ? { notes } : {}) },
    };
    return replace ? this.replaceLastReply(reply) : this.reply(reply);
  }

  private dayActions(date: string): CardAction[] {
    return [
      this.issueAction(violetLabels.brief, { kind: 'query', intent: 'brief.day', date }),
      this.issueAction(violetLabels.people, { kind: 'query', intent: 'day.crew', date }),
      this.issueAction(violetLabels.day, { kind: 'openDay', date }),
    ];
  }

  private isVioletReply(value: ElementReference | VioletReply): value is VioletReply {
    return typeof value === 'object' && value !== null && 'kind' in value;
  }

  private resolveQueryElement(phrase: string): ElementReference | VioletReply {
    const project = this.deps.getProject();
    if (!project) return this.unavailable('Open a project to answer that question.');
    const raw = phrase.trim();
    const deictic = DEICTIC_ELEMENT_RE.exec(raw);
    if (deictic) {
      const hintRaw = (deictic[1] || '').trim();
      const generic = /^(?:element|elements|item|items|record|one|thing)$/i.test(hintRaw);
      const hintCategory = hintRaw && !generic ? resolveCategoryWord(project, hintRaw) : null;
      if (hintRaw && !generic && !hintCategory) {
        return this.unavailable(`I don't recognise “${hintRaw}” as an element category.`);
      }
      const selection = this.syncSelection();
      if (selection.element) {
        const resolved = resolveSelectedElementReference(project, selection.element);
        if (resolved.kind === 'resolved') {
          if (hintCategory && resolved.ref.category !== hintCategory) {
            return this.unavailable(
              `The selected element is ${resolved.ref.label} (${resolved.ref.categoryLabel}), not a ${categoryLabel(project, hintCategory)}. Select a ${categoryLabel(project, hintCategory)} first.`,
            );
          }
          return resolved.ref;
        }
        if (resolved.kind === 'ambiguous') {
          return this.unavailable(`The selected element matches more than one record.`, {
            details: resolved.options.map(option => `${option.categoryLabel}: ${option.label}`),
          });
        }
        return this.unavailable(resolved.message);
      }
      const recentPhrase = this.recentElementPhrase();
      if (recentPhrase) {
        const resolved = resolveElementReference(project, recentPhrase);
        if (resolved.kind === 'resolved') {
          if (hintCategory && resolved.ref.category !== hintCategory) {
            return this.unavailable(
              `The recent subject is ${resolved.ref.label} (${resolved.ref.categoryLabel}), not a ${categoryLabel(project, hintCategory)}. Select a ${categoryLabel(project, hintCategory)} first.`,
            );
          }
          return resolved.ref;
        }
      }
      return this.unavailable(
        `No element is selected. Select a ${hintCategory ? categoryLabel(project, hintCategory).toLowerCase() : 'cast member or element'} or name it explicitly.`,
      );
    }
    const resolved = resolveElementReference(project, phrase);
    if (resolved.kind === 'resolved') return resolved.ref;
    if (resolved.kind === 'ambiguous') {
      return this.unavailable(`“${phrase}” matches more than one element. Name a category with its Board ID.`, {
        details: resolved.options.map(option => `${option.categoryLabel}: ${option.label}`),
      });
    }
    return this.unavailable(resolved.message);
  }

  private recentElementPhrase(): string | undefined {
    const query = this.context?.lastQuery;
    if (!query) return undefined;
    const phrase = 'element' in query ? query.element : undefined;
    if (typeof phrase === 'string' && phrase && !DEICTIC_ELEMENT_RE.test(phrase.trim())) return phrase;
    return undefined;
  }

  private sceneTableColumns() {
    return [
      { key: 'scene', label: 'Scene', width: 190 },
      { key: 'day', label: 'Shoot day', width: 190 },
      { key: 'intExt', label: 'I/E', width: 55, align: 'center' as const },
      { key: 'dayNight', label: 'D/N', width: 75, align: 'center' as const },
      { key: 'location', label: 'Location', width: 135 },
    ];
  }

  private sceneTableRows(infos: SceneInfo[]) {
    return infos.map(info => ({
      id: info.scene.id,
      cells: {
        scene: sceneLabel(info.scene),
        day: info.day ? dayHeading(info.day) : 'Unplaced',
        intExt: String(info.scene.intExt || '—'),
        dayNight: String(info.scene.dayNight || '—'),
        location: String(info.scene.location || '—').trim() || '—',
      },
    }));
  }

  private sceneQueryReply(input: {
    spec: QuerySpec;
    offset: number;
    title: string;
    text: string;
    infos: SceneInfo[];
    source: string;
    empty: string;
    notes?: string[];
    actions?: CardAction[];
  }): VioletReply {
    const total = input.infos.length;
    if (!Number.isInteger(input.offset) || input.offset < 0 || input.offset % QUERY_PAGE !== 0 || (total > 0 && input.offset >= total)) {
      return this.unavailable('That page is no longer available. Ask again.');
    }
    const rows = this.sceneTableRows(input.infos.slice(input.offset, input.offset + QUERY_PAGE));
    const notes = [...(input.notes || [])];
    const unplaced = input.infos.filter(info => !info.scheduled).length;
    if (total > 0 && unplaced > 0) notes.push(`${unplaced} of these scene${unplaced === 1 ? ' is' : 's are'} unplaced on the stripboard.`);
    const table: VioletTable = {
      columns: this.sceneTableColumns(),
      rows, total, offset: input.offset, empty: input.empty,
      ...(input.offset > 0 ? { previous: this.issueAction(violetLabels.previous, { kind: 'runQuery', query: input.spec, offset: Math.max(0, input.offset - QUERY_PAGE), replace: true }) } : {}),
      ...(input.offset + QUERY_PAGE < total ? { next: this.issueAction(violetLabels.next, { kind: 'runQuery', query: input.spec, offset: input.offset + QUERY_PAGE, replace: true }) } : {}),
    };
    return {
      kind: 'answer', text: input.text, source: input.source,
      card: {
        kind: 'collection', title: input.title, table,
        ...(notes.length ? { notes } : {}),
        ...(input.actions?.length ? { actions: input.actions } : {}),
      },
    };
  }

  private collectionPageReply(input: {
    spec: QuerySpec;
    offset: number;
    title: string;
    text: string;
    columns: VioletTable['columns'];
    rows: VioletTable['rows'];
    source: string;
    empty: string;
    notes?: string[];
    warnings?: string[];
  }): VioletReply {
    const total = input.rows.length;
    if (!Number.isInteger(input.offset) || input.offset < 0 || input.offset % QUERY_PAGE !== 0 || (total > 0 && input.offset >= total)) {
      return this.unavailable('That page is no longer available. Ask again.');
    }
    const table: VioletTable = {
      columns: input.columns,
      rows: input.rows.slice(input.offset, input.offset + QUERY_PAGE),
      total,
      offset: input.offset,
      empty: input.empty,
      ...(input.offset > 0 ? { previous: this.issueAction(violetLabels.previous, { kind: 'runQuery', query: input.spec, offset: Math.max(0, input.offset - QUERY_PAGE), replace: true }) } : {}),
      ...(input.offset + QUERY_PAGE < total ? { next: this.issueAction(violetLabels.next, { kind: 'runQuery', query: input.spec, offset: input.offset + QUERY_PAGE, replace: true }) } : {}),
    };
    return {
      kind: 'answer', text: input.text, source: input.source,
      card: {
        kind: 'collection', title: input.title, table,
        ...(input.notes?.length ? { notes: input.notes } : {}),
        ...(input.warnings?.length ? { warnings: input.warnings } : {}),
      },
    };
  }

  private runQuery(query: QuerySpec, offset = 0, replace = false): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to answer that question.');
    const snap = snapshotSchedule(project);
    let reply: VioletReply;

    if (query.kind === 'scenesFilter') {
      let element: ElementReference | undefined;
      if (query.element) {
        const resolved = this.resolveQueryElement(query.element);
        if (this.isVioletReply(resolved)) return resolved;
        element = resolved;
      }
      let exclude: ElementReference | undefined;
      let excludeMissing: string | undefined;
      if (query.exclude) {
        const exLower = query.exclude.toLowerCase().replace(/^(?:a|an|the)\s+/, '').trim();
        if (exLower === 'location' || exLower === 'set') excludeMissing = exLower;
        else {
          const resolved = this.resolveQueryElement(query.exclude);
          if (this.isVioletReply(resolved)) return resolved;
          exclude = resolved;
        }
      }
      const missing = (query.missing || excludeMissing)?.toLowerCase();
      let infos = filterScenes(project, snap, {
        ...(query.intExt ? { intExt: /^(?:ext|exterior)/i.test(query.intExt) ? 'EXT' : 'INT' } : {}),
        ...(query.dayNight ? { dayNight: query.dayNight } : {}),
        ...(element ? { withElement: element } : {}),
        ...(exclude ? { excludeElement: exclude } : {}),
        ...(missing === 'location' ? { withoutLocation: true } : {}),
      });
      if (missing === 'set') infos = infos.filter(info => !String(info.scene.set || '').trim());
      const intWord = query.intExt ? (/^(?:ext|exterior)/i.test(query.intExt) ? 'exterior' : 'interior') : '';
      const adj = [intWord, query.dayNight?.toLowerCase()].filter(Boolean).join(' ');
      const withPart = element ? ` with ${element.label}` : '';
      const excludePart = exclude ? ` without ${exclude.label}` : '';
      const missingPart = missing ? ` with no ${missing}` : '';
      const text = infos.length
        ? `${infos.length} ${adj ? `${adj} ` : ''}scene${infos.length === 1 ? '' : 's'}${withPart}${excludePart}${missingPart}.`
        : `No ${adj ? `${adj} ` : ''}scenes${withPart}${excludePart}${missingPart} found.`;
      reply = this.sceneQueryReply({
        spec: query, offset,
        title: [adj ? adj[0].toUpperCase() + adj.slice(1) : '', 'scenes'].join(' ').trim(),
        text, infos, empty: 'No scenes match those filters.',
        source: `Breakdown / Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
      });
    } else if (query.kind === 'entityScenes') {
      const resolved = this.resolveQueryElement(query.element);
      if (this.isVioletReply(resolved)) return resolved;
      const infos = scenesForElement(project, snap, resolved);
      reply = this.sceneQueryReply({
        spec: query, offset,
        title: `${resolved.label} · Scenes`,
        text: infos.length
          ? `${resolved.label} appears in ${infos.length} scene${infos.length === 1 ? '' : 's'}.`
          : `No scene includes ${resolved.label}.`,
        infos, empty: 'No scenes include this element.',
        source: `Breakdown / Schedule › ${snap.versionName}`,
      });
    } else if (query.kind === 'entityDays') {
      const resolved = this.resolveQueryElement(query.element);
      if (this.isVioletReply(resolved)) return resolved;
      const days = daysForElement(project, snap, resolved);
      if (!Number.isInteger(offset) || offset < 0 || offset % QUERY_PAGE !== 0 || (days.length > 0 && offset >= days.length)) {
        return this.unavailable('That page is no longer available. Ask again.');
      }
      const rows = days.slice(offset, offset + QUERY_PAGE).map(day => ({
        id: `${day.sectionIndex}:${day.date}`,
        cells: { day: dayHeading(day), call: displayTime(day.callTime), scenes: String(day.scenes.length) },
      }));
      const table: VioletTable = {
        columns: [
          { key: 'day', label: 'Shoot day', width: 260 },
          { key: 'call', label: 'Call', width: 110, align: 'center' },
          { key: 'scenes', label: 'Scenes', width: 80, align: 'right' },
        ],
        rows, total: days.length, offset, empty: 'No shoot days include this element.',
        ...(offset > 0 ? { previous: this.issueAction(violetLabels.previous, { kind: 'runQuery', query, offset: Math.max(0, offset - QUERY_PAGE), replace: true }) } : {}),
        ...(offset + QUERY_PAGE < days.length ? { next: this.issueAction(violetLabels.next, { kind: 'runQuery', query, offset: offset + QUERY_PAGE, replace: true }) } : {}),
      };
      reply = {
        kind: 'answer',
        text: days.length
          ? `${resolved.label} works on ${days.length} shoot day${days.length === 1 ? '' : 's'}.`
          : `${resolved.label} is not scheduled on any shoot day.`,
        source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
        card: { kind: 'collection', title: `${resolved.label} · Shooting days`, table },
      };
    } else if (query.kind === 'sceneCount') {
      const resolved = this.resolveQueryElement(query.element);
      if (this.isVioletReply(resolved)) return resolved;
      const infos = scenesForElement(project, snap, resolved);
      const unplaced = infos.filter(info => !info.scheduled).length;
      const scheduled = infos.length - unplaced;
      const steps = [`${scheduled} scheduled on a shoot day`, `${unplaced} unplaced on the stripboard`];
      reply = {
        kind: 'answer',
        text: `${resolved.label} appears in ${infos.length} scene${infos.length === 1 ? '' : 's'}.`,
        source: `Breakdown / Schedule › ${snap.versionName}`,
        result: { value: infos.length, display: String(infos.length) },
        card: { kind: 'value', title: `${resolved.label} · Scenes`, display: String(infos.length), steps },
      };
    } else if (query.kind === 'compareScenes') {
      const first = this.resolveQueryElement(query.a);
      if (this.isVioletReply(first)) return first;
      const second = this.resolveQueryElement(query.b);
      if (this.isVioletReply(second)) return second;
      const firstScenes = scenesForElement(project, snap, first);
      const secondScenes = scenesForElement(project, snap, second);
      const shared = sharedScenes(project, snap, [first, second]).length;
      const diff = firstScenes.length - secondScenes.length;
      const text = diff === 0
        ? `${first.label} and ${second.label} each appear in ${firstScenes.length} scene${firstScenes.length === 1 ? '' : 's'} (${shared} shared).`
        : diff > 0
          ? `${first.label} has ${diff} more scene${diff === 1 ? '' : 's'} than ${second.label} (${firstScenes.length} vs ${secondScenes.length}; ${shared} shared).`
          : `${second.label} has ${-diff} more scene${diff === -1 ? '' : 's'} than ${first.label} (${secondScenes.length} vs ${firstScenes.length}; ${shared} shared).`;
      const rows = [first, second].map((ref, index) => ({
        id: `${ref.category}:${ref.key}`,
        cells: {
          element: ref.label,
          category: ref.categoryLabel,
          boardId: ref.boardId || '—',
          scenes: String((index === 0 ? firstScenes : secondScenes).length),
          days: String(daysForElement(project, snap, ref).length),
        },
      }));
      reply = this.collectionPageReply({
        spec: query, offset: 0,
        title: `${first.label} vs ${second.label} · Scenes`,
        text, rows,
        columns: [
          { key: 'element', label: 'Element', width: 170 },
          { key: 'category', label: 'Category', width: 110 },
          { key: 'boardId', label: 'Board ID', width: 70, align: 'center' },
          { key: 'scenes', label: 'Scenes', width: 65, align: 'right' },
          { key: 'days', label: 'Days', width: 55, align: 'right' },
        ],
        source: `Breakdown / Schedule › ${snap.versionName}`,
        empty: 'No scenes include these elements.',
        notes: [`${shared} scene${shared === 1 ? '' : 's'} include both elements.`],
      });
    } else if (query.kind === 'dayCount') {
      const resolved = this.resolveQueryElement(query.element);
      if (this.isVioletReply(resolved)) return resolved;
      const days = daysForElement(project, snap, resolved);
      reply = {
        kind: 'answer',
        text: days.length
          ? `${resolved.label} works on ${days.length} shoot day${days.length === 1 ? '' : 's'}.`
          : `${resolved.label} is not scheduled on any shoot day.`,
        source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
        result: { value: days.length, display: String(days.length) },
        card: {
          kind: 'value', title: `${resolved.label} · Shoot days`, display: String(days.length),
          steps: days.slice(0, 8).map(day => dayHeading(day)),
          ...(days.length > 8 ? { notes: [`Showing the first 8 of ${days.length} shoot days.`] } : {}),
        },
      };
    } else if (query.kind === 'daySceneCounts') {
      const stats = daySceneCounts(snap);
      const orderRaw = (query.order || '').toLowerCase();
      const order = orderRaw ? (/few|least/.test(orderRaw) ? 'fewest' : 'most') : null;
      let sorted = stats;
      let text: string;
      if (!stats.length) {
        text = 'No shoot days are scheduled in the active version.';
      } else if (order) {
        const extreme = order === 'fewest'
          ? Math.min(...stats.map(stat => stat.scenes))
          : Math.max(...stats.map(stat => stat.scenes));
        const tied = stats.filter(stat => stat.scenes === extreme);
        if (stats.every(stat => stat.scenes === 0)) {
          text = 'Every shoot day has 0 scenes.';
        } else if (tied.length === stats.length) {
          text = `Every shoot day is tied with ${extreme} scene${extreme === 1 ? '' : 's'}.`;
        } else if (tied.length > 1) {
          text = `${tied.length} shoot days are tied for the ${order} scenes with ${extreme}: ${tied.map(stat => dayHeading(stat.day)).join(', ')}.`;
        } else {
          text = `${dayHeading(tied[0].day)} has the ${order} scenes (${extreme}).`;
        }
        sorted = stats.slice().sort((a, b) => order === 'fewest'
          ? a.scenes - b.scenes || a.day.chronoDay - b.day.chronoDay
          : b.scenes - a.scenes || a.day.chronoDay - b.day.chronoDay);
      } else {
        text = `${stats.length} shoot day${stats.length === 1 ? '' : 's'} grouped by scene count.`;
      }
      const rows = sorted.map(stat => ({
        id: `${stat.day.sectionIndex}:${stat.day.date}`,
        cells: {
          day: dayHeading(stat.day),
          scenes: String(stat.scenes),
          cast: String(stat.cast),
          crew: String(stat.crew),
        },
      }));
      reply = this.collectionPageReply({
        spec: query, offset,
        title: order ? `Scenes per day · ${order}` : 'Scenes per day',
        text, rows,
        columns: [
          { key: 'day', label: 'Shoot day', width: 230 },
          { key: 'scenes', label: 'Scenes', width: 70, align: 'right' },
          { key: 'cast', label: 'Cast', width: 60, align: 'right' },
          { key: 'crew', label: 'Crew', width: 60, align: 'right' },
        ],
        source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
        empty: 'No shoot days are scheduled in the active version.',
      });
    } else if (query.kind === 'rankElements') {
      const rawCategory = (query.category || '').trim();
      let categories: string[];
      if (!rawCategory) categories = ['cast'];
      else if (/^(?:elements?|items?)$/i.test(rawCategory)) {
        categories = [...ELEMENT_CATEGORIES.map(c => c.key), ...(project.customCategories || []).map(c => c.key)];
      } else {
        const resolvedCategory = resolveCategoryWord(project, rawCategory);
        if (!resolvedCategory) {
          return this.unavailable(`I don't recognise “${rawCategory}” as an element category.`, {
            details: ['Try cast, props, sets, vehicles, wardrobe, makeup, art dept or another element category.'],
          });
        }
        categories = resolvedCategory === 'element'
          ? [...ELEMENT_CATEGORIES.map(c => c.key), ...(project.customCategories || []).map(c => c.key)]
          : [resolvedCategory];
      }
      const order = /few|least/i.test(query.order || '') ? 'fewest' : 'most';
      const ranked = rankElementsByScenes(project, snap, categories, order);
      let text: string;
      if (!ranked.length) {
        text = 'No matching elements are defined in this project.';
      } else {
        const top = ranked[0].scenes;
        if (top === 0) {
          const allZero = ranked.every(row => row.scenes === 0);
          text = allZero
            ? 'No matching element appears in any scene.'
            : `${ranked.filter(row => row.scenes === 0).length} element${ranked.filter(row => row.scenes === 0).length === 1 ? '' : 's'} appear in 0 scenes.`;
        } else {
          const tied = ranked.filter(row => row.scenes === top);
          text = tied.length > 1
            ? `${tied.length} elements are tied for the ${order} scenes with ${top}: ${tied.map(row => `${row.ref.label} (${row.ref.categoryLabel})`).join(', ')}.`
            : `${tied[0].ref.label} appears in the ${order} scenes (${top}).`;
        }
      }
      const rows = ranked.map(row => ({
        id: `${row.ref.category}:${row.ref.key}`,
        cells: {
          element: row.ref.label,
          category: row.ref.categoryLabel,
          boardId: row.ref.boardId || '—',
          scenes: String(row.scenes),
          days: String(row.days),
        },
      }));
      reply = this.collectionPageReply({
        spec: query, offset,
        title: `Elements by scenes · ${order}`,
        text, rows,
        columns: [
          { key: 'element', label: 'Element', width: 170 },
          { key: 'category', label: 'Category', width: 110 },
          { key: 'boardId', label: 'Board ID', width: 70, align: 'center' },
          { key: 'scenes', label: 'Scenes', width: 65, align: 'right' },
          { key: 'days', label: 'Days', width: 55, align: 'right' },
        ],
        source: `Breakdown / Schedule › ${snap.versionName}`,
        empty: 'No matching elements are defined in this project.',
      });
    } else if (query.kind === 'locationRevisits') {
      const revisits = locationRevisits(project, snap);
      const rows = revisits.map((revisit, index) => ({
        id: `${index}:${revisit.location}`,
        cells: {
          location: revisit.location,
          days: String(revisit.dates.length),
          scenes: String(revisit.scenes),
          dates: revisit.dates.map(date => {
            const day = snap.days.find(candidate => candidate.date === date);
            return day ? dayHeading(day) : date;
          }).join('; '),
        },
      }));
      reply = this.collectionPageReply({
        spec: query, offset,
        title: 'Location revisits',
        text: rows.length
          ? `${rows.length} location${rows.length === 1 ? ' is' : 's are'} used on more than one shoot day.`
          : 'No location is used on more than one shoot day.',
        rows,
        columns: [
          { key: 'location', label: 'Location', width: 150 },
          { key: 'days', label: 'Days', width: 55, align: 'right' },
          { key: 'scenes', label: 'Scenes', width: 65, align: 'right' },
          { key: 'dates', label: 'Shoot days', width: 260 },
        ],
        source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
        empty: 'No location is used on more than one shoot day.',
        notes: ['Counts scheduled scene locations across distinct shoot days.'],
      });
    } else if (query.kind === 'departmentCrew') {
      const resolution = resolveDepartmentName(project, query.department);
      if (resolution.kind === 'ambiguous') {
        return this.unavailable(`“${query.department}” matches more than one crew department.`, {
          details: resolution.matches,
        });
      }
      if (resolution.kind === 'not_found') {
        return this.unavailable(`No crew department matches “${query.department}”.`);
      }
      const department = resolution.name;
      const crew = crewForDepartment(project, department);
      const associations = departmentAssociationLinks(project, department);
      const rows = crew.map(entry => ({
        id: entry.personId,
        cells: {
          role: entry.role,
          name: entry.name,
          contact: entry.email || entry.phone || '—',
        },
      }));
      const notes = [
        'Department tags on elements are associations and do not propagate into scenes.',
        ...(associations.length
          ? [`${associations.length} element link${associations.length === 1 ? '' : 's'} tagged ${department}: ${associations.map(link => link.label).join(', ')}.`]
          : []),
      ];
      const warnings = associations.filter(link => link.dangling).map(link => `Dangling department link: ${link.label}`);
      reply = this.collectionPageReply({
        spec: query, offset,
        title: `${department} · Crew`,
        text: crew.length
          ? `${crew.length} crew member${crew.length === 1 ? '' : 's'} in ${department}.`
          : `No crew are assigned to ${department}.`,
        rows,
        columns: [
          { key: 'role', label: 'Role', width: 190 },
          { key: 'name', label: 'Crew', width: 190 },
          { key: 'contact', label: 'Contact', width: 170 },
        ],
        source: `Crew › ${project.title || 'project'}`,
        empty: 'No crew are assigned to this department.',
        notes,
        ...(warnings.length ? { warnings } : {}),
      });
    } else if (query.kind === 'sceneCast') {
      const matches = scenesByNumber(project, query.number);
      if (matches.length === 0) return this.unavailable(`I could not find scene ${query.number} in this project.`);
      if (matches.length > 1) {
        return this.unavailable(`Scene ${query.number} appears more than once. I will not guess which one.`, {
          details: matches.map(scene => `${sceneLabel(scene)} — ${scene.description || 'no description'}`),
        });
      }
      const scene = matches[0];
      const day = snap.days.find(candidate => candidate.scenes.some(entry => entry.scene?.id === scene.id));
      const castIds = getFieldItems('cast', scene.cast, project.customCategories);
      const members = project.castMembers || [];
      const rows = castIds.map(id => {
        const member = members.find(m => String(m.id) === id);
        return {
          id,
          cells: {
            id: member ? String(member.id) : id,
            name: member?.name || 'Unknown cast',
            performer: member?.performer || '—',
          },
        };
      });
      const notes = [
        ...(scene.description ? [scene.description] : []),
        day ? `Scheduled: ${dayHeading(day)}` : 'Unplaced on the stripboard',
      ];
      this.rememberCastResult(rows.map(row => row.id));
      reply = {
        kind: 'answer',
        text: rows.length
          ? `${rows.length} cast member${rows.length === 1 ? '' : 's'} tagged in ${sceneLabel(scene)}.`
          : `No cast is tagged in ${sceneLabel(scene)}.`,
        source: `Breakdown › Scene ${scene.sceneNumber}`,
        card: {
          kind: 'collection', title: sceneLabel(scene),
          table: {
            columns: [
              { key: 'id', label: 'Board ID', width: 70, align: 'center' },
              { key: 'name', label: 'Cast', width: 190 },
              { key: 'performer', label: 'Performer', width: 170 },
            ],
            rows, total: rows.length, offset: 0, empty: 'No cast is tagged in this scene.',
          },
          notes,
        },
      };
    } else if (query.kind === 'links') {
      const resolved = this.resolveQueryElement(query.element);
      if (this.isVioletReply(resolved)) return resolved;
      const rows = linksForElement(project, resolved);
      const outgoing = rows.filter(row => row.direction === 'out').length;
      const incoming = rows.filter(row => row.direction === 'in').length;
      const dangling = rows.filter(row => row.dangling);
      reply = {
        kind: 'answer',
        text: rows.length
          ? `${resolved.label} has ${outgoing} outgoing and ${incoming} incoming link${rows.length === 1 ? '' : 's'}.`
          : `${resolved.label} has no links.`,
        source: `Links › ${project.title || 'project'}`,
        card: {
          kind: 'collection', title: `${resolved.label} · Links`,
          table: {
            columns: [
              { key: 'direction', label: 'Direction', width: 85 },
              { key: 'target', label: 'Linked record', width: 245 },
              { key: 'kind', label: 'Kind', width: 95 },
              { key: 'effect', label: 'Effect', width: 115 },
            ],
            rows: rows.map(row => ({
              id: row.id + row.direction,
              cells: {
                direction: row.direction === 'out' ? 'Outgoing' : 'Incoming',
                target: row.target,
                kind: row.kind,
                effect: row.propagation ? 'Propagates' : 'Association',
              },
            })),
            total: rows.length, offset: 0, empty: 'No links are recorded for this element.',
          },
          notes: ['Only element → element links propagate into scenes. Crew, department and location links are associations.'],
          ...(dangling.length ? { warnings: dangling.map(row => `Dangling link target: ${row.target}`) } : {}),
        },
      };
    } else if (query.kind === 'removalImpact') {
      const resolved = this.resolveQueryElement(query.element);
      if (this.isVioletReply(resolved)) return resolved;
      const impact = removalImpact(project, resolved);
      const rows = [...impact.outgoing, ...impact.incoming];
      const infos = scenesForElement(project, snap, resolved);
      const unplaced = infos.filter(info => !info.scheduled).length;
      const dangling = rows.filter(row => row.dangling);
      const notes = [
        `Read-only impact preview. ${resolved.label} is not changed or removed.`,
        `${infos.length} scene${infos.length === 1 ? '' : 's'} reference ${resolved.label}${unplaced ? ` (${unplaced} unplaced on the stripboard)` : ''}.`,
        'Removal stays in the existing element editor after its normal confirmation.',
      ];
      reply = {
        kind: 'answer',
        text: `Removing ${resolved.label} would affect ${rows.length} link${rows.length === 1 ? '' : 's'} and ${infos.length} scene${infos.length === 1 ? '' : 's'}. Nothing was changed.`,
        source: `Links / Breakdown › ${project.title || 'project'}`,
        card: {
          kind: 'collection', title: `${resolved.label} · Removal impact`,
          table: {
            columns: [
              { key: 'direction', label: 'Direction', width: 85 },
              { key: 'target', label: 'Linked record', width: 245 },
              { key: 'kind', label: 'Kind', width: 95 },
              { key: 'effect', label: 'Effect', width: 115 },
            ],
            rows: rows.map(row => ({
              id: row.id + row.direction,
              cells: {
                direction: row.direction === 'out' ? 'Outgoing' : 'Incoming',
                target: row.target,
                kind: row.kind,
                effect: row.propagation ? 'Propagates' : 'Association',
              },
            })),
            total: rows.length, offset: 0, empty: 'No links reference this element.',
          },
          notes,
          ...(dangling.length ? { warnings: dangling.map(row => `Dangling link target: ${row.target}`) } : {}),
        },
      };
    } else if (query.kind === 'sharedScenes') {
      const first = this.resolveQueryElement(query.a);
      if (this.isVioletReply(first)) return first;
      const second = this.resolveQueryElement(query.b);
      if (this.isVioletReply(second)) return second;
      const infos = sharedScenes(project, snap, [first, second]);
      reply = this.sceneQueryReply({
        spec: query, offset,
        title: `${first.label} & ${second.label} · Shared scenes`,
        text: infos.length
          ? `${infos.length} scene${infos.length === 1 ? '' : 's'} include both ${first.label} and ${second.label}.`
          : `No scenes include both ${first.label} and ${second.label}.`,
        infos, empty: 'No shared scenes found.',
        source: `Breakdown / Schedule › ${snap.versionName}`,
      });
    } else if (query.kind === 'castSetScenes') {
      const infos = sceneInfos(project, snap).filter(info => {
        const cast = getFieldItems('cast', info.scene.cast, project.customCategories);
        return cast.some(id => query.ids.includes(id));
      });
      const notes = query.removed
        ? [`${query.removed} previously listed cast member${query.removed === 1 ? ' is' : 's are'} no longer in the project.`]
        : [];
      reply = this.sceneQueryReply({
        spec: query, offset,
        title: 'Scenes with those cast members',
        text: infos.length
          ? `${infos.length} scene${infos.length === 1 ? '' : 's'} include that cast selection.`
          : 'No scenes include that cast selection.',
        infos, empty: 'No scenes include that cast selection.',
        source: `Breakdown / Schedule › ${snap.versionName}`,
        ...(notes.length ? { notes } : {}),
      });
    } else if (query.kind === 'selectedScenes') {
      const selection = this.syncSelection();
      const wanted = selection.sceneIds || [];
      if (!wanted.length) return this.unavailable('No scenes are selected. Select scene strips or rows first.');
      const infoById = new Map(sceneInfos(project, snap).map(info => [info.scene.id, info]));
      const found = wanted.map(id => infoById.get(id)).filter((info): info is SceneInfo => !!info);
      const missing = wanted.length - found.length;
      if (!found.length) return this.unavailable('The selected scenes are no longer in the active project.');
      reply = this.sceneQueryReply({
        spec: query, offset,
        title: 'Selected scenes',
        text: `${found.length} selected scene${found.length === 1 ? '' : 's'}.`,
        infos: found, empty: 'No scenes are selected.',
        source: `Schedule › ${snap.versionName}`,
        ...(missing > 0 ? { notes: [`${missing} selected scene${missing === 1 ? ' is' : 's are'} no longer in the active project.`] } : {}),
      });
    } else if (query.kind === 'dayScenes') {
      const day = findDay(snap, query.date);
      if (!day) return this.answerNoDay(project, query.date);
      const infos = scenesForDay(project, day);
      reply = this.sceneQueryReply({
        spec: query, offset,
        title: dayHeading(day),
        text: `${dayHeading(day)} has ${infos.length} scene${infos.length === 1 ? '' : 's'} scheduled.`,
        infos, empty: 'No scenes are scheduled for this day.',
        source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
        actions: this.dayActions(query.date),
      });
      this.rememberDay(query.date);
    } else if (query.kind === 'dayCrew') {
      return this.answerDateQuery('day.crew', query.date);
    } else if (query.kind === 'dayCall') {
      return this.answerDateQuery('day.call', query.date);
    } else if (query.kind === 'entityInfo') {
      return this.answerEntityInfo(query.element);
    } else {
      return this.unavailable('I cannot answer that query yet.');
    }
    this.rememberQuery(query);
    return replace ? this.replaceLastReply(reply) : this.reply(reply);
  }

  private castTableRows(entries: { key: string; boardId?: string; name: string; performer?: string }[]) {
    return entries.map(entry => ({
      id: entry.key,
      cells: {
        id: entry.boardId || entry.key,
        name: entry.name,
        performer: entry.performer || '—',
      },
    }));
  }

  private dayCastRows(day: ReturnType<typeof findDay>) {
    if (!day) return [];
    return day.cast.map(entry => ({
      key: entry.key,
      boardId: entry.boardId || entry.key,
      name: entry.name,
      performer: entry.performer,
    }));
  }

  private castCollectionReply(input: {
    title: string; text: string; rows: ReturnType<VioletSession['castTableRows']>;
    empty: string; source: string; actions?: CardAction[]; notes?: string[];
  }): VioletReply {
    return {
      kind: 'answer', text: input.text, source: input.source,
      card: {
        kind: 'collection', title: input.title,
        table: {
          columns: [
            { key: 'id', label: 'Board ID', width: 70, align: 'center' },
            { key: 'name', label: 'Cast', width: 190 },
            { key: 'performer', label: 'Performer', width: 170 },
          ],
          rows: input.rows, total: input.rows.length, offset: 0, empty: input.empty,
        },
        ...(input.notes?.length ? { notes: input.notes } : {}),
        ...(input.actions?.length ? { actions: input.actions } : {}),
      },
    };
  }

  private answerEntityInfo(phrase: string): VioletReply {
    const resolved = this.resolveQueryElement(phrase);
    if (this.isVioletReply(resolved)) return resolved;
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to answer that question.');
    const snap = snapshotSchedule(project);
    const scenes = scenesForElement(project, snap, resolved);
    const days = daysForElement(project, snap, resolved);
    const links = linksForElement(project, resolved);
    this.rememberQuery({ kind: 'entityInfo', element: phrase });
    if (resolved.category === 'cast') this.rememberCastResult([resolved.key]);
    else this.clearCastResult();
    return this.answer(`${resolved.label} — ${resolved.categoryLabel}.`, {
      source: `Breakdown / Schedule › ${snap.versionName}`,
      card: {
        kind: 'record', title: `${resolved.label} · ${resolved.categoryLabel}`,
        facts: [
          { id: 'name', label: 'Name', value: resolved.name || '—' },
          { id: 'category', label: 'Category', value: resolved.categoryLabel },
          { id: 'boardId', label: 'Board ID', value: resolved.boardId || 'Not numbered' },
          { id: 'scenes', label: 'Scenes', value: String(scenes.length) },
          { id: 'days', label: 'Shoot days', value: String(days.length) },
          { id: 'links', label: 'Links', value: String(links.length) },
        ],
      },
    });
  }

  private dayGroupReply(date: string, group: 'cast' | 'crew'): VioletReply {
    const { project, scope } = this.currentScope();
    if (!project) return this.unavailable('Open a project to answer that question.');
    const snap = snapshotSchedule(project);
    const day = findDay(snap, date);
    if (!day) return this.answerNoDay(project, date);
    this.rememberDay(date);
    this.rememberQuery({ kind: 'dayCrew', date });
    const source = `Production › Day Manager › ${dayHeading(day)} · ${project.title || 'project'}`;
    if (group === 'cast') {
      const entries = this.dayCastRows(day);
      this.rememberCastResult(entries.map(entry => entry.key));
      return this.reply(this.castCollectionReply({
        title: `Cast · ${dayHeading(day)}`,
        text: entries.length ? `${entries.length} cast member${entries.length === 1 ? '' : 's'} scheduled on ${dayHeading(day)}.` : `No cast are scheduled on ${dayHeading(day)}.`,
        rows: this.castTableRows(entries),
        empty: 'No cast are scheduled for this day.',
        source, actions: this.dayActions(date),
      }));
    }
    const roles = new Map((project.crewRoles || []).map(role => [role.key, role.label]));
    const crew = day.crew.filter(entry => !entry.noCall);
    const rows = crew.map(entry => ({
      id: entry.slotId,
      cells: {
        role: roles.get(entry.role) || entry.dept || entry.role,
        name: entry.person.name,
        call: entry.resolvedCall ? displayTime(entry.resolvedCall) : '—',
      },
    }));
    this.clearCastResult();
    return this.reply({
      kind: 'answer',
      text: crew.length ? `${crew.length} crew member${crew.length === 1 ? '' : 's'} scheduled on ${dayHeading(day)}.` : `No crew are scheduled on ${dayHeading(day)}.`,
      source,
      card: {
        kind: 'collection', title: `Crew · ${dayHeading(day)}`,
        table: {
          columns: [
            { key: 'role', label: 'Role', width: 170 },
            { key: 'name', label: 'Crew', width: 190 },
            { key: 'call', label: 'Call', width: 100, align: 'center' },
          ],
          rows, total: rows.length, offset: 0, empty: 'No crew are scheduled for this day.',
        },
        actions: this.dayActions(date),
      },
    });
  }

  private answerFollowup(direct: Interpretation, project: Project | null, _scope: VioletScope): VioletReply {
    if (!project) return this.unavailable('Open a project to answer that question.');
    const context = this.contextForScope();
    const dateRaw = direct.slots.date;
    if (dateRaw) {
      const priorIds = context.lastResult?.kind === 'cast' ? context.lastResult.ids : [];
      if (!priorIds.length) return this.unavailable('Ask who is working first, then narrow those cast by day.');
      const resolvedDate = this.resolveDateRef(dateRaw);
      if (resolvedDate.kind !== 'resolved') {
        return this.invalid(resolvedDate.kind === 'invalid' ? resolvedDate.message : 'Which day do you mean?');
      }
      const snap = snapshotSchedule(project);
      const day = findDay(snap, resolvedDate.date);
      if (!day) return this.answerNoDay(project, resolvedDate.date);
      const reconciled = this.reconcileCastIds(priorIds, project);
      if (!reconciled.ids.length) {
        this.clearCastResult();
        return this.unavailable('None of those cast members are still in the project. Ask who is working first.');
      }
      this.rememberDay(resolvedDate.date);
      const dayEntries = this.dayCastRows(day).filter(entry => reconciled.ids.includes(entry.key));
      this.rememberCastResult(dayEntries.map(entry => entry.key));
      this.rememberQuery({ kind: 'dayCrew', date: resolvedDate.date });
      const notes = reconciled.removed
        ? [`${reconciled.removed} previously listed cast member${reconciled.removed === 1 ? ' is' : 's are'} no longer in the project.`]
        : undefined;
      return this.reply(this.castCollectionReply({
        title: `Cast · ${dayHeading(day)}`,
        text: dayEntries.length
          ? `${dayEntries.length} of ${reconciled.ids.length} work${dayEntries.length === 1 ? 's' : ''} on ${dayHeading(day)}.`
          : `None of those ${reconciled.ids.length} cast members work on ${dayHeading(day)}.`,
        rows: this.castTableRows(dayEntries),
        empty: 'None of those cast members work on this day.',
        source: `Production › Day Manager › ${dayHeading(day)} · ${project.title || 'project'}`,
        actions: this.dayActions(resolvedDate.date),
        ...(notes ? { notes } : {}),
      }));
    }
    if (direct.slots.group) {
      const last = context.lastQuery;
      if (!last || last.kind !== 'dayCrew') return this.unavailable('Ask who is working on a day first.');
      return this.dayGroupReply(last.date, direct.slots.group as 'cast' | 'crew');
    }
    if (direct.slots.subject) {
      const subject = direct.slots.subject;
      const last = context.lastQuery;
      if (!last) return this.unavailable(`What should I check first? Ask about a day, scene or element before “what about ${subject}”.`);
      if (last.kind === 'scenesFilter') return this.runQuery({ ...last, element: subject });
      if (
        last.kind === 'entityScenes' || last.kind === 'entityDays'
        || last.kind === 'sceneCount' || last.kind === 'dayCount'
        || last.kind === 'links' || last.kind === 'removalImpact'
      ) {
        return this.runQuery({ ...last, element: subject });
      }
      if (last.kind === 'compareScenes') return this.runQuery({ ...last, a: subject });
      if (last.kind === 'entityInfo') return this.answerEntityInfo(subject);
      if (last.kind === 'sharedScenes') return this.runQuery({ ...last, a: subject });
      if (last.kind === 'sceneCast') {
        const match = /^scene\s+#?([A-Za-z0-9.-]+)$/i.exec(subject.trim());
        if (match) return this.runQuery({ kind: 'sceneCast', number: match[1] });
      }
      if (last.kind === 'dayScenes' || last.kind === 'dayCrew' || last.kind === 'dayCall') {
        const resolvedDate = this.resolveDateRef(subject);
        if (resolvedDate.kind === 'resolved') {
          if (last.kind === 'dayCall') return this.answerDateQuery('day.call', resolvedDate.date);
          if (last.kind === 'dayCrew') return this.answerDateQuery('day.crew', resolvedDate.date);
          return this.runQuery({ kind: 'dayScenes', date: resolvedDate.date });
        }
      }
      if (last.kind === 'departmentCrew') {
        const resolvedDept = resolveDepartmentName(project, subject);
        if (resolvedDept.kind === 'resolved') {
          return this.runQuery({ kind: 'departmentCrew', department: resolvedDept.name });
        }
      }
      return this.unavailable(`I don't have a matching previous query to update with “${subject}”.`);
    }
    const priorIds = context.lastResult?.kind === 'cast' ? context.lastResult.ids : [];
    if (!priorIds.length) return this.unavailable('Ask who is working first, then ask about their scenes.');
    const reconciled = this.reconcileCastIds(priorIds, project);
    if (!reconciled.ids.length) {
      this.clearCastResult();
      return this.unavailable('None of those cast members are still in the project. Ask who is working first.');
    }
    return this.runQuery({
      kind: 'castSetScenes',
      ids: reconciled.ids,
      ...(reconciled.removed ? { removed: reconciled.removed } : {}),
    });
  }

  private explainDate(raw?: string): { date: string } | { reply: VioletReply } {
    const project = this.deps.getProject();
    const snap = project ? snapshotSchedule(project) : null;
    const text = raw?.trim();
    if (text) {
      const res = this.resolveDateRef(text);
      if (res.kind === 'resolved') return { date: res.date };
      return { reply: this.invalid(res.kind === 'invalid' ? res.message : 'Which day do you mean?') };
    }
    const selection = this.syncSelection();
    const recent = this.context?.lastDayDate || selection.dayDate;
    if (recent) return { date: recent };
    if (snap && snap.days.length === 1) return { date: snap.days[0].date };
    return { reply: this.invalid('Which day? Give a day such as Day 2 or a date.') };
  }

  private answerElementCall(direct: Interpretation): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to explain call times.');
    const phrase = (direct.slots.element || '').trim();
    let ref: ElementReference | null = null;
    const resolved = resolveElementReference(project, phrase);
    if (resolved.kind === 'resolved') ref = resolved.ref;
    if (!ref) {
      const dept = resolveDepartmentName(project, phrase);
      if (dept.kind === 'resolved') return this.answerDepartmentCall(project, dept.name, direct.slots.date);
      if (dept.kind === 'ambiguous') {
        return this.unavailable(`“${phrase}” matches more than one crew department.`, { details: dept.matches });
      }
      const replied = this.resolveQueryElement(phrase);
      if (this.isVioletReply(replied)) return replied;
      ref = replied;
    }
    const dateResult = this.explainDate(direct.slots.date);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return this.answerNoDay(project, dateResult.date);
    const explanation = explainElementCall(project, day, ref);
    if ('message' in explanation) return this.unavailable(`${dayHeading(day)}: ${explanation.message}`);
    const steps = [
      `Anchor: first scene call ${displayTime(explanation.anchor)}${explanation.added ? ' (added to the day; uses the day call)' : ''}`,
      ...explanation.stages.map(stage =>
        `${stage.label}: ${stage.time ? displayTime(stage.time) : 'Missing'}${stage.source === 'override' ? ` · override ${stage.expr || ''}` : ' · computed'}${stage.dayOffset ? (stage.dayOffset > 0 ? ' (next day)' : ' (previous day)') : ''}${stage.issue ? ` · ${stage.issue}` : ''}`),
      `Day base call: ${displayTime(day.callTime)}`,
    ];
    const warnings = [
      ...explanation.stages.filter(stage => stage.issue).map(stage => `${stage.label}: ${stage.issue}`),
      ...explanation.stages.filter(stage => !stage.time && !stage.issue).map(stage => `${stage.label} has no resolved time.`),
    ];
    const notes = [
      `Stage order: ${explanation.stageKeys.length ? explanation.stageKeys.join(' → ') : 'no stages configured for this category'}.`,
      ...(Object.keys(explanation.overrides).length
        ? [`Stored overrides: ${Object.entries(explanation.overrides).map(([key, value]) => `${key} = ${value}`).join('; ')}.`]
        : ['No per-element call overrides are set on this day.']),
      'Scheduled times only; captured actual hours come from Daily Reports and are not changed here.',
    ];
    let text = explanation.earliest
      ? `${ref.label} starts at ${displayTime(explanation.earliest)} on ${dayHeading(day)}.`
      : `${ref.label} has no resolved call stages on ${dayHeading(day)}.`;
    if (direct.slots.time) {
      const parsed = resolveTime(direct.slots.time);
      if (parsed.kind === 'resolved') {
        const matches = explanation.stages.filter(stage => stage.time === parsed.time);
        if (matches.length) {
          text = `${ref.label}'s ${matches.map(match => match.label).join('/')} call is ${displayTime(parsed.time)} on ${dayHeading(day)}. ${matches.map(match => match.source === 'override' ? `Override: ${match.expr || 'absolute'}.` : 'Computed from the configured stage chain.').join(' ')}`;
        } else {
          text = `${ref.label}'s computed call on ${dayHeading(day)} does not include ${displayTime(parsed.time)}; earliest is ${explanation.earliest ? displayTime(explanation.earliest) : 'unknown'}.`;
          warnings.push(`No computed stage resolves to ${displayTime(parsed.time)}.`);
        }
      } else if (parsed.kind === 'invalid') return this.invalid(parsed.message);
      else warnings.push('The stated time is ambiguous (AM/PM); the computed chain is shown.');
    }
    return this.answer(text, {
      source: `Call Times › ${dayHeading(day)}`,
      card: {
        kind: 'sequence',
        title: `${ref.label} · Call chain`,
        steps,
        notes,
        ...(warnings.length ? { warnings } : {}),
      },
    });
  }

  private answerDepartmentCall(project: Project, department: string, rawDate?: string): VioletReply {
    const dateResult = this.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return this.answerNoDay(project, dateResult.date);
    const row = precallRows(project, day).find(item => item.dept === department);
    if (!row) return this.unavailable(`No ${department} department is configured on ${dayHeading(day)}.`);
    const sourceLabel = row.dayOverride ? 'Day pre-call override' : row.expression ? 'Template pre-call' : 'Day call';
    const facts = [
      { id: 'day', label: 'Day', value: dayHeading(day) },
      { id: 'dept', label: 'Department', value: department },
      { id: 'call', label: 'Department call', value: row.time ? displayTime(row.time) : 'Missing' },
      { id: 'dayCall', label: 'Day call', value: displayTime(day.callTime) },
      { id: 'expr', label: 'Expression', value: row.expression || '—' },
      { id: 'source', label: 'Source', value: sourceLabel },
    ];
    const card = { kind: 'record' as const, title: `${department} · Department call`, facts, ...(row.issue ? { warnings: [row.issue] } : {}) };
    if (!row.time) {
      return this.answer(`${department} department call on ${dayHeading(day)} could not be resolved.`, {
        source: `Call Times › ${dayHeading(day)}`, card,
      });
    }
    return this.answer(`${department} department starts at ${displayTime(row.time)} on ${dayHeading(day)}.`, {
      source: `Call Times › ${dayHeading(day)}`, card,
    });
  }

  private answerDayTiming(rawDate?: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to explain day timing.');
    const dateResult = this.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return this.answerNoDay(project, dateResult.date);
    const timing = dayTiming(project, day);
    const scheduledLabel = timing.scheduledLabel || 'Unknown (missing call or wrap)';
    const actualCall = timing.actual?.call ? displayTime(timing.actual.call) : 'Missing';
    const actualWrap = timing.actual?.wrap ? displayTime(timing.actual.wrap) : 'Missing';
    const actualSpan = timing.actual ? (timing.actual.spanLabel || 'Unknown') : 'Not captured';
    const actualSource = timing.actual ? `${timing.actual.status === 'confirmed' ? 'Confirmed' : 'Draft'} report rev ${timing.actual.revision}` : 'Not captured';
    const text = `${dayHeading(day)}: scheduled ${timing.call ? displayTime(timing.call) : 'Missing call'}${timing.wrap ? `–${displayTime(timing.wrap)}` : ''}; scheduled span ${scheduledLabel}. Captured actual: ${timing.actual ? `${actualCall}–${actualWrap} (${actualSpan})` : 'not captured'}.`;
    const warnings: string[] = [];
    if (timing.scheduledMinutes == null) warnings.push('Scheduled call or wrap is missing; scheduled span is unknown, not zero.');
    return this.answer(text, {
      source: `Day Manager › ${dayHeading(day)}`,
      card: {
        kind: 'record',
        title: `${dayHeading(day)} · Timing`,
        facts: [
          { id: 'call', label: 'Scheduled call', value: timing.call ? displayTime(timing.call) : 'Missing' },
          { id: 'wrap', label: 'Scheduled wrap', value: timing.wrap ? displayTime(timing.wrap) : 'Missing' },
          { id: 'span', label: 'Scheduled span', value: scheduledLabel },
          { id: 'actualCall', label: 'Captured actual call', value: actualCall },
          { id: 'actualWrap', label: 'Captured actual wrap', value: actualWrap },
          { id: 'actualSpan', label: 'Captured actual span', value: actualSpan },
          { id: 'actualSource', label: 'Actual source', value: actualSource },
        ],
        notes: ['Scheduled times come from the active stripboard; captured actuals come only from Daily Report entries and are never mixed.'],
        ...(warnings.length ? { warnings } : {}),
      },
    });
  }

  private answerLongestDays(): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to compare day lengths.');
    const snap = snapshotSchedule(project);
    if (!snap.days.length) return this.unavailable('No shoot days are scheduled in the active version.');
    const report = longestDays(snap);
    const shown = report.rows.slice(0, 8);
    const top = shown[0];
    const text = top?.minutes != null
      ? `${dayHeading(top.day)} is the longest scheduled day at ${top.label}${report.missing ? `; ${report.missing} day${report.missing === 1 ? ' has' : 's have'} missing call/wrap and are not ranked.` : '.'}`
      : `No day has both a valid scheduled call and wrap; ${report.missing} day${report.missing === 1 ? ' is' : 's are'} missing times.`;
    const rows = shown.map((row, index) => ({
      id: `${row.day.sectionIndex}:${row.day.date}`,
      cells: {
        rank: String(index + 1),
        day: dayHeading(row.day),
        call: row.call ? displayTime(row.call) : 'Missing',
        wrap: row.wrap ? displayTime(row.wrap) : 'Missing',
        span: row.label || 'Unknown',
      },
    }));
    return this.answer(text, {
      source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
      card: {
        kind: 'collection',
        title: 'Longest scheduled days',
        table: {
          columns: [
            { key: 'rank', label: '#', width: 40, align: 'right' },
            { key: 'day', label: 'Shoot day', width: 210 },
            { key: 'call', label: 'Call', width: 85, align: 'center' },
            { key: 'wrap', label: 'Wrap', width: 85, align: 'center' },
            { key: 'span', label: 'Scheduled span', width: 100, align: 'right' },
          ],
          rows, total: report.rows.length, offset: 0, empty: 'No shoot days to rank.',
        },
        notes: [
          ...(report.rows.length > shown.length ? [`Showing the top ${shown.length} of ${report.rows.length} shoot days.`] : []),
          'Ranked by scheduled call-to-wrap span only; captured actual hours are reported separately.',
        ],
        ...(report.missing ? { warnings: [`${report.missing} shoot day${report.missing === 1 ? '' : 's'} have missing call or wrap times; their span is unknown, not zero.`] } : {}),
      },
    });
  }

  private answerEarliestCall(rawDate?: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to find the earliest call.');
    const dateResult = this.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return this.answerNoDay(project, dateResult.date);
    const candidates: { label: string; time: string; source: string }[] = [];
    for (const row of crewCallRows(project, day)) {
      if (row.noCall || !row.resolvedCall) continue;
      candidates.push({ label: `${row.name} (${row.role})`, time: row.resolvedCall, source: `Crew call · ${row.sourceLabel}` });
    }
    for (const entry of day.scenes) {
      if (entry.scene && entry.callTime) candidates.push({ label: sceneLabel(entry.scene), time: entry.callTime, source: 'Scene call' });
    }
    for (const entry of day.cast) {
      const ref = resolveElementReference(project, `cast ${entry.key}`);
      if (ref.kind !== 'resolved') continue;
      const explanation = explainElementCall(project, day, ref.ref);
      if (explanation.ok && explanation.earliest) {
        candidates.push({ label: ref.ref.label, time: explanation.earliest, source: 'Element call chain' });
      }
    }
    if (!candidates.length) return this.unavailable(`${dayHeading(day)} has no resolved calls.`);
    let earliest: string | undefined;
    for (const candidate of candidates) {
      if (isEarlierClock(candidate.time, earliest)) earliest = candidate.time;
    }
    if (!earliest) return this.unavailable(`${dayHeading(day)} has no valid call times.`);
    const tied = candidates.filter(candidate => candidate.time === earliest);
    const sorted = [...candidates].sort((a, b) => (isEarlierClock(a.time, b.time) ? -1 : isEarlierClock(b.time, a.time) ? 1 : a.label.localeCompare(b.label)));
    const rows = sorted.slice(0, 12).map((candidate, index) => ({
      id: `${index}:${candidate.label}`,
      cells: { call: displayTime(candidate.time), who: candidate.label, source: candidate.source },
    }));
    return this.answer(
      `Earliest call on ${dayHeading(day)} is ${displayTime(earliest)}: ${tied.slice(0, 4).map(item => item.label).join(', ')}${tied.length > 4 ? ` and ${tied.length - 4} more` : ''}.`,
      {
        source: `Call Times / Day Manager › ${dayHeading(day)}`,
        card: {
          kind: 'collection',
          title: `Earliest calls · ${dayHeading(day)}`,
          table: {
            columns: [
              { key: 'call', label: 'Call', width: 90, align: 'center' },
              { key: 'who', label: 'Who / what', width: 250 },
              { key: 'source', label: 'Source', width: 150 },
            ],
            rows, total: sorted.length, offset: 0, empty: 'No resolved calls on this day.',
          },
          notes: [
            ...(sorted.length > rows.length ? [`Showing the first ${rows.length} of ${sorted.length} call entries.`] : []),
            'Scheduled crew, cast/element and scene calls only; actual calls from Daily Reports are separate.',
          ],
        },
      },
    );
  }

  private answerPrecalls(rawDate?: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check pre-calls.');
    const dateResult = this.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return this.answerNoDay(project, dateResult.date);
    const rows = precallRows(project, day).filter(row => row.expression || row.dayOverride || row.issue);
    if (!rows.length) {
      return this.answer(`No department pre-calls are set on ${dayHeading(day)}; departments use the day call ${displayTime(day.callTime)}.`, {
        source: `Call Times › ${dayHeading(day)}`,
      });
    }
    const issues = rows.filter(row => row.issue);
    return this.answer(`${rows.length} department pre-call${rows.length === 1 ? '' : 's'} on ${dayHeading(day)}.`, {
      source: `Call Times › ${dayHeading(day)}`,
      card: {
        kind: 'collection',
        title: `Pre-calls · ${dayHeading(day)}`,
        table: {
          columns: [
            { key: 'dept', label: 'Department', width: 150 },
            { key: 'expr', label: 'Pre-call', width: 150 },
            { key: 'time', label: 'Resolved', width: 95, align: 'center' },
            { key: 'basis', label: 'Basis', width: 110 },
            { key: 'issue', label: 'Issue', width: 150 },
          ],
          rows: rows.map(row => ({
            id: row.dept,
            cells: {
              dept: row.dept,
              expr: row.expression || '—',
              time: row.time ? displayTime(row.time) : 'Missing',
              basis: row.dayOverride ? 'Day override' : row.expression ? 'Template' : 'Day call',
              issue: row.issue || '—',
            },
          })),
          total: rows.length, offset: 0, empty: 'No department pre-calls are set.',
        },
        notes: [`Day call: ${displayTime(day.callTime)}. Pre-calls resolve against the day call and anchor department crew calls.`],
        ...(issues.length ? { warnings: issues.map(row => `${row.dept}: ${row.issue}`) } : {}),
      },
    });
  }

  private answerOverrides(rawDate?: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to inspect call overrides.');
    const dateResult = this.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return this.answerNoDay(project, dateResult.date);
    const rows = overrideRows(project, day);
    if (!rows.length) {
      return this.answer(`No call overrides are set on ${dayHeading(day)}; the default call chain applies.`, {
        source: `Call Times › ${dayHeading(day)}`,
      });
    }
    return this.answer(`${rows.length} call override${rows.length === 1 ? '' : 's'} on ${dayHeading(day)}.`, {
      source: `Call Times › ${dayHeading(day)}`,
      card: {
        kind: 'collection',
        title: `Call overrides · ${dayHeading(day)}`,
        table: {
          columns: [
            { key: 'kind', label: 'Kind', width: 140 },
            { key: 'target', label: 'Target', width: 230 },
            { key: 'expr', label: 'Expression', width: 140 },
          ],
          rows: rows.map((row, index) => ({
            id: `${index}:${row.kind}:${row.target}`,
            cells: { kind: row.kind, target: row.target, expr: row.expression },
          })),
          total: rows.length, offset: 0, empty: 'No overrides on this day.',
        },
        notes: [`Day call: ${displayTime(day.callTime)}. Unoverridden stages keep their configured defaults.`],
      },
    });
  }

  private answerTurnaround(slots: Record<string, string>): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check turnaround.');
    const snap = snapshotSchedule(project);
    const rawA = slots.a || slots.c || '';
    const rawB = slots.b || slots.d || '';
    const resolvedA = this.resolveDateRef(rawA);
    if (resolvedA.kind !== 'resolved') return this.invalid(resolvedA.kind === 'invalid' ? resolvedA.message : 'Which day do you mean?');
    const first = findDay(snap, resolvedA.date);
    if (!first) return this.answerNoDay(project, resolvedA.date);
    let second;
    if (rawB) {
      const resolvedB = this.resolveDateRef(rawB);
      if (resolvedB.kind !== 'resolved') return this.invalid(resolvedB.kind === 'invalid' ? resolvedB.message : 'Which day do you mean?');
      second = findDay(snap, resolvedB.date);
      if (!second) return this.answerNoDay(project, resolvedB.date);
      if (second.date === first.date) return this.unavailable('Choose two different shoot days to measure turnaround.');
    } else {
      const index = snap.days.findIndex(day => day.date === first.date);
      second = snap.days[index + 1];
      if (!second) return this.unavailable(`No shoot day follows ${dayHeading(first)} in the active schedule.`);
    }
    const result = turnaroundBetween(first, second);
    if ('message' in result) return this.unavailable(result.message);
    return this.answer(
      `${dayHeading(first)} wraps at ${displayTime(first.wrap)} → ${dayHeading(second)} calls at ${displayTime(second.callTime)} = ${result.label} turnaround.`,
      {
        source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
        card: {
          kind: 'record',
          title: `Turnaround · ${dayHeading(first)} → ${dayHeading(second)}`,
          facts: [
            { id: 'from', label: 'From wrap', value: result.from },
            { id: 'to', label: 'To call', value: result.to },
            { id: 'turnaround', label: 'Turnaround', value: result.label },
            { id: 'basis', label: 'Basis', value: 'Scheduled wrap and call only' },
          ],
          notes: ['No minimum-rest policy is evaluated here; captured actual wrap/call times are reported separately from Daily Reports.'],
        },
      },
    );
  }

  private answerCompanyMove(rawA?: string, rawB?: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check company moves.');
    const snap = snapshotSchedule(project);
    if (!snap.days.length) return this.unavailable('No shoot days are scheduled in the active version.');
    if (rawA && rawB) {
      const ra = this.resolveDateRef(rawA);
      if (ra.kind !== 'resolved') return this.invalid(ra.kind === 'invalid' ? ra.message : 'Which day do you mean?');
      const rb = this.resolveDateRef(rawB);
      if (rb.kind !== 'resolved') return this.invalid(rb.kind === 'invalid' ? rb.message : 'Which day do you mean?');
      const a = findDay(snap, ra.date);
      if (!a) return this.answerNoDay(project, ra.date);
      const b = findDay(snap, rb.date);
      if (!b) return this.answerNoDay(project, rb.date);
      const result = companyMoveBetween(a, b);
      if ('message' in result) return this.unavailable(result.message);
      return this.answer(
        result.move
          ? `Yes — company move from ${dayHeading(a)} (${result.from.join(', ')}) to ${dayHeading(b)} (${result.to.join(', ')}).`
          : `No company move between ${dayHeading(a)} and ${dayHeading(b)}; both use ${result.from.join(', ')}.`,
        {
          source: `Day Manager › ${dayHeading(a)} / ${dayHeading(b)}`,
          card: {
            kind: 'record',
            title: `Company move · ${dayHeading(a)} → ${dayHeading(b)}`,
            facts: [
              { id: 'fromDay', label: dayHeading(a), value: result.from.join(', ') },
              { id: 'toDay', label: dayHeading(b), value: result.to.join(', ') },
              { id: 'move', label: 'Company move', value: result.move ? 'Yes' : 'No' },
            ],
            notes: ['Based on master, key and scene locations from Day Manager. Missing locations are reported, never guessed.'],
          },
        },
      );
    }
    const moves: { from: string; to: string; fromLoc: string; toLoc: string }[] = [];
    const unknown: string[] = [];
    for (let i = 0; i < snap.days.length - 1; i++) {
      const pair = companyMoveBetween(snap.days[i], snap.days[i + 1]);
      const label = `${dayHeading(snap.days[i])} → ${dayHeading(snap.days[i + 1])}`;
      if (!pair.ok) unknown.push(label);
      else if (pair.move) moves.push({ from: dayHeading(snap.days[i]), to: dayHeading(snap.days[i + 1]), fromLoc: pair.from.join(', '), toLoc: pair.to.join(', ') });
    }
    const text = moves.length
      ? `${moves.length} company move${moves.length === 1 ? '' : 's'} detected across consecutive shoot days${unknown.length ? `; ${unknown.length} pair${unknown.length === 1 ? '' : 's'} could not be checked (missing locations).` : '.'}`
      : unknown.length
        ? `No company move can be confirmed; ${unknown.length} consecutive day pair${unknown.length === 1 ? ' has' : 's have'} missing location data.`
        : 'No company moves between consecutive shoot days.';
    if (!moves.length) {
      return this.answer(text, {
        source: `Schedule › ${snap.versionName}`,
        card: {
          kind: 'record', title: 'Company moves',
          facts: [
            { id: 'moves', label: 'Company moves', value: '0' },
            { id: 'pairs', label: 'Consecutive pairs', value: String(Math.max(0, snap.days.length - 1)) },
            { id: 'unknown', label: 'Pairs without location data', value: String(unknown.length) },
          ],
          ...(unknown.length ? { warnings: [`Missing location data: ${unknown.slice(0, 4).join('; ')}${unknown.length > 4 ? `; …and ${unknown.length - 4} more` : ''}.`] } : {}),
        },
      });
    }
    return this.answer(text, {
      source: `Schedule › ${snap.versionName}`,
      card: {
        kind: 'collection',
        title: 'Company moves',
        table: {
          columns: [
            { key: 'from', label: 'From day', width: 160 },
            { key: 'fromLoc', label: 'Locations', width: 160 },
            { key: 'to', label: 'To day', width: 160 },
            { key: 'toLoc', label: 'Locations', width: 160 },
          ],
          rows: moves.map((move, index) => ({
            id: String(index),
            cells: { from: move.from, fromLoc: move.fromLoc, to: move.to, toLoc: move.toLoc },
          })),
          total: moves.length, offset: 0, empty: 'No company moves.',
        },
        notes: ['Based on master, key and scene locations from Day Manager; missing location pairs are reported separately.'],
        ...(unknown.length ? { warnings: [`Could not check: ${unknown.slice(0, 4).join('; ')}${unknown.length > 4 ? `; …and ${unknown.length - 4} more` : ''}.`] } : {}),
      },
    });
  }

  private answerCrewCalls(rawDate?: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check crew calls.');
    const dateResult = this.explainDate(rawDate);
    if ('reply' in dateResult) return dateResult.reply;
    const snap = snapshotSchedule(project);
    const day = findDay(snap, dateResult.date);
    if (!day) return this.answerNoDay(project, dateResult.date);
    const rows = crewCallRows(project, day);
    if (!rows.length) {
      return this.answer(`No crew are assigned to ${dayHeading(day)}.`, {
        source: `Day Manager › ${dayHeading(day)}`,
        card: {
          kind: 'record', title: `Crew calls · ${dayHeading(day)}`,
          facts: [{ id: 'crew', label: 'Crew assigned', value: 'None' }, { id: 'dayCall', label: 'Day call', value: displayTime(day.callTime) }],
          actions: this.dayActions(day.date),
        },
      });
    }
    const called = rows.filter(row => !row.noCall);
    const noCall = rows.filter(row => row.noCall);
    const missing = called.filter(row => !row.resolvedCall);
    const text = `${called.length} crew call${called.length === 1 ? '' : 's'} on ${dayHeading(day)}${noCall.length ? `; ${noCall.length} deliberate no-call slot${noCall.length === 1 ? '' : 's'}` : ''}${missing.length ? `; ${missing.length} unresolved` : ''}.`;
    return this.answer(text, {
      source: `Day Manager › ${dayHeading(day)}`,
      card: {
        kind: 'collection',
        title: `Crew calls · ${dayHeading(day)}`,
        actions: this.dayActions(day.date),
        table: {
          columns: [
            { key: 'role', label: 'Role', width: 140 },
            { key: 'crew', label: 'Crew', width: 150 },
            { key: 'call', label: 'Call', width: 90, align: 'center' },
            { key: 'basis', label: 'Basis', width: 130 },
            { key: 'note', label: 'Note / issue', width: 150 },
          ],
          rows: rows.map(row => ({
            id: row.slotId,
            cells: {
              role: row.role,
              crew: row.name,
              call: row.noCall ? 'No call' : row.resolvedCall ? displayTime(row.resolvedCall) : 'Missing',
              basis: row.sourceLabel,
              note: row.issue || row.note || '—',
            },
          })),
          total: rows.length, offset: 0, empty: 'No crew calls on this day.',
        },
        notes: [
          `Day call ${displayTime(day.callTime)}; chain: day call → department pre-call → slot override.`,
          'No-call slots are deliberate and excluded from call times; captured actual calls are separate.',
        ],
        ...(missing.length ? { warnings: missing.map(row => `${row.name} (${row.role}): ${row.issue || 'unresolved call'}`) } : {}),
      },
    });
  }

  private answerCrewWorkload(): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check crew workload.');
    const snap = snapshotSchedule(project);
    const rows = crewWorkload(project, snap);
    if (!rows.length) return this.unavailable('No crew are scheduled on shoot days in the active version.');
    const top = rows[0].days.length;
    const tied = rows.filter(row => row.days.length === top);
    const text = tied.length > 1
      ? `${tied.length} crew members are tied for the most shoot days (${top}): ${tied.map(row => row.name).join(', ')}.`
      : `${tied[0].name} works the most shoot days (${top}).`;
    const shown = rows.slice(0, 12);
    const tableRows = shown.map(row => ({
      id: row.personId,
      cells: {
        crew: row.name,
        roles: row.roles.join(', '),
        days: String(row.days.length),
        dates: row.days.map(date => {
          const day = snap.days.find(candidate => candidate.date === date);
          return day ? dayHeading(day) : date;
        }).join('; '),
      },
    }));
    return this.answer(text, {
      source: `Schedule / Crew › ${snap.versionName}`,
      card: {
        kind: 'collection',
        title: 'Crew workload · shoot days',
        table: {
          columns: [
            { key: 'crew', label: 'Crew', width: 140 },
            { key: 'roles', label: 'Roles', width: 150 },
            { key: 'days', label: 'Days', width: 55, align: 'right' },
            { key: 'dates', label: 'Shoot days', width: 260 },
          ],
          rows: tableRows, total: rows.length, offset: 0, empty: 'No crew scheduled.',
        },
        notes: [
          ...(rows.length > shown.length ? [`Showing the first ${shown.length} of ${rows.length} crew members.`] : []),
          'Scheduled assigned work only (no-call slots excluded); captured actual work is reported separately.',
        ],
      },
    });
  }

  private answerEmptyDays(): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check empty shoot days.');
    const snap = snapshotSchedule(project);
    if (!snap.days.length) return this.unavailable('No shoot days are scheduled in the active version.');
    const empty = emptyShootDays(snap);
    if (!empty.length) {
      return this.answer(`No empty shoot days — all ${snap.days.length} day${snap.days.length === 1 ? ' has' : 's have'} at least one scene.`, {
        source: `Schedule › ${snap.versionName}`,
      });
    }
    return this.answer(`${empty.length} of ${snap.days.length} shoot day${snap.days.length === 1 ? '' : 's'} have no scenes.`, {
      source: `Schedule › ${snap.versionName}`,
      card: {
        kind: 'collection',
        title: 'Empty shoot days',
        table: {
          columns: [
            { key: 'day', label: 'Shoot day', width: 230 },
            { key: 'date', label: 'Date', width: 150 },
            { key: 'call', label: 'Call', width: 90, align: 'center' },
          ],
          rows: empty.map(day => ({
            id: `${day.sectionIndex}:${day.date}`,
            cells: { day: dayHeading(day), date: day.date, call: day.callTime ? displayTime(day.callTime) : 'Missing' },
          })),
          total: empty.length, offset: 0, empty: 'No empty shoot days.',
        },
      },
    });
  }

  private answerRatesAbove(slots: Record<string, string>): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to compare cast rates.');
    const snap = snapshotSchedule(project);
    let date: string | undefined;
    let day: ReturnType<typeof findDay>;
    if (slots.date) {
      const res = this.resolveDateRef(slots.date);
      if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which day do you mean?');
      date = res.date;
      day = findDay(snap, date);
      if (!day) return this.answerNoDay(project, date);
    }
    const threshold = parseRateThreshold(slots.threshold || '', slots.unit || '', project);
    if ('error' in threshold) return this.invalid(threshold.error);
    const rows = appearancesWithRates(project, snap, date);
    const scopeText = day ? `working ${dayHeading(day)}` : 'across dated appearances';
    if (!rows.length) return this.answer(date && day ? `No cast are scheduled on ${dayHeading(day)}.` : 'No cast appearances are scheduled in the active schedule.', { source: `Cast bookings / Schedule › ${snap.versionName}` });
    const result = aboveThreshold(rows, threshold);
    const target = `${threshold.currency} ${formatRateValue(threshold.amount)} ${rateBasisLabel(threshold.unit)}`;
    const excludedNotes = result.excluded.length
      ? [`Excluded (${result.excluded.length}): ${result.excluded.slice(0, 4).map(item => `${item.row.name} — ${item.reason}`).join('; ')}${result.excluded.length > 4 ? `; …and ${result.excluded.length - 4} more` : ''}.`]
      : [];
    const assumed = result.matching.filter(item => item.classification.state === 'known' && item.classification.term.assumedProjectCurrency).length;
    return this.answer(
      `${result.matching.length} of ${rows.length} cast ${scopeText} are above ${target}. ${result.excluded.length} excluded; ${result.below.length} at or below.`,
      {
        source: `Cast bookings / Schedule › ${snap.versionName}`,
        card: {
          kind: 'collection',
          title: `Cast above ${target}`,
          table: {
            columns: [
              { key: 'cast', label: 'Cast', width: 150 },
              { key: 'boardId', label: 'Board ID', width: 70, align: 'center' },
              { key: 'rate', label: 'Rate', width: 190 },
              { key: 'basis', label: 'Basis', width: 95 },
              { key: 'appearances', label: 'Scenes', width: 65, align: 'right' },
            ],
            rows: result.matching.map(item => {
              const classification = item.classification;
              if (classification.state !== 'known') {
                return { id: item.memberId, cells: { cast: item.name, boardId: item.boardId, rate: '—', basis: '—', appearances: String(item.appearances) } };
              }
              const term = classification.term;
              return {
                id: item.memberId,
                cells: {
                  cast: item.name,
                  boardId: item.boardId,
                  rate: rateCompareLabel(term),
                  basis: term.source === 'structured' ? 'Structured' : 'Booking',
                  appearances: String(item.appearances),
                },
              };
            }),
            total: result.matching.length, offset: 0, empty: `No cast are above ${target}.`,
          },
          notes: [
            `Compared only ${target} rates (${threshold.currency}); mixed currencies and periods are excluded, not converted.`,
            ...(assumed ? [`${assumed} booking rate${assumed === 1 ? '' : 's'} had no currency marker and use the project base currency.`] : []),
            ...excludedNotes,
            'Read-only comparison; no pay is posted and unknown/redacted rates are never guessed.',
          ],
        },
      },
    );
  }

  private answerRatesRank(slots: Record<string, string>): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to compare cast rates.');
    const classifications = castRateClassifications(project);
    if (!classifications.length) return this.unavailable('No cast members are defined in this project.');
    const unit = slots.unit ? normalizeRateUnit(slots.unit) : 'unknown';
    const direction = (slots.direction || '').toLowerCase();
    const known = classifications.filter((item): item is Extract<RateClassification, { state: 'known' }> => item.state === 'known');
    if (unit === 'unknown') {
      if (direction) return this.invalid('Say which rate basis to rank — per day, per hour, flat or per week.');
      const text = `${known.length} of ${classifications.length} cast have a known rate; ${classifications.length - known.length} are excluded as missing, redacted or unusable. No ranking is shown across mixed periods or currencies.`;
      return this.answer(text, {
        source: `Cast bookings › ${project.title || 'project'}`,
        card: {
          kind: 'collection',
          title: 'Cast booking rates',
          table: {
            columns: [
              { key: 'cast', label: 'Cast', width: 140 },
              { key: 'boardId', label: 'Board ID', width: 65, align: 'center' },
              { key: 'rate', label: 'Recorded rate', width: 160 },
              { key: 'per', label: 'Per', width: 80 },
              { key: 'status', label: 'Status', width: 180 },
            ],
            rows: classifications.map(item => ({
              id: item.memberId,
              cells: {
                cast: item.name,
                boardId: item.boardId,
                rate: item.state === 'known' ? `${item.term.currency} ${formatRateValue(item.term.value)} ${rateBasisLabel(item.term.unit)}` : '—',
                per: item.rawPer || '—',
                status: item.state === 'known' ? `Known (${item.term.source})` : item.reason,
              },
            })),
            total: classifications.length, offset: 0, empty: 'No cast rates recorded.',
          },
          notes: ['Add a basis (per day, per hour, flat or per week) to rank comparable rates within one currency.'],
        },
      });
    }
    if (direction && !slots.unit) return this.invalid('Say which rate basis to rank — per day, per hour, flat or per week.');
    const currency = projectBaseCurrency(project);
    if (!currency) return this.unavailable('No project budget currency is set, so cast rates cannot be compared on a matching currency.');
    const matching = known.filter(item => item.term.currency === currency.code && item.term.unit === unit);
    const excluded = classifications.filter(item => !(item.state === 'known' && item.term.currency === currency.code && item.term.unit === unit));
    const lowest = /lowest|cheapest/.test(direction);
    const sorted = matching.slice().sort((a, b) =>
      (lowest ? a.term.value - b.term.value : b.term.value - a.term.value) || a.name.localeCompare(b.name));
    const basis = rateBasisLabel(unit);
    const top = sorted[0];
    const tiedTop = top ? sorted.filter(item => item.term.value === top.term.value) : [];
    const text = !top
      ? `No cast rates are recorded in ${currency.code} ${basis}.`
      : `${lowest ? 'Lowest' : 'Highest'} ${currency.code} rate ${basis}: ${formatRateValue(top.term.value)} — ${tiedTop.map(item => item.name).join(', ')}. ${matching.length} comparable; ${excluded.length} excluded.`;
    return this.answer(text, {
      source: `Cast bookings › ${project.title || 'project'}`,
      card: {
        kind: 'collection',
        title: `Cast rates · ${currency.code} ${basis}`,
        table: {
          columns: [
            { key: 'cast', label: 'Cast', width: 145 },
            { key: 'boardId', label: 'Board ID', width: 65, align: 'center' },
            { key: 'rate', label: 'Rate', width: 160 },
            { key: 'basis', label: 'Basis', width: 90 },
            { key: 'source', label: 'Source', width: 170 },
          ],
          rows: sorted.map(item => ({
            id: item.memberId,
            cells: {
              cast: item.name,
              boardId: item.boardId,
              rate: `${item.term.currency} ${formatRateValue(item.term.value)}`,
              basis,
              source: `${item.term.source === 'structured' ? 'Structured' : 'Booking'}${item.term.assumedProjectCurrency ? ' (project base)' : ''}`,
            },
          })),
          total: sorted.length, offset: 0, empty: `No cast rates in ${currency.code} ${basis}.`,
        },
        notes: [
          `Ranked only known ${currency.code} ${basis} rates; mixed currencies, mixed periods and unknown/redacted values are excluded.`,
          ...(excluded.length ? [`Excluded (${excluded.length}): ${excluded.slice(0, 4).map(item => `${item.name} — ${item.state === 'known' ? `${item.term.currency} ${rateBasisLabel(item.term.unit)}` : item.reason}`).join('; ')}${excluded.length > 4 ? `; …and ${excluded.length - 4} more` : ''}.`] : []),
          'Read-only comparison; no pay is posted.',
        ],
      },
    });
  }

  private answerMissingRates(): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check cast rates.');
    const classifications = castRateClassifications(project);
    if (!classifications.length) return this.unavailable('No cast members are defined in this project.');
    const missing = classifications.filter((item): item is Exclude<RateClassification, { state: 'known' }> => item.state !== 'known');
    const text = missing.length
      ? `${missing.length} of ${classifications.length} cast have no usable rate.`
      : `All ${classifications.length} cast member${classifications.length === 1 ? ' has' : 's have'} a usable rate.`;
    return this.answer(text, {
      source: `Cast bookings › ${project.title || 'project'}`,
      card: {
        kind: 'collection',
        title: 'Missing or unusable cast rates',
        table: {
          columns: [
            { key: 'cast', label: 'Cast', width: 150 },
            { key: 'boardId', label: 'Board ID', width: 65, align: 'center' },
            { key: 'rate', label: 'Recorded rate', width: 130 },
            { key: 'per', label: 'Per', width: 80 },
            { key: 'reason', label: 'Reason', width: 200 },
          ],
          rows: missing.map(item => ({
            id: item.memberId,
            cells: {
              cast: item.name,
              boardId: item.boardId,
              rate: item.rawRate || '—',
              per: item.rawPer || '—',
              reason: item.reason,
            },
          })),
          total: missing.length, offset: 0, empty: 'Every cast member has a usable rate.',
        },
        notes: ['Missing, redacted, mixed-basis and unparseable rates are excluded from comparisons; nothing is posted.'],
      },
    });
  }

  private answerBrokenLinks(): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check links.');
    const rows = brokenLinks(project);
    if (!rows.length) {
      return this.answer(`No broken links — all ${(project.links || []).length} link${(project.links || []).length === 1 ? '' : 's'} resolve.`, {
        source: `Links › ${project.title || 'project'}`,
      });
    }
    return this.answer(`${rows.length} dangling link side${rows.length === 1 ? '' : 's'} found.`, {
      source: `Links › ${project.title || 'project'}`,
      card: {
        kind: 'collection',
        title: 'Broken links',
        table: {
          columns: [
            { key: 'side', label: 'Side', width: 80 },
            { key: 'kind', label: 'Kind', width: 100 },
            { key: 'target', label: 'Missing target', width: 260 },
          ],
          rows: rows.map((row, index) => ({
            id: `${row.id}:${row.side}:${index}`,
            cells: { side: row.side === 'anchor' ? 'Anchor' : 'Linked', kind: row.kind, target: row.target },
          })),
          total: rows.length, offset: 0, empty: 'No broken links.',
        },
        notes: ['Read-only check; edit links in the Link Manager or Element View.'],
      },
    });
  }

  private answerBudgetDependencies(rawLine: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to explain budget dependencies.');
    const result = explainLineDependencies(project, rawLine);
    if ('message' in result) return this.unavailable(result.message, result.details ? { details: result.details } : {});
    const formulaText = result.formulas.length
      ? result.formulas.map(formula => `${formula.property}: ${formula.expr}`).join('; ')
      : 'No formulas';
    const refsText = result.refs.length
      ? result.refs.map(ref => `${ref.label} (${ref.property}${ref.missing ? ', missing' : ''})`).join('; ')
      : 'None';
    const dependentsText = result.dependents.length
      ? result.dependents.map(dep => `${dep.label} (${dep.property})`).join('; ')
      : 'None';
    const warnings: string[] = [];
    if (result.errors.length) warnings.push(...result.errors);
    if (result.excludedDependencies.length) warnings.push(`Reads excluded line(s): ${result.excludedDependencies.join(', ')}.`);
    if (result.computed.drift) warnings.push(`Quantity drift: budget ${formatNumber(result.computed.qty)} vs schedule ${formatNumber(result.computed.scheduleQty ?? 0)}.`);
    if (result.scheduleState) warnings.push(`Schedule review: ${result.scheduleState.state} (budget ${result.scheduleState.currentQty}, schedule ${result.scheduleState.scheduleQty})${result.scheduleState.message ? ` — ${result.scheduleState.message}` : ''}.`);
    const total = formatMoneyExact(result.computed.totalCents, { currency: result.computed.currency, currencySymbol: result.computed.currencySymbol, decimals: 2 as const });
    return this.answer(
      `The ${result.label} line in ${result.versionName} uses ${result.formulas.length} formula${result.formulas.length === 1 ? '' : 's'}, references ${result.refs.length} other line${result.refs.length === 1 ? '' : 's'} and feeds ${result.dependents.length} dependent formula${result.dependents.length === 1 ? '' : 's'}.`,
      {
        source: `Budget › ${result.versionName}${result.accountName ? ` › ${result.accountName}` : ''}`,
        card: {
          kind: 'record',
          title: `${result.label} · Formula dependencies`,
          facts: [
            { id: 'version', label: 'Version', value: result.versionName },
            { id: 'formulas', label: 'Formulas', value: formulaText },
            { id: 'references', label: 'References', value: refsText },
            { id: 'dependents', label: 'Feeds', value: dependentsText },
            { id: 'qty', label: 'Qty', value: formatNumber(result.computed.qty) },
            { id: 'rate', label: 'Rate', value: formatMoneyExact(result.computed.rateCents, { currency: result.computed.currency, currencySymbol: result.computed.currencySymbol, decimals: 2 as const }) },
            { id: 'mult', label: 'Multiplier', value: formatNumber(result.computed.multiplier) },
            { id: 'total', label: 'Line total', value: total },
            { id: 'status', label: 'Status', value: `${result.computed.included ? 'Included' : 'Excluded'}${result.computed.linked ? ' · schedule-linked' : ''}${result.computed.pinned ? ' · pinned' : ''}` },
          ],
          notes: ['Read-only dependency trace from the active budget version; no line, formula or quantity is changed.'],
          ...(warnings.length ? { warnings } : {}),
        },
      },
    );
  }

  private answerBudgetFormulaIssues(): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check budget formulas.');
    const report = budgetFormulaIssues(project);
    if ('message' in report) return this.unavailable(report.message);
    const text = report.rows.length
      ? `${report.rows.length} budget issue${report.rows.length === 1 ? '' : 's'} in ${report.versionName}${report.totalsIncomplete ? '; totals are incomplete' : ''}.`
      : `No budget formula issues were found in ${report.versionName}.`;
    const shown = report.rows.slice(0, 40);
    return this.answer(text, {
      source: `Budget › ${report.versionName}`,
      card: {
        kind: 'collection',
        title: `Budget formula issues · ${report.versionName}`,
        table: {
          columns: [
            { key: 'kind', label: 'Kind', width: 125 },
            { key: 'label', label: 'Line / global', width: 190 },
            { key: 'detail', label: 'Detail', width: 280 },
          ],
          rows: shown.map(row => ({ id: row.id, cells: { kind: row.kind, label: row.label, detail: row.detail } })),
          total: report.rows.length, offset: 0, empty: 'No budget formula issues.',
        },
        notes: [
          ...report.notes,
          ...(report.rows.length > shown.length ? [`Showing ${shown.length} of ${report.rows.length} issues.`] : []),
          'Formula errors and unknown prices are not reported as zero; totals stay incomplete when errors exist.',
        ],
        ...(report.totalsIncomplete
          ? { warnings: [`Totals are incomplete because ${report.formulaErrorCount} line${report.formulaErrorCount === 1 ? '' : 's'} carry formula errors.`] }
          : {}),
      },
    });
  }

  private answerStaleQuantities(): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to check schedule quantities.');
    const report = staleQuantityReport(project);
    if ('message' in report) return this.unavailable(report.message);
    const text = report.rows.length
      ? `${report.rows.length} budget line${report.rows.length === 1 ? '' : 's'} need review against the active schedule in ${report.versionName}.`
      : `Budget quantities are up to date in ${report.versionName}.`;
    return this.answer(text, {
      source: `Budget › ${report.versionName}`,
      ...(report.pricingLabel ? { details: [`Pricing review: ${report.pricingLabel}`] } : {}),
      card: {
        kind: 'collection',
        title: `Stale quantities · ${report.versionName}`,
        table: {
          columns: [
            { key: 'state', label: 'State', width: 85 },
            { key: 'line', label: 'Line', width: 200 },
            { key: 'current', label: 'Budget qty', width: 90, align: 'right' },
            { key: 'schedule', label: 'Schedule qty', width: 95, align: 'right' },
            { key: 'delta', label: 'Change', width: 75, align: 'right' },
            { key: 'note', label: 'Note', width: 150 },
          ],
          rows: report.rows.map(row => ({
            id: row.id,
            cells: {
              state: row.state,
              line: row.label,
              current: formatNumber(row.currentQty),
              schedule: formatNumber(row.scheduleQty),
              delta: row.deltaLabel,
              note: row.message || '—',
            },
          })),
          total: report.rows.length, offset: 0, empty: 'No stale quantities.',
        },
        notes: [report.note, 'Read-only review from the active budget version and schedule; nothing is synced automatically.'],
      },
    });
  }

  private answerCompareDays(rawA: string, rawB: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to compare days.');
    const ra = this.resolveDateRef(rawA);
    if (ra.kind !== 'resolved') return this.invalid(ra.kind === 'invalid' ? ra.message : 'Which day do you mean?');
    const rb = this.resolveDateRef(rawB);
    if (rb.kind !== 'resolved') return this.invalid(rb.kind === 'invalid' ? rb.message : 'Which day do you mean?');
    if (ra.date === rb.date) return this.unavailable('Choose two different shoot days to compare.');
    const snap = snapshotSchedule(project);
    const a = findDay(snap, ra.date);
    if (!a) return this.answerNoDay(project, ra.date);
    const b = findDay(snap, rb.date);
    if (!b) return this.answerNoDay(project, rb.date);
    const rows = compareDaysData(project, a, b);
    return this.answer(`Compared ${dayHeading(a)} and ${dayHeading(b)} on the active calendar (${snap.calendarVersionName}).`, {
      source: `Day Manager › ${dayHeading(a)} / ${dayHeading(b)}`,
      card: {
        kind: 'collection',
        title: `${dayHeading(a)} vs ${dayHeading(b)}`,
        table: {
          columns: [
            { key: 'metric', label: 'Metric', width: 120 },
            { key: 'a', label: dayHeading(a), width: 190 },
            { key: 'b', label: dayHeading(b), width: 190 },
            { key: 'change', label: 'Change', width: 150 },
          ],
          rows: rows.map((row, index) => ({
            id: String(index),
            cells: { metric: row.metric, a: row.a, b: row.b, change: row.change },
          })),
          total: rows.length, offset: 0, empty: 'No comparison rows.',
        },
        notes: [
          `Basis: active schedule version ${snap.versionName} and calendar ${snap.calendarVersionName}; day headings are stable day/date keys.`,
          'Scheduled values are compared unless a Daily Report captured actual exists (shown separately as captured actual).',
        ],
      },
    });
  }

  private answerCompareScheduleVersions(rawA: string, rawB: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to compare schedule versions.');
    if (!rawA || !rawB) {
      return this.unavailable('Name two schedule versions to compare.', { details: [`Available: ${project.versions.map(version => version.name).join('; ')}`] });
    }
    const result = compareScheduleVersions(project, rawA, rawB);
    if ('message' in result) return this.unavailable(result.message, result.details ? { details: result.details } : {});
    return this.answer(`${result.a.name} vs ${result.b.name}: ${result.note}`, {
      source: `Schedule versions › ${result.a.name} / ${result.b.name}`,
      card: {
        kind: 'collection',
        title: `Schedule versions · ${result.a.name} vs ${result.b.name}`,
        table: {
          columns: [
            { key: 'day', label: 'Day', width: 190 },
            { key: 'state', label: 'State', width: 80 },
            { key: 'aScenes', label: `${result.a.name} scenes`, width: 75, align: 'right' },
            { key: 'bScenes', label: `${result.b.name} scenes`, width: 75, align: 'right' },
            { key: 'change', label: 'Change', width: 230 },
          ],
          rows: result.rows.map(row => ({
            id: row.dateKey,
            cells: {
              day: row.dayLabel,
              state: row.state,
              aScenes: row.aScenes == null ? '—' : String(row.aScenes),
              bScenes: row.bScenes == null ? '—' : String(row.bScenes),
              change: row.change,
            },
          })),
          total: result.rows.length, offset: 0, empty: 'No days to compare.',
        },
        notes: [
          result.note,
          'Unmatched dates (only in one version) are listed explicitly; both versions use the active calendar.',
        ],
      },
    });
  }

  private answerCompareBudgetVersions(rawA: string, rawB: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to compare budget versions.');
    if (!rawA || !rawB) {
      const names = project.budget?.versions.map(version => version.name).join('; ') || 'none';
      return this.unavailable('Name two budget versions to compare.', { details: [`Available: ${names}`] });
    }
    const result = compareBudgetVersions(project, rawA, rawB);
    if ('message' in result) return this.unavailable(result.message, result.details ? { details: result.details } : {});
    const fmt = (cents: number, version: typeof result.a) => formatMoneyExact(cents, {
      currency: version.currency, currencySymbol: version.currencySymbol || undefined, decimals: 2 as const,
    });
    const aNet = fmt(result.a.netCents, result.a);
    const bNet = fmt(result.b.netCents, result.b);
    const aGross = fmt(result.a.grossCents, result.a);
    const bGross = fmt(result.b.grossCents, result.b);
    const warnings: string[] = [];
    if (!result.sameCurrency) warnings.push(`Versions use different currencies (${result.a.currency} vs ${result.b.currency}); amounts are shown in each version's own currency.`);
    if (result.a.incomplete) warnings.push(`${result.a.name} totals are incomplete (formula errors exist).`);
    if (result.b.incomplete) warnings.push(`${result.b.name} totals are incomplete (formula errors exist).`);
    return this.answer(
      `${result.a.name} net ${aNet} vs ${result.b.name} net ${bNet}; ${result.rows.length} changed/unmatched line${result.rows.length === 1 ? '' : 's'}, ${result.unchanged} unchanged.`,
      {
        source: `Budget versions › ${result.a.name} / ${result.b.name}`,
        details: [
          `${result.a.name}: net ${aNet}, gross ${aGross}, ${result.a.lineCount} lines${result.a.incomplete ? ' (totals incomplete)' : ''}.`,
          `${result.b.name}: net ${bNet}, gross ${bGross}, ${result.b.lineCount} lines${result.b.incomplete ? ' (totals incomplete)' : ''}.`,
        ],
        card: {
          kind: 'collection',
          title: `Budget versions · ${result.a.name} vs ${result.b.name}`,
          table: {
            columns: [
              { key: 'line', label: 'Line', width: 170 },
              { key: 'state', label: 'State', width: 80 },
              { key: 'a', label: result.a.name, width: 110, align: 'right' },
              { key: 'b', label: result.b.name, width: 110, align: 'right' },
              { key: 'delta', label: 'Change', width: 100, align: 'right' },
            ],
            rows: result.rows.map(row => ({
              id: row.lineId,
              cells: { line: row.label, state: row.state, a: row.aDisplay, b: row.bDisplay, delta: row.deltaDisplay },
            })),
            total: result.rows.length, offset: 0, empty: 'No changed or unmatched lines.',
          },
          notes: [result.note, `${result.unchanged} line${result.unchanged === 1 ? '' : 's'} unchanged.`, 'Read-only comparison; no budget, version or quantity is changed.'],
          ...(warnings.length ? { warnings } : {}),
        },
      },
    );
  }

  private answerHealthCheck(rawDate?: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to run a health check.');
    const snap = snapshotSchedule(project);
    let date: string | undefined;
    let day: ReturnType<typeof findDay>;
    if (rawDate) {
      const res = this.resolveDateRef(rawDate);
      if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which day do you mean?');
      date = res.date;
      day = findDay(snap, date);
    }
    const report = productionHealthCheck(project, snap, day, date);
    const statusLabel: Record<HealthStatus, string> = { pass: 'Checked', issue: 'Issue', missing: 'Missing', skipped: 'Skipped' };
    const scopeLabel = day ? dayHeading(day) : date ? formatDateKey(date) : `active schedule ${snap.versionName}`;
    const text = report.ready
      ? `Ready — all ${report.checks.length} checks passed for ${scopeLabel}.`
      : `Not ready for ${scopeLabel} — ${report.issues} issue${report.issues === 1 ? '' : 's'}, ${report.missing} missing, ${report.skipped} skipped; ${report.passed} of ${report.checks.length} checks passed.`;
    return this.answer(text, {
      source: `Production health › ${snap.versionName} · ${snap.calendarVersionName}`,
      card: {
        kind: 'checklist',
        title: `Health check · ${scopeLabel}`,
        ...(day ? { actions: this.dayActions(day.date) } : {}),
        items: report.checks.map(check => ({
          id: check.id,
          label: check.label,
          detail: `${statusLabel[check.status]} — ${check.detail}`,
          ok: check.status === 'pass',
        })),
        notes: [
          `Checked: ${report.passed} · Issues: ${report.issues} · Missing: ${report.missing} · Skipped: ${report.skipped}.`,
          'Evidence comes from active schedule/calendar, links, crew call chains and the active budget; read-only, zero writes.',
        ],
        ...(!report.ready ? { warnings: ['Checks marked Missing or Skipped leave evidence incomplete; ready is never claimed on partial checks.'] } : {}),
      },
    });
  }

  private editGate(scope: VioletScope, project: Project | null): string | null {
    if (!project) return 'Open a project before asking Violet to change it.';
    if (scope.shared) return 'Violet cannot edit shared projects yet. Shared-project edits stay disabled until multiplayer safety checks ship (RM-490).';
    if (scope.readOnly || !scope.canEdit) return 'This project is read-only, so I can only answer questions and show calculations.';
    if (this.deps.hasInFlightEdits?.()) return 'An edit is still being typed in the app. Commit or cancel it first.';
    return null;
  }

  // ---- Date-slot queries -------------------------------------------------

  private handleDateQuery(direct: Interpretation, scope: VioletScope, project: Project | null, scopeKey: string): VioletReply {
    const intent = direct.intent as DateQueryIntent;
    if (!project) return this.unavailable('Open a project to answer that question.');
    if (intent === 'brief.conflicts' && (direct.slots.range === 'this week' || !direct.slots.date)) {
      return this.answerConflicts('week', project, scope);
    }
    const rawDate = direct.slots.date;
    if (!rawDate) {
      if (intent === 'brief.day') return this.answerBriefToday(project, scope);
      return this.unavailable('Which date should I use?');
    }
    const res = this.resolveDateRef(rawDate);
    if (res.kind === 'ambiguous') {
      const choices = res.options.map(o => ({ id: this.nextId('choice'), label: o.label, value: o.date }));
      this.pending = {
        type: 'query', intent, scopeKey, createdAt: this.nowMs(), missing: 'date',
        question: intent === 'day.call' ? 'Which date’s call do you want?' : 'Which date do you mean?', choices,
      };
      return this.clarify('Which date did you mean?', choices);
    }
    if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which date do you mean?');
    return this.answerDateQuery(intent, res.date, direct.slots.range);
  }

  private answerDateQuery(intent: DateQueryIntent, date: string, range?: string): VioletReply {
    const { project, scope } = this.currentScope();
    if (!project) return this.unavailable('Open a project to answer that question.');
    if (intent === 'brief.conflicts') return this.answerConflicts(date, project, scope, range);
    if (intent === 'brief.day') return this.answerBrief(date, project, scope);
    const snap = snapshotSchedule(project);
    const day = findDay(snap, date);
    if (!day) return this.answerNoDay(project, date);
    this.rememberDay(date);
    if (intent === 'day.call') {
      this.rememberQuery({ kind: 'dayCall', date });
      return this.answer(`${dayHeading(day)} starts at ${displayTime(day.callTime)}.`, {
        details: [`Date: ${formatDateKey(date)}`, `Scenes scheduled: ${day.scenes.length}`],
        source: `Production › Day Manager › ${dayHeading(day)} · ${snap.versionName}`,
        card: {
          kind: 'record', title: dayHeading(day),
          facts: [
            { id: 'date', label: 'Date', value: formatDateKey(date) },
            { id: 'call', label: 'Day call', value: displayTime(day.callTime) },
            { id: 'scenes', label: 'Scenes scheduled', value: String(day.scenes.length) },
          ],
          actions: this.dayActions(date),
        },
      });
    }
    // day.crew
    const roleLabels = new Map((project.crewRoles || []).map(r => [r.key, r.label]));
    const crew = day.crew.filter(c => !c.noCall).map(c => `${c.person.name} (${roleLabels.get(c.role) || c.dept || c.role})`);
    const cast = day.cast.map(c => c.name);
    if (crew.length === 0 && cast.length === 0) {
      this.rememberQuery({ kind: 'dayCrew', date });
      this.rememberCastResult([]);
      return this.answer(`No crew or cast are assigned to ${dayHeading(day)}.`, {
        details: [`Date: ${formatDateKey(date)}`],
        source: `Production › Day Manager › ${dayHeading(day)}`,
        card: {
          kind: 'collection', title: dayHeading(day),
          table: {
            columns: [
              { key: 'group', label: 'Group', width: 100 },
              { key: 'names', label: 'Assigned', width: 340 },
            ],
            rows: [], total: 0, offset: 0, empty: 'No crew or cast are assigned to this day.',
          },
          actions: this.dayActions(date),
        },
      });
    }
    const details: string[] = [];
    if (crew.length > 0) details.push(`Crew (${crew.length}): ${crew.join(', ')}`);
    else details.push('Crew: none assigned');
    if (cast.length > 0) details.push(`Cast (${cast.length}): ${cast.join(', ')}`);
    else details.push('Cast: none scheduled');
    const peopleRows = [
      { id: 'crew', cells: { group: `Crew · ${crew.length}`, names: crew.length ? crew.join(', ') : 'None assigned' } },
      { id: 'cast', cells: { group: `Cast · ${cast.length}`, names: cast.length ? cast.join(', ') : 'None scheduled' } },
    ];
    this.rememberQuery({ kind: 'dayCrew', date });
    this.rememberCastResult(day.cast.map(entry => entry.key));
    return this.answer(`${cast.length} cast · ${crew.length} crew\n${dayHeading(day)}`, {
      details, source: `Production › Day Manager › ${dayHeading(day)} · ${project.title || 'project'}`,
      card: {
        kind: 'collection', title: dayHeading(day),
        table: {
          columns: [
            { key: 'group', label: 'Group', width: 100 },
            { key: 'names', label: 'Assigned', width: 340 },
          ],
          rows: peopleRows, total: 2, offset: 0, empty: '',
        },
        actions: this.dayActions(date),
      },
    });
  }

  private answerNoDay(project: Project, date: string): VioletReply {
    const nonShoot = nonShootOn(project, date);
    if (nonShoot) return this.answer(`${formatDateKey(date)} is marked “${nonShoot.label}” and is not a shooting day.`);
    return this.answer(`No shoot is scheduled for ${formatDateKey(date)}.`);
  }

  private answerBriefToday(project: Project, scope: VioletScope): VioletReply {
    const date = localDateKey(this.deps.now());
    return this.answerBrief(date, project, scope);
  }

  private answerBrief(date: string, project: Project, _scope: VioletScope): VioletReply {
    const snap = snapshotSchedule(project);
    const day = findDay(snap, date);
    if (!day) return this.answerNoDay(project, date);
    this.rememberDay(date);
    const warnings = day.violations || [];
    const text = `Brief for ${dayHeading(day)}: ${displayTime(day.callTime)} day call, ${day.scenes.length} scene${day.scenes.length === 1 ? '' : 's'}, ${day.crew.filter(c => !c.noCall).length} crew assigned${warnings.length ? `, ${warnings.length} rule warning${warnings.length === 1 ? '' : 's'}` : ', no rule warnings'}.`;
    const details: string[] = [];
    const notes: string[] = [];
    if (day.scenes.length > 0) {
      const line = `Scenes: ${day.scenes.slice(0, 12).map(s => sceneLabel(s.scene)).join(', ')}${day.scenes.length > 12 ? '…' : ''}`;
      details.push(line); notes.push(line);
    }
    if (day.cast.length > 0) {
      const line = `Cast: ${day.cast.slice(0, 12).map(c => c.name).join(', ')}${day.cast.length > 12 ? '…' : ''}`;
      details.push(line); notes.push(line);
    }
    const warningList = warnings.slice(0, 6).map(w => w.message);
    if (warnings.length > 6) warningList.push(`…and ${warnings.length - 6} more rule warnings.`);
    for (const w of warnings.slice(0, 6)) details.push(`Warning: ${w.message}`);
    if (warnings.length > 6) details.push(`…and ${warnings.length - 6} more rule warnings.`);
    return this.answer(text, {
      details,
      source: `Production › Day Manager › ${dayHeading(day)} · Schedule ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
      card: {
        kind: 'record', title: dayHeading(day),
        facts: [
          { id: 'date', label: 'Date', value: formatDateKey(date) },
          { id: 'call', label: 'Day call', value: displayTime(day.callTime) },
          { id: 'scenes', label: 'Scenes', value: String(day.scenes.length) },
          { id: 'cast', label: 'Cast', value: String(day.cast.length) },
          { id: 'crew', label: 'Crew', value: String(day.crew.filter(c => !c.noCall).length) },
          { id: 'warnings', label: 'Rule warnings', value: warnings.length ? String(warnings.length) : 'None' },
        ],
        ...(notes.length ? { notes } : {}),
        ...(warningList.length ? { warnings: warningList } : {}),
        actions: this.dayActions(date),
      },
    });
  }

  private answerConflicts(rangeOrDate: 'week' | string, project: Project, _scope: VioletScope, _range?: string): VioletReply {
    const snap = snapshotSchedule(project);
    let days = snap.days;
    let scopeLabel: string;
    if (rangeOrDate === 'week') {
      const now = this.deps.now();
      const today = localDateKey(now);
      const mondayOffset = (now.getDay() + 6) % 7;
      const start = addDaysToKey(today, -mondayOffset);
      const end = addDaysToKey(start, 6);
      days = snap.days.filter(d => d.date >= start && d.date <= end);
      scopeLabel = `Week of ${start} to ${end}`;
    } else {
      days = snap.days.filter(d => d.date === rangeOrDate);
      scopeLabel = formatDateKey(rangeOrDate);
    }
    const withWarnings = days.filter(d => (d.violations || []).length > 0);
    const total = withWarnings.reduce((sum, d) => sum + d.violations.length, 0);
    if (days.length === 0) {
      return this.answer(`No shoot days fall in ${scopeLabel}, so there are no rule warnings to report.`, {
        source: `Schedule ${snap.versionName} · Rule warnings`,
        card: {
          kind: 'checklist', title: 'Conflicts',
          items: [{ id: 'none', label: 'No shoot days in this range', ok: true }],
        },
      });
    }
    if (total === 0) {
      return this.answer(`No rule warnings were found on the ${days.length} shoot day${days.length === 1 ? '' : 's'} in ${scopeLabel}.`, {
        source: `Schedule ${snap.versionName} · Rule warnings`,
        card: {
          kind: 'checklist', title: 'Conflicts',
          items: [{ id: 'clear', label: `No rule warnings on ${days.length} shoot day${days.length === 1 ? '' : 's'}`, ok: true }],
        },
      });
    }
    const details: string[] = [];
    for (const day of withWarnings.slice(0, 6)) {
      details.push(`${dayHeading(day)}: ${day.violations.map(v => v.message).join('; ')}`);
    }
    if (withWarnings.length > 6) details.push(`…and warnings on ${withWarnings.length - 6} more days.`);
    const items = withWarnings.flatMap(day => day.violations.map((v, i) => ({
      id: `${day.date}:${i}`, label: dayHeading(day), detail: v.message, ok: false,
    })));
    const conflictNotes: string[] = [];
    if (items.length > 24) {
      conflictNotes.push(`Showing the first 24 of ${items.length} rule warnings. Choose a date for the full list.`);
    }
    return this.answer(`${total} rule warning${total === 1 ? '' : 's'} across ${withWarnings.length} day${withWarnings.length === 1 ? '' : 's'} in ${scopeLabel}.`, {
      details,
      source: `Schedule ${snap.versionName} · Rule warnings (${scopeLabel})`,
      result: { value: total, display: String(total) },
      card: { kind: 'checklist', title: 'Conflicts', items: items.slice(0, 24), ...(conflictNotes.length ? { notes: conflictNotes } : {}) },
    });
  }

  // ---- Edit flow ---------------------------------------------------------

  private handleEditDate(base: Pending & { type: 'edit' }, rawDate: string, followUp: boolean): VioletReply {
    const res = this.resolveDateRef(rawDate);
    if (res.kind === 'ambiguous') {
      const choices = res.options.map(o => ({ id: this.nextId('choice'), label: o.label, value: o.date }));
      this.pending = { ...base, missing: 'date', createdAt: this.nowMs(), choices, question: 'Which date did you mean?' };
      return this.clarify('Which date did you mean?', choices);
    }
    if (res.kind !== 'resolved') {
      const message = res.kind === 'invalid' ? res.message : 'Which date?';
      this.pending = { ...base, createdAt: this.nowMs(), choices: undefined };
      if (followUp) return this.clarify(`${message} ${base.question}`, undefined, { examples: ['Day 2', 'tomorrow', 'Monday', '2026-12-21'] });
      return this.invalid(message, { examples: ['Day 2', 'tomorrow', 'Monday', '2026-12-21'] });
    }
    this.pending = null;
    const resolvedBase: Pending & { type: 'edit' } = { ...base, date: res.date, createdAt: this.nowMs() };
    if (base.kind === 'day.setCall') {
      const rawTime = base.rawTime || '';
      return this.handleEditTime(resolvedBase, rawTime, false);
    }
    return this.propose(resolvedBase);
  }

  private handleEditTime(base: Pending & { type: 'edit' }, rawTime: string, followUp: boolean): VioletReply {
    const res = resolveTime(rawTime);
    if (res.kind === 'ambiguous') {
      const choices = res.options.map(o => ({ id: this.nextId('choice'), label: o.label, value: o.time }));
      this.pending = { ...base, missing: 'time', rawTime: undefined, createdAt: this.nowMs(), choices, question: 'What time should the day call be?' };
      return this.clarify('Which time did you mean?', choices);
    }
    if (res.kind !== 'resolved') {
      const message = res.message || 'What time should the day call be?';
      this.pending = { ...base, missing: 'time', rawTime: undefined, createdAt: this.nowMs(), choices: undefined, question: 'What time should the day call be?' };
      if (followUp) return this.clarify(message, undefined, { examples: ['07:30', '7:30 PM'] });
      return this.invalid(message, { examples: ['07:30', '7:30 PM'] });
    }
    this.pending = null;
    return this.propose({ ...base, time: res.time, rawTime: undefined });
  }

  private propose(pending: Pending & { type: 'edit' }): VioletReply {
    const { scope, project, key } = this.currentScope();
    this.syncScope(key);
    const gate = this.editGate(scope, project);
    if (gate) return this.unavailable(`${gate} Nothing was changed.`);
    if (!project) return this.unavailable('Open a project before asking Violet to change it. Nothing was changed.');
    const request = pending.kind === 'day.setCall'
      ? { kind: 'day.setCall' as const, date: pending.date!, time: pending.time! }
      : { kind: 'scene.move' as const, sceneNumber: pending.sceneNumber || '', date: pending.date! };
    const planned = buildPlan(request, project, this.deps.getHeldRowIds?.());
    if ('message' in planned) return this.unavailable(`${planned.message} Nothing was changed.`, planned.details ? { details: planned.details } : {});
    const preview: StoredPreview = {
      id: this.nextId('proposal'), scopeKey: key, createdAt: this.nowMs(), plan: planned.plan,
    };
    this.preview = preview;
    this.pending = null;
    this.draft = null;
    return this.reply(this.previewReply(preview));
  }

  private reviewChanges(plan: VioletPlan, project: Project | null): { title: string; changes: { id: string; label: string; before: string; value: string }[] } {
    const request = plan.request;
    const snap = project ? snapshotSchedule(project) : null;
    if (request.kind === 'day.setCall') {
      const day = snap ? findDay(snap, request.date) : undefined;
      return {
        title: day ? dayHeading(day) : formatDateKey(request.date),
        changes: [{
          id: 'call', label: 'Day call',
          before: displayTime(day?.callTime || '08:00'),
          value: displayTime(request.time),
        }],
      };
    }
    const scene = (project?.scenes || []).find(s =>
      String(s.sceneNumber ?? '').trim().toLowerCase() === request.sceneNumber.trim().toLowerCase());
    const sourceDay = snap?.days.find(d => d.scenes.some(entry => entry.scene.id === scene?.id));
    const targetDay = snap ? findDay(snap, request.date) : undefined;
    return {
      title: scene ? sceneLabel(scene) : `Scene ${request.sceneNumber}`,
      changes: [{
        id: 'scene', label: 'Schedule',
        before: sourceDay ? dayHeading(sourceDay) : 'Boneyard',
        value: targetDay ? `${dayHeading(targetDay)} · end` : formatDateKey(request.date),
      }],
    };
  }

  private previewReply(preview: StoredPreview): VioletReply {
    const { project } = this.currentScope();
    const plan = preview.plan;
    const request = plan.request;
    const { title, changes } = this.reviewChanges(plan, project);
    const actions: CardAction[] = [
      this.issueAction(violetLabels.apply, { kind: 'apply', proposalId: preview.id }),
      this.issueAction(violetLabels.cancel, { kind: 'cancel' }),
    ];
    const table: VioletTable | undefined = request.kind === 'day.setCall'
      ? {
          columns: [
            { key: 'day', label: 'Shoot day', width: 230 },
            { key: 'call', label: 'Day call', width: 140, align: 'center', editor: 'time' },
          ],
          rows: [{
            id: 'call',
            cells: { day: title, call: displayTime(request.time) },
          }],
          total: 1, offset: 0, empty: '',
        }
      : undefined;
    const basis = plan.details
      .filter(line => !/^(?:Project:|Schedule version:|Calendar version:|Day call:|From:|To:)/.test(line))
      .join(' ');
    const card: VioletCard = {
      kind: 'review',
      title,
      status: violetLabels.preview,
      changes,
      ...(table ? { table } : {}),
      ...(basis ? { basis } : {}),
      ...(plan.warnings.length ? { warnings: plan.warnings } : {}),
      actions,
    };
    const details = [...plan.details, ...plan.warnings.map(w => `Warning: ${w}`)];
    return {
      kind: 'preview',
      text: `${plan.summary} Reply “yes” to confirm or “no” to cancel.`,
      details,
      source: plan.source,
      proposalId: preview.id,
      card,
    };
  }

  private commitPreview(expectedId?: string): VioletReply {
    const preview = this.preview;
    if (!preview) return this.unavailable('Nothing is waiting for confirmation.');
    if (expectedId && preview.id !== expectedId) {
      return this.unavailable(`${violetLabels.expired} Nothing was changed.`);
    }
    const { scope, project, key } = this.currentScope();
    this.syncScope(key);
    this.expireContext();
    if (!this.preview || this.preview.id !== preview.id) {
      return this.unavailable('That preview expired or the project changed. Nothing was changed. Ask again to see a fresh preview.');
    }
    const gate = this.editGate(scope, project);
    if (gate) { this.preview = null; return this.unavailable(`${gate} Nothing was changed.`); }
    if (!project) { this.preview = null; return this.unavailable('The project closed. Nothing was changed.'); }
    // Capture readable facts before dispatch, while the old values still exist.
    const appliedReview = this.reviewChanges(preview.plan, project);
    const appliedBasis = preview.plan.details
      .filter(line => !/^(?:Project:|Schedule version:|Calendar version:|Day call:|From:|To:)/.test(line))
      .join(' ');
    // Consume the single-use proposal before touching the store.
    this.preview = null;
    this.draft = null;
    const fresh = buildPlan(preview.plan.request, project, this.deps.getHeldRowIds?.());
    if ('message' in fresh) return this.unavailable(`${fresh.message} Nothing was changed.`);
    if (!samePlan(fresh.plan, preview.plan)) {
      return this.unavailable('The project changed after that preview, so I did not apply it. Nothing was changed. Ask again to see the updated preview.');
    }
    let dispatchError: string | null = null;
    try {
      this.deps.dispatch(fresh.plan.action);
    } catch (error) {
      dispatchError = error instanceof Error ? error.message : 'Lemon refused the change.';
    }
    const after = this.deps.getProject();
    if (dispatchError) {
      return this.unavailable(`Lemon refused the change: ${dispatchError}`, { source: fresh.plan.source });
    }
    if (!fresh.plan.verify(after)) {
      return this.reply({
        kind: 'outcome',
        text: 'The change was sent, but I could not verify the result in the open project. Check the project before trying again.',
        source: fresh.plan.source,
      });
    }
    const req = fresh.plan.request;
    const done = req.kind === 'day.setCall'
      ? `Done. ${formatDateKey(req.date)} now has a ${displayTime(req.time)} day call.`
      : `Done. Scene ${req.sceneNumber} is now scheduled on ${formatDateKey(req.date)}.`;
    return this.reply({
      kind: 'outcome', text: done, details: ['Verified in the open project.'], source: fresh.plan.source,
      card: {
        kind: 'review', title: appliedReview.title, status: violetLabels.applied,
        changes: appliedReview.changes,
        ...(appliedBasis ? { basis: appliedBasis } : {}),
        ...(fresh.plan.warnings.length ? { warnings: fresh.plan.warnings } : {}),
      },
    });
  }
}
