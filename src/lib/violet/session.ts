/**
 * Violet session — deterministic conversation + guarded execution (RM-484–490).
 * All state is in memory; nothing is persisted. Project handling is injected so
 * the same session runs headless in tests and inside the app's minimal host.
 */
import type { AppPlace } from '../appNav';
import { placeLabel } from '../appNav';
import type { Action } from '../../store/reducer';
import type { BudgetLine, CrewPerson, Project } from '../../types';
import { computeBudget } from '../budget/calc';
import { formatMoney } from '../budget/format';
import { formulaSymbols, LINK_QTY_SYMBOL, SYSTEM_GLOBAL_KEYS } from '../budget/formula';
import { answerKnowledgeHit, definitionPromptsForTerms, definitionPromptsForText, knowledgeChoiceLabel, knowledgeHitById, pickKnowledgeCandidate, resolveKnowledgeQuery, type KnowledgeAnswer } from './knowledge';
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
import { formatDuration } from '../timeUtils';
import { violetLabels, type CardAction, type DraftEdit, type VioletCard, type VioletTable } from './cards';
import { ELEMENT_CATEGORIES, getFieldItems } from '../categories';
import {
  categoryLabel, resolveCategoryWord, resolveDayNumber, resolveElementReference,
  resolveSelectedElementReference, sceneHasElement,
  type ElementReference,
} from './references';
import {
  crewForDepartment, daySceneCounts, departmentAssociationLinks, daysForElement, filterScenes,
  linksForElement, locationRevisits, rankElementsByScenes, removalImpact, resolveDepartmentName,
  scenesByNumber, scenesForDay, scenesForElement, sceneInfos, sharedScenes, type SceneInfo,
} from './queries';
import { getVioletSelection, type VioletSelection } from './selection';
import { buildVioletQueryContext } from './query/context';
import { executeReadQuery, type ReadClarificationField, type ReadExecutionResult } from './query/execute';
import { castFollowUps, elementFollowUps, roleResult } from './query/executeRecords';
import { crewDepartmentLabel, crewRateLabel, crewWorkingDays, findCrewPerson, findCrewRole, roleMatchKey } from './crewInfo';
import { canonicalLinkEndpoints, linkEndpointPhrase, resolveLinkEndpoint, type LinkEndpoint } from './linkEndpoints';
import { sceneTypeCatalog, sceneTypeDisplay, sceneTypeEquals, resolveSceneTypeOption } from './sceneTypes';
import type { VioletReadQuery } from './query/types';
import { continueDaySubject, continueReadQuery, lastReadDateRef } from './readFollowups';
import { violetSuggestions } from './suggestions';
import { GUIDED_FLOWS, WIKI_ACTION_HINTS, guidedChoices, matchGuidedFlow, type GuidedFlowId } from './actionTemplates';
import { requestVioletHandoff } from './handoff';
import { VIOLET_VARIANTS } from './variants';
import {
  draftCrewRole, draftLinkedReview, draftLink, validateCrewRoleDraft, type VioletDraftView,
} from './drafts';
import {
  editableFormKeys, inspectFormDraft, startBookingDraft, startCastDraft, startCrewAssignmentDraft,
  startDayAnnouncementDraft, startDayLocationDraft, startLinkDraft, startRuleDraft,
  type FormDraftHandoff, type FormDraftInspection, type FormDraftState,
} from './formDrafts';
import {
  answerCapabilities as hostAnswerCapabilities, answerCleanup as hostAnswerCleanup, answerDraftHandoff as hostAnswerDraftHandoff,
  clearWorkspace as hostClearWorkspace, filterLastScenes as hostFilterLastScenes, openDayByDate as hostOpenDayByDate,
  selectLastScenes as hostSelectLastScenes, syncWorkspaceAck as hostSyncWorkspaceAck,
  type ActionAnswerHost,
} from './actionAnswers';
import { reviewChangesFor } from './reviewChanges';
import {
  handleBudgetDraft, handleCallSheetChecklist, handleDepartmentReportDraft, handleDuplicateSchedule,
  handleSimulation, type AdvancedAnswerHost,
} from './advancedAnswers';
import type { VioletExplainHost } from './answerHost';
import {
  answerCompanyMove, answerCrewCalls, answerCrewWorkload, answerDayTiming, answerElementCall,
  answerEarliestCall, answerEmptyDays, answerLongestDays, answerOverrides, answerPrecalls,
  answerTurnaround,
} from './timelineAnswers';
import {
  answerBrokenLinks, answerBudgetDependencies, answerBudgetFormulaIssues, answerCompareBudgetVersions,
  answerCompareDays, answerCompareScheduleVersions, answerHealthCheck, answerMissingRates,
  answerRatesAbove, answerRatesRank, answerStaleQuantities,
} from './reportAnswers';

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
    }
  | {
      type: 'read';
      scopeKey: string;
      createdAt: number;
      query: VioletReadQuery;
      field: ReadClarificationField;
      question: string;
      choices?: VioletChoice[];
    }
  | {
      type: 'knowledge';
      scopeKey: string;
      createdAt: number;
      question: string;
      candidateIds: string[];
      choices?: VioletChoice[];
    }
  | {
      type: 'guided';
      scopeKey: string;
      createdAt: number;
      flow: GuidedFlowId;
      stepIndex: number;
      values: Record<string, string>;
      question: string;
      choices?: VioletChoice[];
    }
  | {
      type: 'element';
      scopeKey: string;
      createdAt: number;
      input: string;
      phrase: string;
      options: ElementReference[];
      question: string;
      choices?: VioletChoice[];
    };

type GuidedPending = Extract<Pending, { type: 'guided' }>;

interface StoredPreview {
  id: string;
  scopeKey: string;
  createdAt: number;
  selectionRevision: string;
  plan: VioletPlan;
}

interface StoredEditDraft {
  type: 'edit';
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

interface StoredFormDraft {
  type: 'form';
  scopeKey: string;
  createdAt: number;
  messageId: string;
  form: FormDraftState;
  errors: Record<string, string>;
  reviewActionId?: string;
  cancelActionId?: string;
  handoffActionId?: string;
  handoffKey?: string;
}

type StoredDraft = StoredEditDraft | StoredFormDraft;

type SceneQuerySpec = {
  kind: 'scenesFilter';
  intExt?: string;
  dayNight?: string;
  dayDate?: string;
  scheduled?: boolean;
  unplaced?: boolean;
  element?: string;
  exclude?: string;
  missing?: string[];
  location?: string;
};

type QuerySpec =
  | SceneQuerySpec
  | { kind: 'entityScenes'; element: string }
  | { kind: 'entityDays'; element?: string; location?: string }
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
  | { kind: 'departmentCrew'; department: string; date?: string }
  | { kind: 'crewRole'; role: string; date?: string }
  | { kind: 'castPerformer'; element: string };

type ActionTarget =
  | { kind: 'pageShootDays'; offset: number }
  | { kind: 'query'; intent: DateQueryIntent; date: string; range?: string }
  | { kind: 'runQuery'; query: QuerySpec; offset?: number; replace?: boolean }
  | { kind: 'navigate'; target: string }
  | { kind: 'guided'; flow: GuidedFlowId }
  | { kind: 'openPlace'; place: AppPlace }
  | { kind: 'readQuery'; query: VioletReadQuery }
  | { kind: 'openDay'; date: string }
  | { kind: 'openCallSheet'; date: string }
  | { kind: 'openSceneSheet'; sceneId: string }
  | { kind: 'simulateReview'; request: VioletEditRequest; selectionRevision: string }
  | { kind: 'selectLastScenes' }
  | { kind: 'filterLastScenes' }
  | { kind: 'clearWorkspace'; target: 'selection' | 'filter' | 'all' }
  | { kind: 'apply'; proposalId: string }
  | { kind: 'cancel' }
  | { kind: 'reviewDraft' };

interface VioletContext {
  scopeKey: string;
  lastDayDate?: string;
  lastQuery?: QuerySpec;
  lastReadQuery?: VioletReadQuery;
  lastResult?: { kind: 'cast'; ids: string[] };
  lastElement?: { category: string; key: string };
  lastSceneResult?: { ids: string[]; label: string };
  /** Latest reply that owns a live paged table (survives boundary messages). */
  lastPagerMessageId?: string;
  selectionRevision?: string;
}

const DEICTIC_ELEMENT_RE = /^(?:this|that|the\s+selected|selected)(?:\s+([A-Za-z][A-Za-z &'/]*?))?$/i;

interface StoredAction {
  scopeKey: string;
  createdAt: number;
  expiresAt?: number;
  target: ActionTarget;
}

let violetSessionSerial = 0;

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
  private variantCounts = new Map<string, number>();
  private suggestionRotation = 0;
  private followUpRotation = 0;
  private actionSerial = 0;
  private messages: VioletMessage[] = [];
  private actions = new Map<string, StoredAction>();
  private pendingSelectionRequestId: string | null = null;
  private lastWorkspaceAckKey: string | null = null;
  private readonly sessionTag = `s${++violetSessionSerial}`;
  private selectionEpoch = 0;
  private lastSelectionObserved: { scopeKey: string; revision: string } | null = null;
  /** Input currently being routed + one chosen ambiguous element override. */
  private routeInput: string | null = null;
  private elementOverride: { phrase: string; ref: ElementReference } | null = null;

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
    this.elementOverride = null;
  }

  /** Host close / project, version or access change: discard context + transcript. */
  resetConversation(): void {
    this.pending = null;
    this.preview = null;
    this.draft = null;
    this.context = null;
    this.messages = [];
    this.variantCounts.clear();
    this.suggestionRotation = 0;
    this.followUpRotation = 0;
    this.actions.clear();
    this.pendingSelectionRequestId = null;
    this.lastWorkspaceAckKey = null;
  }

  /** Consume a Schedule-view selection acknowledgement once and report it. */
  syncWorkspaceAck(): VioletReply | null {
    return hostSyncWorkspaceAck(this.actionHost());
  }

  private nextId(prefix: string): string {
    this.serial += 1;
    return `${prefix}-${this.sessionTag}-${this.serial}`;
  }

  /** Rotate through default-reply phrasing so repeats feel natural (deterministic per session). */
  private variant(key: string): string {
    const options = VIOLET_VARIANTS[key] || [''];
    const count = this.variantCounts.get(key) ?? 0;
    this.variantCounts.set(key, count + 1);
    return options[count % options.length];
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
    for (const action of reply.actions || []) add(action);
    return ids;
  }

  private issueAction(label: string, target: ActionTarget, disabledReason?: string): CardAction {
    if (disabledReason) return { id: '', label, disabledReason };
    this.actionSerial += 1;
    const id = `act-${this.sessionTag}-${this.actionSerial}`;
    const { key } = this.currentScope();
    const now = this.nowMs();
    const expiresAt = target.kind === 'simulateReview' ? now + PENDING_TTL_MS : undefined;
    this.actions.set(id, { scopeKey: key, createdAt: now, ...(expiresAt ? { expiresAt } : {}), target });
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
    if (stored.expiresAt !== undefined && this.nowMs() > stored.expiresAt) {
      this.actions.delete(id);
      return false;
    }
    if (stored.target.kind === 'apply') {
      if (!this.preview || this.preview.id !== stored.target.proposalId) return false;
      if (this.preview.selectionRevision !== this.currentSelectionRevision()) return false;
    }
    if (stored.target.kind === 'simulateReview') {
      if (stored.target.selectionRevision !== this.currentSelectionRevision()) return false;
    }
    if (stored.target.kind === 'cancel' && !this.preview && !this.draft) return false;
    const latest = this.messages[this.messages.length - 1];
    if (latest && latest.role === 'violet' && this.actionTargets(latest.reply).includes(id)) return true;
    // An active review draft keeps its own controls even after a newer
    // informational reply (for example “Review the changed draft first”).
    if (!this.draft) return false;
    const owner = this.messages.find(message => message.id === this.draft!.messageId);
    return !!owner && owner.role === 'violet' && this.actionTargets(owner.reply).includes(id);
  }

  private currentSelectionRevision(): string {
    const selection = this.syncSelection();
    return `${this.selectionEpoch}:${this.selectionRevisionOf(selection)}`;
  }

  private isChoiceLive(id: string): boolean {
    if (!this.pending) return false;
    const { key } = this.currentScope();
    return this.pending.scopeKey === key && !!this.pending.choices?.some(c => c.id === id);
  }

  /** Strip controls that can no longer act without altering stored facts. */
  private presentReply(messageId: string, source: VioletReply, latest: boolean): VioletReply {
    const reply: VioletReply = JSON.parse(JSON.stringify(source));
    const activePreview = !!this.preview && reply.proposalId === this.preview.id
      && this.preview.selectionRevision === this.currentSelectionRevision();
    const activeDraft = !!this.draft && this.draft.messageId === messageId;
    if (!latest) delete reply.examples;
    if (reply.choices) {
      reply.choices = reply.choices.filter(choice => latest && this.isChoiceLive(choice.id));
      if (!reply.choices.length) delete reply.choices;
    }
    if (reply.actions) {
      reply.actions = reply.actions.filter(action => latest && this.isActionLive(action.id));
      if (!reply.actions.length) delete reply.actions;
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
    const { key } = this.currentScope();
    if (!this.lastSelectionObserved || this.lastSelectionObserved.scopeKey !== key) {
      this.selectionEpoch += 1;
      this.lastSelectionObserved = { scopeKey: key, revision };
    } else if (this.lastSelectionObserved.revision !== revision) {
      // Monotonic: A→B→A must not revive a stale preview/action.
      this.selectionEpoch += 1;
      this.lastSelectionObserved.revision = revision;
    }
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

  private static readonly SCENE_LIST_KINDS = new Set<QuerySpec['kind']>([
    'scenesFilter', 'entityScenes', 'sharedScenes', 'castSetScenes', 'selectedScenes', 'dayScenes',
  ]);

  private rememberQuery(query: QuerySpec): void {
    const context = this.contextForScope();
    context.lastQuery = query;
    context.lastReadQuery = undefined;
    if (!VioletSession.SCENE_LIST_KINDS.has(query.kind)) context.lastSceneResult = undefined;
    if (query.kind === 'dayScenes' || query.kind === 'dayCrew' || query.kind === 'dayCall') context.lastDayDate = query.date;
  }

  private rememberSceneResult(ids: string[], label: string): void {
    const context = this.contextForScope();
    context.lastSceneResult = { ids: [...new Set(ids)], label };
  }

  /** “selected” targets live selection; “those/these/them” target the last scene list. */
  private resolveReferencedSceneIds(ref: string): string[] {
    const text = ref.toLowerCase();
    if (/\bselected\b/.test(text) && !/\b(?:those|these|them)\b/.test(text)) {
      return this.syncSelection().sceneIds || [];
    }
    if (/\b(?:those|these|them)\b/.test(text)) {
      const last = this.context?.lastSceneResult;
      return last && last.ids.length ? [...last.ids] : [];
    }
    return this.syncSelection().sceneIds || [];
  }

  private rememberCastResult(ids: string[]): void {
    const context = this.contextForScope();
    context.lastResult = { kind: 'cast', ids };
  }

  private rememberElement(ref: { category: string; key: string }): void {
    const context = this.contextForScope();
    context.lastElement = { category: ref.category, key: String(ref.key) };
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
  private resolveDateRef(
    raw: string,
    options: { remember?: boolean; thatDay?: string } = {},
  ): DateResolution {
    const text = raw.trim();
    const lower = text.toLowerCase();
    const remember = options.remember !== false;
    const selection = this.syncSelection();
    if (lower === 'this day' || lower === 'selected day' || lower === 'the selected day') {
      if (selection.dayDate) {
        if (remember) this.rememberDay(selection.dayDate);
        return { kind: 'resolved', date: selection.dayDate };
      }
      return { kind: 'invalid', message: 'No day is selected. Say a day number such as Day 2, or give a date.' };
    }
    if (lower === 'that day') {
      const date = options.thatDay ?? this.context?.lastDayDate;
      if (date) return { kind: 'resolved', date };
      return { kind: 'invalid', message: 'Which day do you mean? Say a day number such as Day 2, or give a date.' };
    }
    const dayNumber = /^day\s+(\d{1,3})$/i.exec(text);
    if (dayNumber) {
      const project = this.deps.getProject();
      if (!project) return { kind: 'invalid', message: 'Open a project to look up a day number.' };
      const day = resolveDayNumber(snapshotSchedule(project), Number(dayNumber[1]));
      if (!day) return { kind: 'invalid', message: `There is no Day ${dayNumber[1]} in the active schedule.` };
      if (remember) this.rememberDay(day.date);
      return { kind: 'resolved', date: day.date };
    }
    const res = resolveDate(raw, this.deps.now());
    if (res.kind === 'resolved' && remember) this.rememberDay(res.date);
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

  /** Build a knowledge answer reply with collapsible sections, destination
   *  action and related-question chips. Read-only. */
  /** Page-, mini-tab- and state-aware fallback suggestions (same builder as the modal). */
  private fallbackExamples(count = 4): string[] {
    const { project, scope } = this.currentScope();
    const rotation = this.suggestionRotation++;
    const seen = this.seenPromptKeys();
    const selection = this.syncSelection();
    const lists = (start: number) => violetSuggestions(
      scope.activeTab, project, this.deps.now(), scope.activeSubTab, scope.activeSubMode, start, selection,
    ).filter(item => !item.prefill).map(item => item.request);
    const fresh: string[] = [];
    const all: string[] = [];
    for (let step = 0; step < 8 && (fresh.length < count || all.length === 0); step += 1) {
      for (const request of lists(rotation + step)) {
        if (!all.includes(request)) all.push(request);
        if (!seen.has(this.promptKey(request)) && !fresh.includes(request)) fresh.push(request);
        if (fresh.length >= count && all.length > 0) break;
      }
    }
    const picked = fresh.slice(0, count);
    for (const request of all) {
      if (picked.length >= count) break;
      if (!picked.includes(request)) picked.push(request);
    }
    if (rotation % 2 === 1) {
      const related = this.relatedScopeSuggestion(rotation);
      if (related && !picked.slice(0, count - 1).includes(related)) {
        if (picked.length < count) picked.push(related);
        else picked[count - 1] = related;
      }
    }
    const def = this.scopeDefinitionPrompts(rotation)
      .find(prompt => !seen.has(this.promptKey(prompt)) && !picked.includes(prompt));
    if (def) {
      if (picked.length < count) picked.push(def);
      else if (count > 1) picked[count - 1] = def;
    }
    return picked.slice(0, count);
  }

  private knowledgeAnswerReply(answer: KnowledgeAnswer): VioletReply {
    const actions: CardAction[] = answer.action
      ? [this.issueAction(`Open ${placeLabel(answer.action)}`, { kind: 'openPlace', place: answer.action })]
      : [];
    const hintFlow = answer.wikiId ? WIKI_ACTION_HINTS[answer.wikiId] : undefined;
    if (hintFlow) {
      const { scope } = this.currentScope();
      const editFlow = !['call-sheet'].includes(hintFlow);
      if (!editFlow || (!scope.shared && !scope.readOnly && scope.canEdit)) {
        actions.push(this.issueAction(`Do it: ${GUIDED_FLOWS[hintFlow].prompt}`, { kind: 'guided', flow: hintFlow }));
      }
    }
    const examples = [...new Set([
      ...answer.related,
      ...definitionPromptsForTerms(answer.terms || [], 2),
    ])];
    return this.answer(answer.text, {
      ...(answer.details.length ? { details: answer.details } : {}),
      ...(answer.sections.length ? { sections: answer.sections } : {}),
      ...(actions.length ? { actions } : {}),
      ...(examples.length ? { examples } : {}),
      ...(answer.source ? { source: answer.source } : {}),
    });
  }

  /** True when the destination is the page/mini-tab the user is already on. */
  private isCurrentPlace(place: AppPlace): boolean {
    const { scope } = this.currentScope();
    if (scope.activeTab !== place.tab) return false;
    if (place.sub && scope.activeSubTab) return scope.activeSubTab === place.sub && (!place.mode || !scope.activeSubMode || scope.activeSubMode === place.mode);
    if (place.sub && !scope.activeSubTab) return false;
    if (place.mode && scope.activeSubMode) return scope.activeSubMode === place.mode;
    return true;
  }

  /** Hide "Open X" buttons that would navigate to the page you are already on. */
  private actionHiddenHere(action: CardAction): boolean {
    if (!action.id || !/^Open\b/i.test(action.label)) return false;
    const stored = this.actions.get(action.id);
    if (!stored) return false;
    if (stored.target.kind === 'openPlace') return this.isCurrentPlace(stored.target.place);
    if (stored.target.kind === 'navigate') {
      const place = resolvePlace(stored.target.target);
      return place ? this.isCurrentPlace(place) : false;
    }
    return false;
  }

  /** Mini-tab/selection-aware fallback prompts (same builder as starters). */
  private contextFollowUps(limit = 4): string[] {
    const { project, scope } = this.currentScope();
    if (!project) return ['What can you do?'];
    const rotation = this.followUpRotation++;
    const seen = this.seenPromptKeys();
    const suggestions = violetSuggestions(
      scope.activeTab, project, this.deps.now(), scope.activeSubTab, scope.activeSubMode, rotation, this.syncSelection(),
    );
    const useful = suggestions
      .filter(item => !item.prefill && !matchGuidedFlow(item.request))
      .map(item => item.request);
    const pool = [...new Set(useful.length
      ? useful
      : suggestions.filter(item => !item.prefill).map(item => item.request))];
    const picked: string[] = [];
    const definitions = this.scopeDefinitionPrompts(rotation).filter(prompt => !seen.has(this.promptKey(prompt)));
    const resolveSlots = Math.max(0, limit - Math.min(definitions.length, 2));
    for (const prompt of pool) {
      if (picked.length >= resolveSlots) break;
      if (!seen.has(this.promptKey(prompt)) && !picked.includes(prompt)) picked.push(prompt);
    }
    // Most follow-ups stay in the active mini-tab; every other fallback adds
    // one related suggestion from a neighbouring surface.
    if (rotation % 2 === 1 && resolveSlots > 1) {
      const related = this.relatedScopeSuggestion(rotation);
      if (related && !picked.includes(related)) picked.splice(Math.max(0, picked.length - 1), 1, related);
    }
    for (const prompt of definitions) {
      if (picked.length >= limit) break;
      if (!picked.includes(prompt)) picked.push(prompt);
    }
    for (const prompt of pool) {
      if (picked.length >= limit) break;
      if (!picked.includes(prompt)) picked.push(prompt);
    }
    return picked.slice(0, limit);
  }

  /** Contextual glossary terms for the active tab/mini-tab. */
  private scopeDefinitionPrompts(rotation: number): string[] {
    const { scope } = this.currentScope();
    const key = `${scope.activeTab}/${scope.activeSubTab ?? ''}`;
    const byKey: Record<string, string[]> = {
      'schedule/': ['Stripboard', 'Boneyard', 'Call time'],
      'calendar/calendar': ['Day type', 'Calendar version', 'Day break'],
      'calendar/dayTypes': ['Day type', 'Calendar version'],
      'breakdown/elements': ['Element Manager', 'Board ID', 'Custom category'],
      'breakdown/sheet': ['Board ID', 'Eighths', 'Scene split'],
      'breakdown/glide': ['Glide Breakdown', 'Board ID', 'Tag'],
      'breakdown/script': ['Script body', 'Scene split', 'Cut scenes'],
      'budget/budget': ['Fringe', 'Formula', 'Budget version'],
      'budget/cost': ['Actual', 'ETC', 'Variance'],
      'budget/expenses': ['Actual', 'Committed', 'Purchase order (PO)'],
      'budget/library': ['Fringe', 'Markup', 'Contingency'],
      'design/designer': ['Report block', 'Collection', 'Repeat', 'Free table'],
      'design/colors': ['Color rule', 'Scene Strip Colors', 'Fallback color'],
      'design/ribbons': ['Ribbon design', 'Ribbon layout'],
      'reports/doods': ['DOOD', 'Report design', 'Call sheet'],
      'reports/elementBreakdown': ['Summary token', 'Report design'],
      'production/days': ['Day Manager', 'Call-time stage', 'Crew template'],
      'production/crew': ['Crew template', 'Crew link', 'Department precall'],
      'production/locations': ['Location type'],
      'rules/': ['Max Hours', 'Date Restriction', 'Time Window', 'Cast Conflict'],
    };
    const terms = byKey[key]
      || byKey[`${scope.activeTab}/`]
      || ['Stripboard', 'Call time', 'Board ID', 'Fringe', 'Report block', 'Day Manager'];
    if (!terms.length) return [];
    const offset = ((rotation % terms.length) + terms.length) % terms.length;
    const rotated = [...terms.slice(offset), ...terms.slice(0, offset)];
    return definitionPromptsForTerms(rotated, 2);
  }

  /** Adjacent mini-tabs/tabs that make sense as occasional cross-surface suggestions. */
  private relatedScopeSuggestion(rotation: number): string | undefined {
    const { project, scope } = this.currentScope();
    if (!project) return undefined;
    const sameTabSubs: Record<string, string[]> = {
      breakdown: ['elements', 'sheet', 'script', 'glide'],
      calendar: ['calendar', 'dayTypes'],
      design: ['designer', 'colors', 'ribbons'],
      reports: ['doods', 'elementBreakdown'],
      budget: ['budget', 'cost', 'expenses', 'library'],
      production: ['days', 'crew', 'locations'],
    };
    const relatedTabs: Record<string, string[]> = {
      schedule: ['calendar', 'production', 'breakdown', 'rules'],
      calendar: ['schedule', 'production', 'rules'],
      breakdown: ['schedule', 'calendar', 'reports'],
      budget: ['production', 'breakdown', 'schedule'],
      design: ['reports', 'production', 'breakdown'],
      reports: ['design', 'breakdown', 'schedule'],
      production: ['schedule', 'calendar', 'rules', 'breakdown'],
      rules: ['calendar', 'schedule', 'production'],
    };
    const scopes: { tab: string; sub?: string }[] = [];
    for (const sub of sameTabSubs[scope.activeTab] || []) {
      if (scope.activeTab === 'breakdown' && sub === scope.activeSubTab) continue;
      if (scope.activeTab === 'budget' && sub === scope.activeSubTab) continue;
      if (scope.activeTab === 'design' && sub === scope.activeSubTab) continue;
      if (scope.activeTab === 'reports' && sub === scope.activeSubTab) continue;
      if (scope.activeTab === 'calendar' && sub === scope.activeSubTab) continue;
      if (scope.activeTab === 'production' && sub === scope.activeSubTab) continue;
      scopes.push({ tab: scope.activeTab, sub });
    }
    for (const tab of relatedTabs[scope.activeTab] || []) {
      if (tab !== scope.activeTab) scopes.push({ tab });
    }
    if (!scopes.length) return undefined;
    const seen = this.seenPromptKeys();
    const now = this.deps.now();
    const selection = this.syncSelection();
    const currentPool = new Set<string>();
    for (let r = 0; r < 8; r += 1) {
      for (const item of violetSuggestions(scope.activeTab, project, now, scope.activeSubTab, scope.activeSubMode, rotation + r, selection)) {
        currentPool.add(item.request);
      }
    }
    for (let step = 0; step < scopes.length * 2; step += 1) {
      const item = scopes[(rotation + step) % scopes.length];
      const suggestions = violetSuggestions(item.tab, project, now, item.sub, undefined, rotation + step, selection);
      for (const suggestion of suggestions) {
        if (suggestion.prefill || matchGuidedFlow(suggestion.request)) continue;
        if (currentPool.has(suggestion.request)) continue;
        if (!seen.has(this.promptKey(suggestion.request))) return suggestion.request;
      }
    }
    // If everything adjacent was already offered, still fall back to a related one.
    for (let step = 0; step < scopes.length; step += 1) {
      const item = scopes[(rotation + step) % scopes.length];
      const suggestion = violetSuggestions(item.tab, project, now, item.sub, undefined, rotation + step, selection)
        .find(entry => !entry.prefill && !matchGuidedFlow(entry.request));
      if (suggestion) return suggestion.request;
    }
    return undefined;
  }

  private replyDayDate(reply: VioletReply): string | undefined {
    const { project } = this.currentScope();
    if (!project) return undefined;
    const card = reply.card;
    const facts = card?.kind === 'record' ? card.facts : [];
    const snap = snapshotSchedule(project);
    for (const fact of facts) {
      if (!/date|day/i.test(`${fact.id} ${fact.label}`)) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(fact.value) && findDay(snap, fact.value)) return fact.value;
      const dayN = /^Day\s+(\d{1,3})/i.exec(fact.value);
      if (dayN) {
        const found = snap.days.find(day => day.chronoDay === Number(dayN[1]));
        if (found) return found.date;
      }
    }
    const hay = [card?.title, reply.text, ...facts.map(fact => fact.value), ...(reply.details || [])].filter(Boolean).join(' ');
    const dayN = /\bDay\s+(\d{1,3})\b/.exec(hay);
    if (dayN) {
      const found = snap.days.find(day => day.chronoDay === Number(dayN[1]));
      if (found) return found.date;
    }
    const iso = /\b(\d{4}-\d{2}-\d{2})\b/.exec(hay);
    if (iso && findDay(snap, iso[1])) return iso[1];
    const dayCard = /\b(?:day|call|wrap|schedule|crew|cast)\b/i.test(card?.title || '') && facts.length > 0;
    return dayCard ? this.context?.lastDayDate : undefined;
  }

  /** Contextual follow-up chips for a card answer that has none. */
  private inferredFollowUps(reply: VioletReply): string[] {
    const card = reply.card;
    const { project } = this.currentScope();
    if (!card || !project) return [];
    const dedupe = (list: string[]) => [...new Set(list.filter(Boolean))];
    const fact = (ids: string[]) => card.kind === 'record'
      ? card.facts.find(item => ids.includes(item.id.toLowerCase()) || ids.includes(item.label.toLowerCase()))?.value
      : undefined;
    const title = card.title || '';
    const text = reply.text || '';
    const nextDate = this.nextShootDayDate();

    // Role cards: crew role, department, days and rate → person/day/department follow-ups.
    const roleLabel = fact(['role']);
    const crewValue = fact(['crew', 'scheduled']);
    if (roleLabel && crewValue) {
      const names = crewValue.split(/\s*,\s*/).map(name => name.trim())
        .filter(name => name && !/^none$|^—$/i.test(name));
      const dept = fact(['department'])
        || crewDepartmentLabel(project, (project.crewRoles || []).find(role =>
          role.label === roleLabel || roleMatchKey(role.label) === roleMatchKey(roleLabel)));
      const chips: string[] = [];
      if (names.length === 1) chips.push(`Which days is ${names[0]} working?`);
      else if (names.length > 1) chips.push(`Which days is the ${roleLabel} working?`);
      if (dept && dept !== 'Other') chips.push(`Who is working in ${dept} department?`);
      const dateFact = fact(['date']);
      if (dateFact && /^\d{4}-\d{2}-\d{2}$/.test(dateFact)) chips.push(...this.dayFollowUpExamples(dateFact));
      else if (nextDate) chips.push(`Who’s working ${nextDate}?`);
      return dedupe(chips).slice(0, 3);
    }
    // Crew person record.
    const nameFact = fact(['name']);
    if (nameFact && roleLabel && fact(['department', 'days'])) {
      const dept = fact(['department']);
      const chips = [`Which days is ${nameFact} working?`, `Who is the ${roleLabel}?`];
      if (dept && dept !== 'Other') chips.push(`Who is working in ${dept} department?`);
      return dedupe(chips).slice(0, 3);
    }

    // Day-scoped answers.
    const dayDate = this.replyDayDate(reply);
    if (dayDate) {
      const day = findDay(snapshotSchedule(project), dayDate);
      const ids = card.kind === 'record' ? new Set(card.facts.map(item => item.id)) : new Set<string>();
      const isCall = /starts at/i.test(text) || (ids.has('call') && !ids.has('wrap') && !ids.has('scenes'));
      const isCrew = /scheduled on|· Cast|· Crew/i.test(`${text} ${title}`) || /^(?:Cast|Crew) ·/i.test(title);
      const isBrief = / wrap |scheduled span/i.test(text) || (ids.has('wrap') && ids.has('scenes'));
      const chips: string[] = [];
      if (!isBrief) chips.push(`Brief me on ${dayDate}`);
      if (!isCrew) chips.push(`Who’s working ${dayDate}?`);
      if (!isCall && day) chips.push(`What’s Day ${day.chronoDay}’s call?`);
      if ((project.rules || []).length || card.warnings?.length) chips.push('Any conflicts this week?');
      if (chips.length) return dedupe(chips).slice(0, 3);
    }

    // Rule-conflict checklists.
    if (/conflict/i.test(title) || /rule warning/i.test(text)) {
      return ['How do I fix a rule violation?', 'How do I mark a day off, hold or travel?', 'How do I use calendar versions?'];
    }

    // Budget cards.
    const budgetish = /budget|net estimate|gross estimate/i.test(`${title} ${text}`)
      || (card.kind === 'record' && /\bBudget (?:line|account|global)\b/i.test(title));
    if (budgetish) {
      const chips: string[] = [];
      if (!/budget estimate|net estimate/i.test(text)) chips.push("What’s our budget?");
      chips.push('Show budget formula errors', 'Who is missing a rate?');
      return dedupe(chips).slice(0, 3);
    }

    // Rates / comparisons.
    if (/\brates?\b/i.test(`${title} ${text}`)) {
      return ['Rank cast rates per day', 'Who is missing a rate?', "What’s our budget?"];
    }

    // Scene cards.
    const sceneMatch = /^Scene\s+#?([A-Za-z0-9.-]+)/i.exec(title);
    if (sceneMatch) {
      return [`Who's in scene ${sceneMatch[1]}?`, `Where is scene ${sceneMatch[1]}?`];
    }

    // Call-chain sequences and any card that mentions a day.
    if (/call chain/i.test(title)) {
      const fallbackDay = dayDate || this.context?.lastDayDate || nextDate;
      return fallbackDay ? this.dayFollowUpExamples(fallbackDay).slice(0, 3) : this.contextFollowUps(4);
    }

    // Everything else respects the current tab/mini-tab and live selection.
    return this.contextFollowUps(4);
  }

  private promptKey(text: string): string {
    return text.toLowerCase().replace(/[’']/g, "'")
      .replace(/\b(?:a|an|the)\b/g, ' ')
      .replace(/\s+/g, ' ').replace(/[?!.]+$/g, '').trim();
  }

  /** Prompts already asked or previously offered as chips in this conversation. */
  private seenPromptKeys(): Set<string> {
    const seen = new Set<string>();
    for (const message of this.messages) {
      if (message.role === 'user') {
        seen.add(this.promptKey(message.reply.text));
      } else {
        for (const example of message.reply.examples || []) seen.add(this.promptKey(example));
      }
    }
    return seen;
  }

  private reply(reply: VioletReply): VioletReply {
    if (reply.actions?.length) {
      reply.actions = reply.actions.filter(action => !this.actionHiddenHere(action));
      if (!reply.actions.length) delete reply.actions;
    }
    if (reply.card?.actions?.length) {
      reply.card.actions = reply.card.actions.filter(action => !this.actionHiddenHere(action));
      if (!reply.card.actions.length) delete reply.card.actions;
    }
    if (reply.kind === 'answer' && reply.card && !reply.examples?.length && !reply.actions?.length && !reply.card.actions?.length) {
      const inferred = this.inferredFollowUps(reply);
      if (inferred.length) reply.examples = inferred;
    }
    const knowledgeSource = /^(?:Wiki|.*Help)›|^(?:Wiki ›|.*Help ›)/.test(reply.source || '');
    if ((reply.kind === 'answer' || reply.kind === 'outcome') && reply.examples?.length && reply.examples.length < 4 && !knowledgeSource) {
      const contextText = [
        reply.text,
        reply.card?.title,
        ...(reply.card?.kind === 'record' ? reply.card.facts.map(fact => `${fact.label} ${fact.value}`) : []),
        ...(reply.details || []),
      ].filter(Boolean).join(' ');
      for (const prompt of definitionPromptsForText(contextText, 1)) {
        if (!reply.examples.includes(prompt)) reply.examples = [...reply.examples, prompt];
      }
    }
    if (reply.examples?.length) {
      const original = [...new Set(reply.examples)];
      const seen = this.seenPromptKeys();
      const unique: string[] = [];
      for (const example of original) {
        const key = this.promptKey(example);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        unique.push(example);
      }
      if (unique.length) reply.examples = unique;
      else reply.examples = original.slice(0, 2);
    }
    const id = this.nextId('msg');
    this.messages = [...this.messages.slice(-39), { id, role: 'violet', reply }];
    const card = reply.card;
    const table = card && 'table' in card ? card.table : undefined;
    const context = this.context ?? this.contextForScope();
    if (table && (table.previous || table.next)) context.lastPagerMessageId = id;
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

    const direct = interpretViolet(normalized, { allowEdits: true, project });

    // Informational/social turns never discard an armed preview, draft or
    // pending question; tell the user the pending state is still waiting.
    // A new Help/wiki question during a knowledge clarification is handled by
    // the pending-choice flow (it may rephrase the choice or start a new one).
    const knowledgeFollowUp = this.pending?.type === 'knowledge' && direct.intent === 'help.search';
    // Guided slot answers are consumed verbatim — a bare topic that looks like a
    // help query must not steal the answer; explicit social/control turns still do.
    const guidedPending = this.pending?.type === 'guided';
    const choicePending = !!this.pending?.choices?.length;
    const informational = !knowledgeFollowUp && (direct.intent === 'social.greeting' || direct.intent === 'social.thanks'
      || direct.intent === 'social.identity' || direct.intent === 'social.frustration'
      || direct.intent === 'capabilities' || (direct.intent === 'help.search' && !guidedPending && !choicePending)
      || direct.intent === 'paging.next' || direct.intent === 'paging.previous');
    if (informational && (this.draft || this.preview || this.pending)) {
      const reply = this.route(direct, normalized, scope, project, key);
      const waiting = this.preview
        ? ' Your preview is still waiting — reply “yes” to confirm, “no” to cancel.'
        : this.draft
          ? ' Your draft is still waiting — use Review when ready.'
          : ' Your pending question is still waiting.';
      reply.text = `${reply.text}${waiting}`;
      return reply;
    }

    // An active review draft still requires its own Review action. Typing
    // "yes" explains that; cancel discards it; a new complete request
    // supersedes the local draft without writing to the project.
    if (this.draft) {
      if (direct.intent === 'confirm') return this.unavailable(violetLabels.reviewing);
      if (direct.intent === 'hesitate') {
        this.draft = null;
        return this.reply({ kind: 'outcome', text: this.variant('dismissed') });
      }
      if (direct.intent === 'deny' || direct.intent === 'cancel') {
        this.draft = null;
        return this.reply({ kind: 'outcome', text: this.variant('cancelled') });
      }
      if (direct.intent === 'unsupported') return this.unavailable(violetLabels.reviewing);
      this.draft = null;
    }

    // Preview state: yes/no, cancel or a complete new request.
    if (this.preview) {
      if (direct.intent === 'confirm') return this.commitPreview();
      if (direct.intent === 'hesitate') {
        this.preview = null;
        this.draft = null;
        return this.reply({ kind: 'outcome', text: this.variant('dismissed') });
      }
      if (direct.intent === 'deny' || direct.intent === 'cancel') {
        this.preview = null;
        return this.reply({ kind: 'outcome', text: this.variant('cancelled') });
      }
      // Unrecognised or interrogative text never confirms or cancels a pending
      // edit. Only a complete new request discards the preview before routing.
      if (direct.intent === 'unsupported') {
        return this.clarify('I still have a preview waiting. Reply “yes” to confirm, “no” to cancel, or ask a new question.', undefined, this.preview ? { proposalId: this.preview.id } : {});
      }
      this.preview = null;
      this.draft = null;
    } else if (this.pending) {
      if (direct.intent === 'cancel' || direct.intent === 'deny') {
        this.pending = null;
        return this.reply({ kind: 'outcome', text: this.variant('cancelled') });
      }
      if (direct.intent === 'hesitate') {
        this.pending = null;
        return this.reply({ kind: 'outcome', text: this.variant('dismissed') });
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
    } else if (direct.intent === 'confirm' || direct.intent === 'deny' || direct.intent === 'cancel' || direct.intent === 'hesitate') {
      if (this.draft && direct.intent === 'confirm') return this.unavailable(violetLabels.reviewing);
      if (direct.intent === 'hesitate') return this.answer(this.variant('waitingHesitate'));
      return this.unavailable(direct.intent === 'confirm' ? this.variant('waitingConfirm') : this.variant('waitingCancel'));
    } else if (direct.intent === 'unsupported' && direct.reason === 'control_question') {
      return this.unavailable(this.variant('waitingConfirm'));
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
      case 'navigate': {
        const place = resolvePlace(target.target);
        if (!place) return this.unavailable(`I cannot open “${target.target}”. I only open known Lemon places.`);
        this.deps.navigate?.(place);
        return this.answer(`Opening ${placeLabel(place)}.`, { navigation: { kind: 'internal', place }, examples: this.followUpExamplesForPlace(place) });
      }
      case 'guided': {
        const { scope, project } = this.currentScope();
        return this.startGuided(target.flow, scope, project, key);
      }
      case 'openPlace': {
        this.deps.navigate?.(target.place);
        return this.answer(`Opening ${placeLabel(target.place)}.`, { navigation: { kind: 'internal', place: target.place }, examples: this.followUpExamplesForPlace(target.place) });
      }
      case 'readQuery': {
        if (!project) return this.unavailable('Open a project to answer that question.');
        return this.finishReadResult(target.query, this.runReadQuery(project, target.query), key);
      }
      case 'selectLastScenes':
        return this.selectLastScenes();
      case 'filterLastScenes':
        return this.filterLastScenes();
      case 'clearWorkspace':
        return this.clearWorkspace(target.target);
      case 'openDay': {
        if (!project) return this.unavailable('Open a project to view this day.');
        const day = findDay(snapshotSchedule(project), target.date);
        if (!day) return this.unavailable('That shoot day is no longer in the active schedule.');
        this.deps.navigate?.({ tab: 'production', sub: 'days', mode: 'manager', daySection: day.sectionIndex });
        return this.answer(`Opening ${dayHeading(day)}.`, {
          navigation: { kind: 'internal', place: { tab: 'production', sub: 'days', mode: 'manager', daySection: day.sectionIndex } },
          examples: this.dayFollowUpExamples(day.date),
        });
      }
      case 'openCallSheet': {
        if (!project) return this.unavailable('Open a project to view this call sheet.');
        const day = findDay(snapshotSchedule(project), target.date);
        if (!day) return this.unavailable('That shoot day is no longer in the active schedule.');
        const place: AppPlace = { tab: 'production', sub: 'days', mode: 'callsheet', daySection: day.sectionIndex };
        this.deps.navigate?.(place);
        return this.answer(`Opening the call sheet for ${dayHeading(day)}.`, {
          navigation: { kind: 'internal', place },
          examples: this.dayFollowUpExamples(day.date),
        });
      }
      case 'simulateReview':
        return this.proposeEditRequest(target.request);
      case 'openSceneSheet': {
        if (!project) return this.unavailable('Open a project to view this scene.');
        const scene = (project.scenes || []).find(item => item.id === target.sceneId);
        if (!scene) return this.unavailable('That scene is no longer in the project.');
        const place: AppPlace = { tab: 'breakdown', sub: 'sheet', sceneId: scene.id };
        this.deps.navigate?.(place);
        return this.answer(`Opening ${sceneLabel(scene)} in Scene Sheet.`, {
          navigation: { kind: 'internal', place },
          examples: [
            ...(scene.sceneNumber ? [`Who's in scene ${scene.sceneNumber}?`] : []),
            ...this.followUpExamplesForPlace({ tab: 'breakdown', sub: 'sheet' }).slice(0, 2),
          ],
        });
      }
      case 'apply':
        if (!this.preview || this.preview.id !== target.proposalId) {
          return this.unavailable(`${violetLabels.expired} Nothing was changed.`);
        }
        return this.commitPreview(target.proposalId);
      case 'cancel':
        if (!this.preview && !this.draft) return this.unavailable(this.variant('waitingConfirm'));
        this.preview = null;
        this.draft = null;
        return this.reply({ kind: 'outcome', text: this.variant('cancelled') });
      case 'reviewDraft':
        return this.reviewDraft();
    }
  }

  /**
   * Edit the active review draft locally (never a project write). Edited
   * values invalidate the proposal until Review rebuilds a fresh plan.
   */
  editDraft(messageId: string, edits: DraftEdit[]): boolean {
    const { key, project } = this.currentScope();
    this.syncScope(key);
    this.expireContext();
    if (!edits.length) return false;
    const latest = this.messages[this.messages.length - 1];
    const preview = this.preview;
    const activePreview = !!preview && latest?.id === messageId && latest.reply.proposalId === preview.id;
    const draft = this.draft;
    const activeDraft = !!draft && draft.messageId === messageId;
    if (!activePreview && !activeDraft) return false;
    if (activeDraft && draft!.type === 'form') {
      if (!project) return false;
      const allowed = editableFormKeys(draft!.form.kind);
      for (const edit of edits) {
        if (edit.rowId !== 'form' || !allowed.includes(edit.key)) return false;
      }
      const values = { ...draft!.form.values };
      for (const edit of edits) values[edit.key] = edit.value;
      const form: FormDraftState = { ...draft!.form, values };
      const inspected = inspectFormDraft(project, form, this.formDraftOptions());
      const next: StoredFormDraft = { ...draft!, form, errors: inspected.errors, createdAt: this.nowMs() };
      this.syncFormDraftHandoff(next, inspected.handoff);
      this.draft = next;
      this.updateFormDraftReply(next, inspected);
      return true;
    }
    const request = activePreview ? preview!.plan.request : (draft as StoredEditDraft).request;
    if (request.kind !== 'day.setCall') return false;
    // Only the call cell is writable; reject the whole operation if any cell
    // belongs to another row, a protected column or an unknown field.
    for (const edit of edits) {
      if (edit.rowId !== 'call' || edit.key !== 'call') return false;
    }
    const priorCell = activePreview ? displayTime(request.time) : (draft as StoredEditDraft).cell;
    const changed = edits.some(edit => edit.value !== priorCell);
    if (!changed) return false;

    const next: StoredEditDraft = activeDraft && draft && draft.type === 'edit'
      ? { ...draft }
      : {
          type: 'edit', scopeKey: key, createdAt: this.nowMs(), messageId, request,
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

  private formDraftOptions() {
    return {
      resolveDate: (raw: string) => {
        const res = this.resolveDateRef(raw);
        if (res.kind === 'resolved') return { date: res.date };
        if (res.kind === 'ambiguous') return { error: 'That date is ambiguous; use a full date such as 2026-12-21.' };
        return { error: res.kind === 'invalid' ? res.message : 'Which date?' };
      },
    };
  }

  private syncFormDraftHandoff(draft: StoredFormDraft, handoff?: FormDraftHandoff): void {
    if (!handoff) {
      draft.handoffActionId = undefined;
      draft.handoffKey = undefined;
      return;
    }
    const key = [handoff.label, handoff.target || '', handoff.sceneId || '', handoff.dayDate || ''].join('|');
    if (draft.handoffKey === key && draft.handoffActionId) return;
    const target: ActionTarget | null = handoff.dayDate
      ? { kind: 'openDay', date: handoff.dayDate }
      : handoff.sceneId
        ? { kind: 'openSceneSheet', sceneId: handoff.sceneId }
        : handoff.target
          ? { kind: 'navigate', target: handoff.target }
          : null;
    if (!target) {
      draft.handoffActionId = undefined;
      draft.handoffKey = undefined;
      return;
    }
    draft.handoffActionId = this.issueAction(handoff.label, target).id;
    draft.handoffKey = key;
  }

  private formDraftReply(draft: StoredFormDraft, inspected: FormDraftInspection): VioletReply {
    const { scope, project } = this.currentScope();
    const fieldErrors: Record<string, string> = {};
    const generalErrors: string[] = [];
    for (const [key, message] of Object.entries(inspected.errors)) {
      if (inspected.columns.some(column => column.key === key && column.editable)) fieldErrors[key] = message;
      else generalErrors.push(message);
    }
    const hasErrors = Object.keys(inspected.errors).length > 0;
    const gate = this.editGate(scope, project);
    const actions: CardAction[] = [];
    if (draft.form.kind !== 'sceneElements') {
      const disabledReason = hasErrors || !inspected.request
        ? 'Fix the highlighted fields before reviewing.'
        : (gate || undefined);
      actions.push(disabledReason
        ? { id: '', label: violetLabels.review, disabledReason }
        : { id: draft.reviewActionId || '', label: violetLabels.review });
    }
    if (inspected.handoff && draft.handoffActionId) {
      actions.push({ id: draft.handoffActionId, label: inspected.handoff.label });
    }
    if (draft.cancelActionId) actions.push({ id: draft.cancelActionId, label: violetLabels.cancel });
    const warnings = [
      ...generalErrors,
      ...inspected.warnings,
      ...(scope.shared && scope.canEdit ? ['Shared-project edits stay disabled (RM-490); Review stays off — use the owning editor.'] : []),
    ];
    const instruction = inspected.request
      ? 'Edit fields, then Review.'
      : `Edit fields, then use ${inspected.handoff?.label || 'the owning editor'}.`;
    const text = hasErrors ? 'Check the highlighted fields before reviewing.' : `${inspected.summary} ${instruction}`;
    return {
      kind: 'preview',
      text,
      source: `Draft › ${inspected.title}`,
      card: {
        kind: 'review',
        title: inspected.title,
        status: violetLabels.draft,
        changes: inspected.changes.length ? inspected.changes : [{ id: 'draft', label: 'Draft', before: '—', value: 'Edit the fields below' }],
        table: {
          columns: inspected.columns.map(column => ({
            key: column.key, label: column.label, width: column.width,
            ...(column.editable ? { editor: 'text' as const } : {}),
          })),
          rows: [{
            id: 'form',
            cells: Object.fromEntries(inspected.columns.map(column => [column.key, column.value])),
            ...(Object.keys(fieldErrors).length ? { errors: fieldErrors } : {}),
          }],
          total: 1, offset: 0, empty: '',
        },
        notes: [
          'In-memory draft only; nothing is created, saved or posted while editing.',
          ...inspected.notes,
        ],
        ...(warnings.length ? { warnings } : {}),
        actions,
      },
    };
  }

  private startFormDraft(state: FormDraftState): VioletReply {
    const { key, project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to prepare this draft.');
    const inspected = inspectFormDraft(project, state, this.formDraftOptions());
    const fieldErrors = Object.entries(inspected.errors).filter(([field]) => field !== '_form');
    if (fieldErrors.length) {
      return this.unavailable(`${fieldErrors[0][1]} Nothing was changed.`, { details: Object.values(inspected.errors) });
    }
    const reviewActionId = inspected.request ? this.issueAction(violetLabels.review, { kind: 'reviewDraft' }).id : undefined;
    const cancelActionId = this.issueAction(violetLabels.cancel, { kind: 'cancel' }).id;
    const draft: StoredFormDraft = {
      type: 'form', scopeKey: key, createdAt: this.nowMs(), messageId: '',
      form: state, errors: inspected.errors,
      ...(reviewActionId ? { reviewActionId } : {}),
      cancelActionId,
    };
    this.syncFormDraftHandoff(draft, inspected.handoff);
    const reply = this.reply(this.formDraftReply(draft, inspected));
    draft.messageId = this.messages[this.messages.length - 1]?.id || '';
    this.draft = draft;
    this.preview = null;
    this.pending = null;
    return reply;
  }

  private updateFormDraftReply(draft: StoredFormDraft, inspected: FormDraftInspection): void {
    const index = this.messages.findIndex(message => message.id === draft.messageId);
    const owner = index >= 0 ? this.messages[index] : undefined;
    if (!owner || owner.role !== 'violet') return;
    const next = this.formDraftReply(draft, inspected);
    const { proposalId: _old, ...withoutProposal } = owner.reply;
    this.messages = this.messages.map((message, i) => i === index ? {
      ...message,
      reply: { ...withoutProposal, ...next },
    } : message);
  }

  private updateDraftReply(draft: StoredEditDraft): void {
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
    if (draft.type === 'form') {
      if (!project) return this.unavailable('Open a project before asking Violet to change it. Nothing was changed.');
      const inspected = inspectFormDraft(project, draft.form, this.formDraftOptions());
      const errorMessages = Object.values(inspected.errors);
      if (errorMessages.length) {
        return this.unavailable(`${errorMessages[0]} Nothing was changed.`, { details: errorMessages });
      }
      if (!inspected.request) {
        return this.unavailable('This draft is a handoff — use its editor action. Nothing was changed.');
      }
      const gate = this.editGate(scope, project);
      if (gate) return this.unavailable(`${gate} Nothing was changed.`);
      const planned = buildPlan(inspected.request, project, this.deps.getHeldRowIds?.());
      if ('message' in planned) {
        return this.unavailable(`${planned.message} Nothing was changed.`, planned.details ? { details: planned.details } : {});
      }
      const preview: StoredPreview = {
      id: this.nextId('proposal'), scopeKey: key, createdAt: this.nowMs(),
      selectionRevision: this.currentSelectionRevision(), plan: planned.plan,
    };
      this.preview = preview;
      this.draft = null;
      this.pending = null;
      return this.reply(this.previewReply(preview));
    }
    if (draft.error) return this.unavailable(`${violetLabels.invalidTime} Nothing was changed.`);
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
      id: this.nextId('proposal'), scopeKey: key, createdAt: this.nowMs(),
      selectionRevision: this.currentSelectionRevision(), plan: planned.plan,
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
    if (pending.type === 'read' || pending.type === 'knowledge' || pending.type === 'guided' || pending.type === 'element') return false;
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
    const choice = this.pending.choices?.find(c =>
      c.id.toLowerCase() === input.toLowerCase()
      || c.label.toLowerCase() === input.toLowerCase()
      || c.value.toLowerCase() === input.toLowerCase());
    if (choice) return this.resolvePendingValue(choice.value);
    if (this.pending.type === 'knowledge') {
      const picked = pickKnowledgeCandidate(input, this.pending.candidateIds);
      if (picked) return this.resolvePendingValue(picked);
      return null;
    }
    // Loose choice matching: “OFFICER CRANE” or “15” still picks from a choice
    // list when it names one option; multiple matches keep the question open.
    if (this.pending.choices?.length) {
      const needle = input.trim().toLowerCase();
      const matches = this.pending.choices.filter(choice => {
        const label = choice.label.toLowerCase();
        return label.startsWith(needle) || label.replace(/^\d+\.\s*/, '') === needle;
      });
      if (matches.length === 1) return this.resolvePendingValue(matches[0].value);
      if (matches.length > 1) return this.clarify(this.pending.question, this.pending.choices);
    }
    if (this.pending.type === 'guided') return this.resolvePendingValue(input);
    const direct = interpretViolet(input, { allowEdits: true, project: this.currentScope().project });
    if (direct.intent === 'confirm' || direct.intent === 'deny' || direct.intent === 'cancel') return null;
    if (direct.intent !== 'unsupported') return null;
    return this.resolvePendingValue(input);
  }

  private resolvePendingValue(value: string): VioletReply {
    const pending = this.pending;
    if (!pending) return this.unavailable('That question expired. Please ask again.');
    if (pending.type === 'knowledge') {
      this.pending = null;
      if (value === '__rephrase__') {
        return this.answer(this.variant('rephrase'), {
          examples: this.fallbackExamples(4),
        });
      }
      const hit = knowledgeHitById(value);
      if (!hit) return this.unavailable('That answer is no longer available. Ask again.');
      return this.knowledgeAnswerReply(answerKnowledgeHit(hit));
    }
    if (pending.type === 'element') {
      const index = Number(value);
      const option = pending.options[index];
      if (!Number.isInteger(index) || !option) {
        this.pending = pending;
        return this.clarify(pending.question, pending.choices);
      }
      this.pending = null;
      if (!pending.input) return this.unavailable('That question expired. Please ask again.');
      const { scope, project, key } = this.currentScope();
      this.syncScope(key);
      this.elementOverride = { phrase: pending.phrase, ref: option };
      try {
        const direct = interpretViolet(pending.input, { allowEdits: true, project });
        return this.route(direct, pending.input, scope, project, key);
      } finally {
        this.elementOverride = null;
      }
    }
    if (pending.type === 'guided') {
      return this.resolveGuidedValue(pending, value);
    }
    if (pending.type === 'read') {
      const { project, key } = this.currentScope();
      if (!project) return this.unavailable('Open a project to answer that question.');
      const patched = VioletSession.patchReadQuery(pending.query, pending.field, value);
      this.pending = null;
      const result = this.runReadQuery(project, patched);
      return this.finishReadResult(patched, result, key);
    }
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
    this.routeInput = input;
    const guidedFlow = matchGuidedFlow(input);
    if (guidedFlow) return this.startGuided(guidedFlow, scope, project, scopeKey);
    const CLEAR_CONTEXT_INTENTS = new Set<Interpretation['intent']>([
      'calculate', 'convert', 'budget.percent', 'budget.total', 'budget.left', 'budget.draft',
      'day.setCall', 'scene.move', 'scene.moveSelected', 'day.addNote', 'day.addBreak', 'scene.setDuration',
      'handoff.editor', 'draft.crewRole', 'draft.booking', 'draft.linkReview', 'draft.link', 'draft.rule',
      'draft.dayLocation', 'draft.announcement', 'draft.cast', 'draft.crewAssignment', 'draft.sceneElements',
      'report.callSheetChecklist', 'report.departmentDraft', 'simulate.moveScene', 'simulate.moveSelected',
      'simulate.setCall', 'simulate.budgetGlobal', 'duplicate.schedule', 'navigate', 'help.search', 'capabilities',
      'workspace.clear', 'workspace.filterScenes', 'workspace.selectScenes',
    ]);
    if (CLEAR_CONTEXT_INTENTS.has(direct.intent)) this.clearReadContext();
    if (direct.intent !== 'paging.next' && direct.intent !== 'paging.previous' && this.context) {
      this.context.lastPagerMessageId = undefined;
    }
    const explain = this.explainHost();
    switch (direct.intent) {
      case 'capabilities': {
        if (/^(?:where\s+am\s+i|what\s+is\s+this|what\s+is\s+lemon(?:\s+schedule)?)\b/i.test(input.trim())) {
          const visibility = scope.shared ? 'shared project' : scope.readOnly || !scope.canEdit ? 'read-only project' : 'local project';
          return this.answer(`You’re in ${project?.title || 'Lemon Schedule'} on the ${scope.activeTab} tab (${visibility}).`, {
            details: [
              `Schedule version: ${scope.scheduleVersionName}`,
              `Calendar version: ${scope.calendarVersionName}`,
              'Ask about a day, scene, cast, crew, schedule or budget, or say “What can you do?” for capabilities.',
            ],
            examples: this.fallbackExamples(4),
          });
        }
        return this.answerCapabilities(scope);
      }
      case 'social.greeting':
        return this.answer(this.variant('greeting'), {
          examples: this.fallbackExamples(4),
        });
      case 'social.thanks':
        return this.answer(this.variant('thanks'));
      case 'social.identity':
        return this.answer(this.variant('identity'));
      case 'social.frustration':
        return this.clarify(this.variant('frustration'), undefined, {
          examples: this.fallbackExamples(4),
        });
      case 'unsupported': {
        if (direct.reason === 'too_long') return this.invalid('That request is too long. Keep Violet requests under 500 characters.');
        if (direct.reason === 'conditional_or_quoted') {
          return this.unavailable(this.variant('conditionalChange'));
        }
        if (direct.reason === 'out_of_scope') {
          return this.unavailable(this.variant('outOfScope'), {
            examples: this.fallbackExamples(4),
          });
        }
        return this.unavailable(this.variant('noMatch'), { examples: this.fallbackExamples(4) });
      }
      case 'help.search': {
        const rawQuery = direct.slots.query || input;
        const trimmedInput = input.trim();
        const definition = /^(?:what\s+(?:is|are|does)|what's|whats|define|explain|tell\s+me\s+about)\b/i.test(trimmedInput)
          || (trimmedInput.split(/\s+/).filter(Boolean).length <= 2 && !/^(?:how|where|why|can|could|would|should|do|does|is|are|i|please)\b/i.test(trimmedInput));
        const howTo = /^(?:how\b|where\s+(?:do|can)\b)/i.test(trimmedInput);
        const decision = resolveKnowledgeQuery(rawQuery, { definition, howTo });
        if (decision.kind === 'answer') return this.knowledgeAnswerReply(decision.answer);
        if (decision.kind === 'clarify') {
          const choices = [
            ...decision.candidates.map(hit => ({
              id: this.nextId('choice'),
              label: knowledgeChoiceLabel(hit),
              value: hit.id,
            })),
            { id: this.nextId('choice'), label: 'Not these — let me rephrase', value: '__rephrase__' },
          ];
          const question = 'I found a few possible answers — do you mean:';
          this.pending = {
            type: 'knowledge',
            scopeKey: scope.key,
            createdAt: this.nowMs(),
            question,
            candidateIds: decision.candidates.map(hit => hit.id),
            choices,
          };
          return this.clarify(question, choices);
        }
        return this.unavailable(this.variant('unknown').replace('{q}', rawQuery.trim()), {
          examples: this.fallbackExamples(4),
        });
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
        const localWords = new Set(['hour', 'hours', 'hr', 'hrs', 'h', 'minute', 'minutes', 'min', 'mins', 'm', 'plus', 'minus', 'with', 'contingency', 'of', 'times', 'divided', 'by', 'over']);
        const projectGlobalKeys = new Set([
          ...SYSTEM_GLOBAL_KEYS.map(key => key.toUpperCase()),
          LINK_QTY_SYMBOL.toUpperCase(),
          ...((project?.budget?.globals || []).filter(global => !global.system).map(global => String(global.symbol || '').toUpperCase())),
        ]);
        const isProjectFormula = !!lineContext
          || /@[A-Za-z0-9_-]+\./.test(expr)
          || /\b(?:HOURS|CONVERT)\s*\(/i.test(expr)
          || formulaSymbols(expr).some(symbol => projectGlobalKeys.has(symbol.toUpperCase()) || !localWords.has(symbol.toLowerCase()));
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
      case 'query.sceneTypes':
        return this.answerSceneTypes(project);
      case 'day.call':
      case 'day.crew':
      case 'brief.day':
      case 'brief.conflicts':
        return this.handleDateQuery(direct, scope, project, scopeKey);
      case 'query.scenes': {
        const element = direct.slots.element || direct.slots.elementOnly;
        const missing = [
          direct.slots.missing, direct.slots.missing2, direct.slots.missingAnd, direct.slots.missingOnly,
        ].filter((value): value is string => !!value).map(value => value.toLowerCase());
        const uniqueMissing = [...new Set(missing)];
        let dayDate: string | undefined;
        if (direct.slots.dayRef) {
          const resolved = this.resolveDateRef(direct.slots.dayRef);
          if (resolved.kind !== 'resolved') {
            return this.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day do you mean?');
          }
          dayDate = resolved.date;
        }
        return this.runQuery({
          kind: 'scenesFilter',
          ...(direct.slots.intExt ? { intExt: direct.slots.intExt } : {}),
          ...(direct.slots.dayNight ? { dayNight: direct.slots.dayNight } : {}),
          ...(dayDate ? { dayDate } : {}),
          ...(direct.slots.scheduled ? { scheduled: true } : {}),
          ...(direct.slots.unplaced ? { unplaced: true } : {}),
          ...(element ? { element } : {}),
          ...(direct.slots.exclude ? { exclude: direct.slots.exclude } : {}),
          ...(uniqueMissing.length ? { missing: uniqueMissing } : {}),
          ...(direct.slots.location ? { location: direct.slots.location } : {}),
        });
      }
      case 'query.entityScenes':
        return this.runQuery({ kind: 'entityScenes', element: direct.slots.element || '' });
      case 'query.entityDays':
        if (direct.slots.location) return this.runQuery({ kind: 'entityDays', location: direct.slots.location });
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
      case 'query.departmentCrew': {
        let date: string | undefined;
        const rawDate = direct.slots.date || direct.slots.date2;
        if (rawDate) {
          const resolved = this.resolveDateRef(rawDate);
          if (resolved.kind !== 'resolved') return this.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day do you mean?');
          date = resolved.date;
        }
        return this.runQuery({ kind: 'departmentCrew', department: direct.slots.department || '', ...(date ? { date } : {}) });
      }
      case 'query.crewRole': {
        let date: string | undefined;
        const rawDate = direct.slots.date || direct.slots.date2;
        if (rawDate) {
          const resolved = this.resolveDateRef(rawDate);
          if (resolved.kind !== 'resolved') return this.invalid(resolved.kind === 'invalid' ? resolved.message : 'Which day do you mean?');
          date = resolved.date;
        }
        return this.runQuery({ kind: 'crewRole', role: direct.slots.role || '', ...(date ? { date } : {}) });
      }
      case 'query.castPerformer':
        return this.runQuery({ kind: 'castPerformer', element: direct.slots.element || '' });
      case 'query.read': {
        if (!direct.readQuery) return this.unavailable('I could not understand that read request. Try a day, scene, cast or crew question.');
        if (!project) return this.unavailable('Open a project to answer that question.');
        return this.finishReadResult(direct.readQuery, this.runReadQuery(project, direct.readQuery), scopeKey);
      }
      case 'query.brokenLinks':
        return answerBrokenLinks(explain);
      case 'explain.elementCall':
        return answerElementCall(explain, direct);
      case 'explain.dayTiming':
        return answerDayTiming(explain, direct.slots.date);
      case 'explain.longestDays':
        return answerLongestDays(explain);
      case 'explain.earliestCall':
        return answerEarliestCall(explain, direct.slots.date);
      case 'explain.precalls':
        return answerPrecalls(explain, direct.slots.date);
      case 'explain.overrides':
        return answerOverrides(explain, direct.slots.date);
      case 'explain.turnaround':
        return answerTurnaround(explain, direct.slots);
      case 'explain.companyMove':
        return answerCompanyMove(explain, direct.slots.a, direct.slots.b);
      case 'explain.crewCalls':
        return answerCrewCalls(explain, direct.slots.date || direct.slots.date2);
      case 'explain.crewWorkload':
        return answerCrewWorkload(explain);
      case 'explain.emptyDays':
        return answerEmptyDays(explain);
      case 'rates.above':
        return answerRatesAbove(explain, direct.slots);
      case 'rates.rank':
        return answerRatesRank(explain, direct.slots);
      case 'rates.missing':
        return answerMissingRates(explain);
      case 'budget.dependencies': {
        const line = direct.slots.line || direct.slots.line2 || direct.slots.line3 || direct.slots.line4 || direct.slots.line5 || '';
        return answerBudgetDependencies(explain, line);
      }
      case 'budget.formulaIssues':
        return answerBudgetFormulaIssues(explain, direct.slots.scope);
      case 'budget.staleQuantities':
        return answerStaleQuantities(explain);
      case 'compare.days':
        return answerCompareDays(explain, direct.slots.a || direct.slots.c || '', direct.slots.b || direct.slots.d || '');
      case 'compare.scheduleVersions':
        return answerCompareScheduleVersions(
          explain,
          direct.slots.a || direct.slots.c || direct.slots.e || '',
          direct.slots.b || direct.slots.d || direct.slots.f || '',
        );
      case 'compare.budgetVersions':
        return answerCompareBudgetVersions(
          explain,
          direct.slots.a || direct.slots.c || direct.slots.e || '',
          direct.slots.b || direct.slots.d || direct.slots.f || '',
        );
      case 'health.check':
        return answerHealthCheck(explain, direct.slots.date);
      case 'workspace.selectScenes':
        return this.selectLastScenes();
      case 'workspace.filterScenes': {
        const ref = (direct.slots.ref || '').toLowerCase();
        return this.filterLastScenes(/\bselected\b/.test(ref));
      }
      case 'workspace.clear': {
        const raw = (direct.slots.target || 'all').toLowerCase();
        const target = raw === 'selection' ? 'selection' : raw === 'filter' || raw === 'schedule filter' ? 'filter' : 'all';
        return this.clearWorkspace(target);
      }
      case 'workspace.openDay':
        return this.openDayByDate(direct.slots.date);
      case 'draft.crewRole': {
        if (!project) return this.unavailable('Open a project to prepare a crew role draft.');
        const checked = validateCrewRoleDraft(project, direct.slots.name || '', direct.slots.department);
        if ('message' in checked) return this.unavailable(`${checked.message} Nothing was changed.`, checked.details ? { details: checked.details } : {});
        const draft = draftCrewRole(project, direct.slots.name || '', direct.slots.department);
        if ('message' in draft) return this.unavailable(`${draft.message} Nothing was changed.`, draft.details ? { details: draft.details } : {});
        const gate = this.editGate(scope, project);
        if (gate) {
          if (scope.shared || scope.readOnly || !scope.canEdit) {
            return this.answerDraftHandoff(draft.draft, [`${gate} Nothing was created.`]);
          }
          return this.unavailable(`${gate} Nothing was changed.`);
        }
        return this.proposeEditRequest({
          kind: 'crewRole.create',
          label: checked.label,
          ...(checked.department ? { department: checked.department } : {}),
        });
      }
      case 'draft.linkReview': {
        if (!project) return this.unavailable('Open a project to review links.');
        const resolved = this.resolveQueryElement(direct.slots.element || '');
        if (this.isVioletReply(resolved)) return resolved;
        const draft = draftLinkedReview(project, resolved);
        if ('message' in draft) return this.unavailable(draft.message, draft.details ? { details: draft.details } : {});
        return this.answerDraftHandoff(draft.draft);
      }
      case 'draft.link': {
        if (!project) return this.unavailable('Open a project to prepare a link draft.');
        const anchorRaw = this.resolveLinkEndpointInput(direct.slots.a || '');
        if (this.isVioletReply(anchorRaw)) return anchorRaw;
        const linkedRaw = this.resolveLinkEndpointInput(direct.slots.b || '');
        if (this.isVioletReply(linkedRaw)) return linkedRaw;
        const canonical = canonicalLinkEndpoints(project, anchorRaw, linkedRaw);
        if ('message' in canonical) {
          return this.unavailable(`${canonical.message} Nothing was changed.`, canonical.details ? { details: canonical.details } : {});
        }
        const state = startLinkDraft(canonical.anchor, canonical.linked);
        const inspected = inspectFormDraft(project, state, this.formDraftOptions());
        if (Object.keys(inspected.errors).length) {
          return this.unavailable(`${Object.values(inspected.errors)[0]} Nothing was changed.`, { details: Object.values(inspected.errors) });
        }
        return this.startFormDraft(state);
      }
      case 'draft.booking': {
        if (!project) return this.unavailable('Open a project to prepare booking terms.');
        const resolved = this.resolveQueryElement(direct.slots.element || '');
        if (this.isVioletReply(resolved)) return resolved;
        if (resolved.category !== 'cast') {
          return this.unavailable(`Booking terms apply to cast members; ${resolved.label} is a ${resolved.categoryLabel}.`);
        }
        const state = startBookingDraft(project, resolved.key, direct.slots.terms);
        if (!state) return this.unavailable(`${resolved.label} is no longer in the cast roster.`);
        return this.startFormDraft(state);
      }
      case 'draft.rule': {
        if (!project) return this.unavailable('Open a project to prepare an availability rule.');
        const resolved = this.resolveQueryElement(direct.slots.element || '');
        if (this.isVioletReply(resolved)) return resolved;
        if (resolved.category !== 'cast') {
          return this.unavailable(`Availability rules target cast members; ${resolved.label} is a ${resolved.categoryLabel}.`);
        }
        let date: string | undefined;
        if (direct.slots.date) {
          const res = this.resolveDateRef(direct.slots.date);
          if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which date should the availability rule use?');
          date = res.date;
        }
        const state = startRuleDraft(project, resolved.key, date);
        if (!state) return this.unavailable(`${resolved.label} is no longer in the cast roster.`);
        return this.startFormDraft(state);
      }
      case 'draft.dayLocation':
        return this.startDayFormDraft('location', direct.slots.date || '', direct.slots.text || '');
      case 'draft.announcement':
        return this.startDayFormDraft('announcement', direct.slots.date || '', direct.slots.text || '');
      case 'draft.cast':
        if (!project) return this.unavailable('Open a project to prepare a cast draft.');
        return this.startFormDraft(startCastDraft(direct.slots.name || '', direct.slots.terms));
      case 'draft.crewAssignment':
        if (!project) return this.unavailable('Open a project to prepare a role assignment draft.');
        return this.startFormDraft(startCrewAssignmentDraft(project, direct.slots.person || '', direct.slots.role || ''));
      case 'draft.sceneElements': {
        if (!project) return this.unavailable('Open a project to prepare a scene elements draft.');
        if (direct.slots.kind === 'day') {
          return this.unavailable('Violet cannot assign elements to a day here; use Day Manager or Scene Sheet. Nothing was changed.');
        }
        const category = resolveCategoryWord(project, direct.slots.category || '') || (direct.slots.category || '').trim();
        const state: FormDraftState = {
          kind: 'sceneElements', context: {},
          values: { scene: direct.slots.number || '', category, value: direct.slots.value || '' },
        };
        return this.startFormDraft(state);
      }
      case 'budget.draft':
        return handleBudgetDraft(this.advancedHost(), direct.slots);
      case 'report.callSheetChecklist':
        return handleCallSheetChecklist(this.advancedHost(), direct.slots.date);
      case 'report.departmentDraft':
        return handleDepartmentReportDraft(this.advancedHost(), direct.slots.department || '');
      case 'simulate.moveScene':
      case 'simulate.moveSelected':
      case 'simulate.setCall':
      case 'simulate.budgetGlobal':
        return handleSimulation(this.advancedHost(), direct.intent, direct.slots);
      case 'duplicate.schedule':
        return handleDuplicateSchedule(this.advancedHost(), direct.slots);
      case 'query.cleanup':
        return this.answerCleanup();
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
      case 'paging.next':
      case 'paging.previous':
        return this.answerPaging(direct.intent === 'paging.next' ? 'next' : 'previous', direct.slots.target, project, scope);
      case 'workflow.recovery':
        return this.answerWorkflowRecovery(direct, project, scope);
      case 'navigate': {
        const place = resolvePlace(direct.slots.target || '');
        if (!place) {
          return this.unavailable(`I cannot open “${direct.slots.target || ''}”. I only open known Lemon places.`, {
            examples: ['Open Day Manager', 'Open Budget', 'Open Calendar'],
          });
        }
        this.deps.navigate?.(place);
        return this.answer(`Opening ${placeLabel(place)}.`, { navigation: { kind: 'internal', place }, examples: this.followUpExamplesForPlace(place) });
      }
      case 'day.setCall': {
        const gate = this.editGate(scope, project);
        if (gate) return this.unavailable(gate);
        const base: Pending = {
          type: 'edit', kind: 'day.setCall', scopeKey, createdAt: this.nowMs(), missing: 'date',
          ...(direct.slots.time ? { rawTime: direct.slots.time } : {}),
          question: 'Which day should I change the call for?',
        };
        if (!direct.slots.date) {
          this.pending = base;
          return this.clarify(base.question, undefined, { examples: ['Day 2', 'tomorrow', '2026-12-21'] });
        }
        return this.handleEditDate(base, direct.slots.date, false);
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
      case 'scene.moveSelected': {
        const gate = this.editGate(scope, project);
        if (gate) return this.unavailable(`${gate} Nothing was changed.`);
        const sceneIds = this.resolveReferencedSceneIds(direct.slots.ref || 'selected');
        if (!sceneIds.length) return this.unavailable('No scenes are selected or listed yet. Select scene strips or ask for scenes first, then ask to move them.');
        const res = this.resolveDateRef(direct.slots.date || '');
        if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which day should those scenes move to?');
        return this.proposeEditRequest({ kind: 'scene.moveSelected', sceneIds, date: res.date });
      }
      case 'day.addNote': {
        const gate = this.editGate(scope, project);
        if (gate) return this.unavailable(`${gate} Nothing was changed.`);
        const res = this.resolveDateRef(direct.slots.date || '');
        if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which day should get the note?');
        const text = (direct.slots.text || '').trim();
        if (!text) return this.invalid('Say what the note should say.');
        return this.proposeEditRequest({ kind: 'day.addNote', date: res.date, text });
      }
      case 'day.addBreak': {
        const gate = this.editGate(scope, project);
        if (gate) return this.unavailable(`${gate} Nothing was changed.`);
        const res = this.resolveDateRef(direct.slots.date || '');
        if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which day should get the break?');
        const firstMinutes = direct.slots.minutes;
        const secondMinutes = direct.slots.minutes2;
        if (firstMinutes && secondMinutes && Number(firstMinutes) !== Number(secondMinutes)) {
          return this.invalid('Give one break duration, not two different durations. Nothing was changed.');
        }
        const rawMinutes = firstMinutes || secondMinutes || '';
        const minutes = Number(rawMinutes);
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 480) {
          return this.invalid('Which break duration? Give a break duration between 1 and 480 minutes — for example “Add a 30 minute break to Day 2”. Nothing was changed.');
        }
        const label = (direct.slots.label || 'BREAK').trim();
        return this.proposeEditRequest({ kind: 'day.addBreak', date: res.date, minutes, label });
      }
      case 'scene.setDuration': {
        const gate = this.editGate(scope, project);
        if (gate) return this.unavailable(`${gate} Nothing was changed.`);
        const minutes = Number(direct.slots.minutes || '');
        if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) {
          return this.invalid('Give a scene duration between 1 and 1440 minutes.');
        }
        return this.proposeEditRequest({ kind: 'scene.setDuration', sceneNumber: direct.slots.number || '', minutes });
      }
      case 'handoff.editor': {
        const isCopy = /^copy\b/i.test(input);
        const isSwap = /^swap\b/i.test(input);
        const isShift = /^shift\b/i.test(input);
        const isType = !!direct.slots.type;
        const what = isType
          ? `day type “${direct.slots.type}”`
          : isSwap ? 'day swap' : isCopy ? 'crew copy' : isShift ? 'schedule shift' : 'day change';
        const owner = isCopy ? 'day manager' : 'calendar';
        const ownerLabel = isCopy ? 'Day Manager' : 'Calendar';
        return this.unavailable(`I cannot apply a ${what} directly. Nothing was changed; use ${ownerLabel}.`, {
          details: [
            'Day swaps, shifts and day types stay in Calendar; crew copying and day details stay in Day Manager.',
            'Violet only routes this request to its owning editor workflow.',
          ],
          card: {
            kind: 'record',
            title: 'Not changed · open owning editor',
            facts: [
              { id: 'requested', label: 'Requested', value: what },
              { id: 'editor', label: 'Owning editor', value: ownerLabel },
            ],
            actions: [this.issueAction(`Open ${ownerLabel}`, { kind: 'navigate', target: owner })],
          },
        });
      }
      default:
        return this.unavailable('I cannot help with that yet.', { examples: this.fallbackExamples(3) });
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

  private runReadQuery(project: Project, query: VioletReadQuery): ReadExecutionResult {
    const queryCtx = buildVioletQueryContext(project);
    if (query.kind === 'crewRecord') {
      const role = findCrewRole(project, query.token);
      if (role) {
        return roleResult(queryCtx, role.label, undefined, {
          now: this.deps.now(),
          resolveDate: raw => this.resolveDateRef(raw, { remember: false }),
        });
      }
    }
    return executeReadQuery(queryCtx, query, {
      now: this.deps.now(),
      resolveDate: raw => this.resolveDateRef(raw, { remember: false }),
    });
  }

  private static patchReadQuery(query: VioletReadQuery, field: ReadClarificationField, value: string): VioletReadQuery {
    if (field === 'castCallDate' && query.kind === 'castRecord') return { ...query, dateRef: value };
    if (field === 'castRecordId' && query.kind === 'castRecord') return { ...query, id: value };
    if (field === 'elementRecordToken' && query.kind === 'elementRecord') return { ...query, token: value };
    if (field === 'filter.dayRef' && 'filter' in query) {
      return { ...query, filter: { ...(query.filter || {}), dayRef: value } } as VioletReadQuery;
    }
    if (field === 'dateRef' && 'dateRef' in query) return { ...query, dateRef: value } as VioletReadQuery;
    if (field === 'fromRef' && query.kind === 'turnaround') return { ...query, fromRef: value };
    if (field === 'toRef' && query.kind === 'turnaround') return { ...query, toRef: value };
    if (field === 'aRef' && query.kind === 'compareDays') return { ...query, aRef: value };
    if (field === 'bRef' && query.kind === 'compareDays') return { ...query, bRef: value };
    return query;
  }

  private finishReadResult(query: VioletReadQuery, result: ReadExecutionResult, scopeKey: string): VioletReply {
    if (result.dayDate) this.rememberDay(result.dayDate);
    if (result.reply.kind === 'answer' && !result.clarification) {
      const context = this.contextForScope();
      context.lastReadQuery = query;
      // One coherent continuation context: structured reads replace legacy.
      context.lastQuery = undefined;
    }
    if (result.sceneResult) this.rememberSceneResult(result.sceneResult.ids, result.sceneResult.label);
    else if (this.context) this.context.lastSceneResult = { ids: [], label: '' };
    if (result.castIds) this.rememberCastResult(result.castIds);
    else this.clearCastResult();
    if (result.elementRef) this.rememberElement(result.elementRef);
    const reply = result.reply;
    if (result.clarification && result.clarification.options.length && reply.kind === 'clarify') {
      const choices = result.clarification.options.map(option => ({
        id: this.nextId('choice'), label: option.label, value: option.value,
      }));
      this.pending = {
        type: 'read', scopeKey, createdAt: this.nowMs(), query,
        field: result.clarification.field, question: reply.text, choices,
      };
      return this.reply({ ...reply, choices });
    }
    const dayScoped = query.kind === 'daySummary' || query.kind === 'dayAttr' || query.kind === 'dayElements';
    if (dayScoped && result.dayDate && reply.card && reply.card.kind !== 'review' && reply.card.kind !== 'value' && reply.card.kind !== 'checklist') {
      const existing = reply.card.actions || [];
      const dayActions = this.dayActions(result.dayDate).filter(action => !existing.some(item => item.label === action.label));
      if (dayActions.length) reply.card.actions = [...existing, ...dayActions];
    }
    if (result.followUps?.length && reply.kind === 'answer' && !result.clarification) {
      const actions = result.followUps.map(item => ({
        ...this.issueAction(item.label, { kind: 'readQuery', query: item.query }),
        prompt: item.prompt,
      }));
      reply.actions = [...(reply.actions || []), ...actions];
    }
    return this.reply(reply);
  }

  private nextShootDayDate(): string | undefined {
    const { project } = this.currentScope();
    if (!project) return undefined;
    const days = snapshotSchedule(project).days
      .filter(day => day.date && day.chronoDay > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    const today = localDateKey(this.deps.now());
    return (days.find(day => day.date >= today) ?? days.at(-1))?.date;
  }

  private dayFollowUpExamples(date?: string): string[] {
    const { project } = this.currentScope();
    if (!project || !date) return [];
    const day = findDay(snapshotSchedule(project), date);
    return [
      `Brief me on ${date}`,
      `Who’s working ${date}?`,
      day ? `What’s Day ${day.chronoDay}’s call?` : `Prepare a call sheet checklist for ${date}`,
    ];
  }

  /** Related follow-up chips after opening a place or day. */
  private followUpExamplesForPlace(place: AppPlace, date?: string): string[] {
    const { project } = this.currentScope();
    if (!project) return [];
    const snap = snapshotSchedule(project);
    const dayForPlace = date
      ?? (place.daySection != null ? snap.days.find(day => day.sectionIndex === place.daySection)?.date : undefined)
      ?? this.syncSelection().dayDate
      ?? this.nextShootDayDate();
    const dedupe = (list: string[]) => [...new Set(list.filter(Boolean))];
    if (place.tab === 'production') {
      if (place.sub === 'days') return dedupe(this.dayFollowUpExamples(dayForPlace));
      if (place.sub === 'crew') {
        return dedupe([
          'How do I assign day crew and set a crew template?',
          'Who is the director?',
          ...(dayForPlace ? [`Who’s working ${dayForPlace}?`] : []),
        ]).slice(0, 3);
      }
      if (place.sub === 'locations') {
        return dedupe([
          'How do I add locations and map pins?',
          'Which locations are used on more than one day?',
          ...(dayForPlace ? [`Brief me on ${dayForPlace}`] : []),
        ]).slice(0, 3);
      }
    }
    switch (place.tab) {
      case 'schedule':
        return dedupe([...this.dayFollowUpExamples(dayForPlace).slice(0, 2), 'How many shoot days do we have?']);
      case 'calendar':
        return dedupe(['Any conflicts this week?', ...this.dayFollowUpExamples(dayForPlace).slice(0, 2)]);
      case 'rules':
        return ['Any conflicts this week?', 'How do I fix a rule violation?', 'How do I mark a day off, hold or travel?'];
      case 'budget':
        return ["What’s our budget?", 'Show budget formula errors', 'Who is missing a rate?'];
      case 'breakdown':
        return ['Find unused elements', 'Find duplicate elements', 'How to add a prop'];
      case 'design':
        return ['How do I build a custom report?', 'How do I build and edit a call sheet?', 'How do I print or save a PDF?'];
      case 'reports':
        return ['How do I read DOODs and Element Breakdown?', 'How do I build a custom report?', 'How do I print or save a PDF?'];
      default:
        return dedupe(this.dayFollowUpExamples(dayForPlace));
    }
  }

  /** Related follow-up chips after a guarded edit or draft is applied. */
  private actionExamplesForRequest(request: VioletEditRequest): string[] {
    const day = (date?: string) => this.dayFollowUpExamples(date);
    switch (request.kind) {
      case 'day.setCall':
      case 'scene.move':
      case 'day.addNote':
      case 'day.addBreak':
      case 'scene.moveSelected':
      case 'day.setLocation':
      case 'day.setAnnouncement':
        return day(request.date);
      case 'rule.add':
        return [...day(request.date).slice(0, 2), 'Any conflicts this week?'];
      case 'scene.setDuration':
        return day(this.nextShootDayDate());
      case 'cast.bookingTerms':
        return [`Who is cast ${request.castId}?`, 'Who is missing a rate?', "What’s our budget?"];
      case 'link.add': {
        if (request.anchorKind === 'element' && request.anchorCategory) {
          const anchor = request.anchorCategory === 'cast'
            ? `cast ${request.anchorKey}`
            : `${request.anchorCategory} ${request.anchorKey}`;
          return [`What is linked to ${anchor}?`, 'Find unused elements'];
        }
        return ['Find unused elements', 'Find duplicate elements'];
      }
      case 'crewRole.create':
        return [`Who is the ${request.label}?`, 'How do I assign day crew and set a crew template?'];
      case 'cast.create':
        return [`Who is cast ${request.name}?`, 'Who is missing a rate?'];
      case 'budget.setGlobal':
        return ["What’s our budget?", 'Show budget formula errors'];
      case 'duplicateSchedule':
        return ['How many shoot days do we have?', 'How do I use schedule versions?'];
      default:
        return day(this.nextShootDayDate());
    }
  }

  private dayActions(date: string): CardAction[] {
    return [
      { ...this.issueAction(violetLabels.brief, { kind: 'query', intent: 'brief.day', date }), prompt: `Brief me on ${date}` },
      { ...this.issueAction(violetLabels.people, { kind: 'query', intent: 'day.crew', date }), prompt: `Who’s working ${date}?` },
      this.issueAction(violetLabels.day, { kind: 'openDay', date }),
    ];
  }

  private isVioletReply(value: ElementReference | LinkEndpoint | VioletReply): value is VioletReply {
    return typeof value === 'object' && value !== null && 'kind' in value && 'text' in value;
  }

  private resolveLocationQueryName(project: Project, raw: string): string | null {
    const wanted = raw.trim().replace(/^the\s+/i, '').toLowerCase();
    if (!wanted) return null;
    const locations = project.locations || [];
    const nameOf = (loc: { id?: string; name?: string }) => String(loc.name || loc.id || '');
    const exact = locations.find(loc => String(loc.id || '').toLowerCase() === wanted || nameOf(loc).toLowerCase() === wanted);
    if (exact) return nameOf(exact);
    const partial = locations.filter(loc => {
      const name = nameOf(loc).toLowerCase();
      return name.startsWith(wanted) || name.split(/\s+/).some(word => word.startsWith(wanted));
    });
    return partial.length === 1 ? nameOf(partial[0]) : null;
  }

  private resolveLinkEndpointInput(raw: string): LinkEndpoint | VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to prepare a link draft.');
    const res = resolveLinkEndpoint(project, raw);
    if (res.kind === 'resolved') return res.endpoint;
    if (res.kind === 'ambiguous') {
      return this.unavailable(`“${raw}” matches more than one record. Be more specific.`, {
        details: res.options.map(option => option.label),
      });
    }
    if (res.kind === 'category') {
      return this.unavailable(`Which ${res.label} element? Name one specifically.`, {
        details: res.elements.slice(0, 8).map(option => option.label),
      });
    }
    return this.unavailable(res.message);
  }

  private resolveQueryElement(phrase: string): ElementReference | VioletReply {
    const project = this.deps.getProject();
    if (!project) return this.unavailable('Open a project to answer that question.');
    const raw = phrase.trim();
    if (this.elementOverride && raw.toLowerCase() === this.elementOverride.phrase.trim().toLowerCase()) {
      const chosen = this.elementOverride.ref;
      this.elementOverride = null;
      this.rememberElement(chosen);
      return chosen;
    }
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
    if (resolved.kind === 'resolved') {
      this.rememberElement(resolved.ref);
      return resolved.ref;
    }
    if (resolved.kind === 'ambiguous') {
      const seen = new Set<string>();
      const options = resolved.options.filter(option => {
        const sig = `${option.category}:${option.key}`;
        if (seen.has(sig)) return false;
        seen.add(sig);
        return true;
      });
      // If the user just picked one of these records (e.g. “15. OFFICER CRANE”),
      // reuse that choice instead of asking the same duplicate question again.
      const context = this.context ?? this.contextForScope();
      const remembered = context.lastElement;
      const recentKeys = remembered && { category: remembered.category, key: remembered.key.toLowerCase() };
      const recentCastIds = new Set((context.lastResult?.kind === 'cast' ? context.lastResult.ids : []).map(id => String(id).toLowerCase()));
      const chosenMatches = options.filter(option => {
        const key = String(option.key).toLowerCase();
        return (recentKeys && option.category === recentKeys.category && key === recentKeys.key)
          || (option.category === 'cast' && recentCastIds.has(key));
      });
      if (chosenMatches.length === 1) {
        this.rememberElement(chosenMatches[0]);
        return chosenMatches[0];
      }
      const choices = options.map((option, index) => ({
        id: this.nextId('choice'),
        label: option.label,
        value: String(index),
      }));
      const question = `“${phrase}” matches ${options.length} elements. Which one did you mean?`;
      this.pending = {
        type: 'element',
        scopeKey: this.currentScope().key,
        createdAt: this.nowMs(),
        input: this.routeInput || '',
        phrase,
        options,
        question,
        choices,
      };
      return this.clarify(question, choices);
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
    this.rememberSceneResult(input.infos.map(info => info.scene.id), input.title);
    const actions: CardAction[] = [...(input.actions || [])];
    if (total > 0) {
      actions.push(
        this.issueAction(violetLabels.selectScenes, { kind: 'selectLastScenes' }),
        this.issueAction(violetLabels.filterSchedule, { kind: 'filterLastScenes' }),
      );
    }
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
        ...(actions.length ? { actions } : {}),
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
    // Starting a query invalidates a prior scene list so a failed or empty
    // query can never fall back to stale “those scenes”. The prior query
    // stays available while resolving deictic subjects (“this cast member”).
    this.contextForScope().lastSceneResult = { ids: [], label: '' };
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
      const missingList = new Set<string>([
        ...(query.missing || []).map(value => value.toLowerCase()),
        ...(excludeMissing ? [excludeMissing] : []),
      ]);
      const intExtValue = query.intExt ? (resolveSceneTypeOption(project, query.intExt, 'intExt') ?? query.intExt) : undefined;
      const dayNightValue = query.dayNight ? (resolveSceneTypeOption(project, query.dayNight, 'dayNight') ?? query.dayNight) : undefined;
      const infos = filterScenes(project, snap, {
        ...(intExtValue ? { intExt: intExtValue } : {}),
        ...(dayNightValue ? { dayNight: dayNightValue } : {}),
        ...(query.dayDate ? { dayDate: query.dayDate } : {}),
        ...(query.scheduled ? { scheduled: true } : {}),
        ...(query.unplaced ? { unplaced: true } : {}),
        ...(element ? { withElement: element } : {}),
        ...(exclude ? { excludeElement: exclude } : {}),
        ...(missingList.has('location') ? { withoutLocation: true } : {}),
        ...(missingList.has('set') ? { withoutSet: true } : {}),
      });
      const locationName = query.location ? this.resolveLocationQueryName(project, query.location) : null;
      if (query.location && !locationName) {
        return this.unavailable(`No location matches “${query.location}”.`, {
          details: (project.locations || []).length
            ? [`Known locations: ${(project.locations || []).slice(0, 8).map(loc => loc.name || loc.id).join(', ')}.`]
            : ['No locations are set up in this project yet.'],
        });
      }
      const locationInfos = locationName
        ? infos.filter(info => String(info.scene.location || '').trim().toLowerCase() === locationName.toLowerCase())
        : infos;
      const intWord = intExtValue ? sceneTypeDisplay(intExtValue, 'intExt') : '';
      const adj = [intWord, dayNightValue ? sceneTypeDisplay(dayNightValue, 'dayNight') : ''].filter(Boolean).join(' ');
      const withPart = element ? ` with ${element.label}` : '';
      const locationPart = locationName ? ` at ${locationName}` : '';
      const excludePart = exclude ? ` without ${exclude.label}` : '';
      const missingWords = [...missingList].filter(word => word === 'location' || word === 'set');
      const missingPart = missingWords.length ? ` with no ${missingWords.join(' or ')}` : '';
      const text = locationInfos.length
        ? `${locationInfos.length} ${adj ? `${adj} ` : ''}scene${locationInfos.length === 1 ? '' : 's'}${withPart}${locationPart}${excludePart}${missingPart}.`
        : `No ${adj ? `${adj} ` : ''}scenes${withPart}${locationPart}${excludePart}${missingPart} found.`;
      reply = this.sceneQueryReply({
        spec: query, offset,
        title: locationName ? `Scenes at ${locationName}` : [adj ? adj[0].toUpperCase() + adj.slice(1) : '', 'scenes'].join(' ').trim(),
        text, infos: locationInfos, empty: 'No scenes match those filters.',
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
      let targetLabel: string;
      let days: ReturnType<typeof daysForElement>;
      if (query.location) {
        const locationName = this.resolveLocationQueryName(project, query.location);
        if (!locationName) {
          return this.unavailable(`No location matches “${query.location}”.`, {
            details: (project.locations || []).length
              ? [`Known locations: ${(project.locations || []).slice(0, 8).map(loc => loc.name || loc.id).join(', ')}.`]
              : ['No locations are set up in this project yet.'],
          });
        }
        const matched = sceneInfos(project, snap).filter(info =>
          String(info.scene.location || '').trim().toLowerCase() === locationName.toLowerCase());
        const byDate = new Map<string, ReturnType<typeof daysForElement>[number]>();
        for (const info of matched) {
          if (info.day && info.day.date) byDate.set(info.day.date, info.day);
        }
        targetLabel = locationName;
        days = [...byDate.values()].sort((a, b) => a.sectionIndex - b.sectionIndex);
      } else {
        // Try a crew person/role quietly before emitting any element error, so a
        // crew name never leaves a stray “No element matches” reply above its answer.
        const rawPhrase = (query.element || '').trim();
        const elementTry = resolveElementReference(project, rawPhrase);
        const crew = elementTry.kind === 'not_found' && rawPhrase && !DEICTIC_ELEMENT_RE.test(rawPhrase)
          ? crewWorkingDays(project, snap, rawPhrase)
          : null;
        if (crew) {
          targetLabel = crew.label;
          days = crew.days;
        } else {
          const resolved = this.resolveQueryElement(query.element || '');
          if (this.isVioletReply(resolved)) return resolved;
          targetLabel = resolved.label;
          days = daysForElement(project, snap, resolved);
        }
      }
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
        rows, total: days.length, offset, empty: 'No shoot days match.',
        ...(offset > 0 ? { previous: this.issueAction(violetLabels.previous, { kind: 'runQuery', query, offset: Math.max(0, offset - QUERY_PAGE), replace: true }) } : {}),
        ...(offset + QUERY_PAGE < days.length ? { next: this.issueAction(violetLabels.next, { kind: 'runQuery', query, offset: offset + QUERY_PAGE, replace: true }) } : {}),
      };
      reply = {
        kind: 'answer',
        text: query.location
          ? (days.length
            ? `Scenes at ${targetLabel} are scheduled on ${days.length} shoot day${days.length === 1 ? '' : 's'}.`
            : `No scenes at ${targetLabel} are scheduled on a shoot day.`)
          : days.length
            ? `${targetLabel} works on ${days.length} shoot day${days.length === 1 ? '' : 's'}.`
            : `${targetLabel} is not scheduled on any shoot day.`,
        source: `Schedule › ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
        card: { kind: 'collection', title: `${targetLabel} · ${query.location ? 'Location days' : 'Shooting days'}`, table },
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
      if (/^(?:the\s+)?cast$/i.test(query.department.trim())) {
        const roster = project.castMembers || [];
        const rows = roster.map(member => ({
          id: String(member.id),
          cells: { id: String(member.id), name: member.name || '—', performer: member.performer || '—' },
        }));
        reply = {
          kind: 'answer',
          text: roster.length ? `${roster.length} cast member${roster.length === 1 ? '' : 's'} on the roster.` : 'No cast members are on the roster.',
          source: `Breakdown › Cast › ${project.title || 'project'}`,
          card: {
            kind: 'collection',
            title: 'Cast roster',
            table: {
              columns: [
                { key: 'id', label: 'Board ID', width: 70, align: 'center' },
                { key: 'name', label: 'Cast', width: 190 },
                { key: 'performer', label: 'Performer', width: 170 },
              ],
              rows, total: rows.length, offset: 0, empty: 'No cast members are on the roster.',
            },
            notes: ['“Cast” is the element category; “Casting” is the crew department.'],
          },
        };
        this.rememberQuery(query);
        return replace ? this.replaceLastReply(reply) : this.reply(reply);
      }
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
      const day = query.date ? findDay(snap, query.date) : undefined;
      if (query.date && !day) return this.answerNoDay(project, query.date);
      const roleLabels = new Map((project.crewRoles || []).map(role => [role.key, role.label || role.key]));
      let crew;
      if (day) {
        const seen = new Set<string>();
        crew = [];
        for (const slot of day.crew) {
          if (slot.noCall) continue;
          const slotDept = resolveDepartmentName(project, slot.dept || '');
          const deptMatch = String(slot.dept || '').trim().toLowerCase() === department.trim().toLowerCase()
            || (slotDept.kind === 'resolved' && slotDept.name === department);
          if (!deptMatch || seen.has(slot.person.id)) continue;
          seen.add(slot.person.id);
          crew.push({
            personId: slot.person.id,
            name: slot.person.name,
            roleKey: slot.role,
            role: roleLabels.get(slot.role) || slot.dept || slot.role,
            ...(slot.person.email ? { email: slot.person.email } : {}),
            ...(slot.person.phone ? { phone: slot.person.phone } : {}),
          });
        }
      } else {
        crew = crewForDepartment(project, department);
      }
      const associations = departmentAssociationLinks(project, department);
      const rows = crew.map(entry => ({
        id: entry.personId,
        cells: {
          role: entry.role,
          name: entry.name,
          contact: entry.email || entry.phone || '—',
        },
      }));
      const dayNote = day ? `Day scope: ${dayHeading(day)}; showing only ${department} crew scheduled that day.` : null;
      const notes = [
        ...(dayNote ? [dayNote] : []),
        'Department tags on elements are associations and do not propagate into scenes.',
        ...(associations.length
          ? [`${associations.length} element link${associations.length === 1 ? '' : 's'} tagged ${department}: ${associations.map(link => link.label).join(', ')}.`]
          : []),
      ];
      const warnings = associations.filter(link => link.dangling).map(link => `Dangling department link: ${link.label}`);
      reply = this.collectionPageReply({
        spec: query, offset,
        title: `${department} · Crew${day ? ` · ${dayHeading(day)}` : ''}`,
        text: crew.length
          ? `${crew.length} crew member${crew.length === 1 ? '' : 's'} in ${department}${day ? ` on ${dayHeading(day)}` : ''}.`
          : day
            ? `No ${department} crew are scheduled on ${dayHeading(day)}.`
            : `No crew are assigned to ${department}.`,
        rows,
        columns: [
          { key: 'role', label: 'Role', width: 190 },
          { key: 'name', label: 'Crew', width: 190 },
          { key: 'contact', label: 'Contact', width: 170 },
        ],
        source: day ? `Crew › ${project.title || 'project'} · ${dayHeading(day)}` : `Crew › ${project.title || 'project'}`,
        empty: 'No crew are assigned to this department.',
        notes,
        ...(warnings.length ? { warnings } : {}),
      });
    } else if (query.kind === 'crewRole') {
      const phrase = query.role.trim().replace(/^the\s+/i, '');
      const lowerPhrase = phrase.toLowerCase();
      const compactPhrase = lowerPhrase.replace(/[^a-z0-9]/g, '');
      if (!compactPhrase) {
        const available = (project.crewRoles || []).slice(0, 8).map(item => item.label);
        return this.unavailable('Name a crew role to look up.', available.length ? { details: [`Known roles: ${available.join(', ')}.`] } : {});
      }
      const role = findCrewRole(project, phrase);
      if (!role) {
        const castMatches = (project.castMembers || []).filter(member =>
          member.name.trim().toLowerCase() === lowerPhrase
          || String(member.performer || '').trim().toLowerCase() === lowerPhrase);
        if (castMatches.length === 1) {
          return this.runQuery({ kind: 'entityInfo', element: `cast ${castMatches[0].name}` });
        }
        const available = (project.crewRoles || []).slice(0, 8).map(item => item.label);
        return this.unavailable(`No crew role matches “${query.role}”.`, available.length ? { details: [`Known roles: ${available.join(', ')}.`] } : {});
      }
      const day = query.date ? findDay(snap, query.date) : undefined;
      if (query.date && !day) return this.answerNoDay(project, query.date);
      let people: { id?: string; name: string }[] = [];
      if (day) {
        const seen = new Set<string>();
        for (const slot of day.crew) {
          if (slot.noCall || slot.role !== role.key || seen.has(slot.person.id)) continue;
          seen.add(slot.person.id);
          people.push({ id: String(slot.person.id), name: slot.person.name });
        }
      } else {
        people = (project.crew?.[role.key] || []).map(person => ({ id: String(person.id), name: person.name }));
      }
      const names = people.map(person => person.name).join(', ');
      const scopeText = day ? ` on ${dayHeading(day)}` : '';
      const personIds = new Set(people.map(person => person.id).filter((id): id is string => !!id));
      const shootDays = snap.days.filter(candidate => candidate.crew.some(slot =>
        !slot.noCall && (slot.role === role.key || personIds.has(String(slot.person.id))))).length;
      const rates = people.map(person => {
        const rosterPerson = person.id ? findCrewPerson(project, person.id, role.key)?.person : undefined;
        const label = rosterPerson ? crewRateLabel(project, rosterPerson) : null;
        return label ? (people.length === 1 ? label : `${person.name} ${label}`) : null;
      }).filter((label): label is string => !!label);
      const facts = [
        { id: 'role', label: 'Role', value: role.label },
        { id: 'crew', label: day ? 'Scheduled' : 'Crew', value: names || 'None' },
        { id: 'department', label: 'Department', value: crewDepartmentLabel(project, role) },
        ...(day ? [{ id: 'date', label: 'Date', value: formatDateKey(day.date) }] : []),
        { id: 'days', label: 'Shoot days', value: String(shootDays) },
        ...(rates.length ? [{ id: 'rate', label: people.length === 1 ? 'Rate' : 'Rates', value: rates.slice(0, 3).join(' · ') }] : []),
      ];
      reply = {
        kind: 'answer',
        text: people.length
          ? `${role.label}${scopeText}: ${names}.`
          : `No crew is assigned to ${role.label}${scopeText}.`,
        source: `Crew › ${project.title || 'project'}${day ? ` · ${dayHeading(day)}` : ''}`,
        card: { kind: 'record', title: `${role.label}${day ? ` · ${dayHeading(day)}` : ''}`, facts },
      };
    } else if (query.kind === 'castPerformer') {
      const phrase = query.element.trim();
      let resolved: ElementReference | VioletReply = this.resolveQueryElement(phrase);
      if (this.isVioletReply(resolved)) {
        const performerMatches = (project.castMembers || []).filter(member =>
          String(member.performer || '').trim().toLowerCase() === phrase.toLowerCase());
        if (performerMatches.length > 1) {
          return this.unavailable(`“${phrase}” matches more than one cast member.`, {
            details: performerMatches.map(member => `${member.id}. ${member.name}`),
          });
        }
        if (performerMatches.length === 1) {
          const member = performerMatches[0];
          reply = {
            kind: 'answer',
            text: `${member.id}. ${member.name} is played by ${member.performer}.`,
            source: 'Breakdown › Cast',
            card: {
              kind: 'record', title: `${member.id}. ${member.name} · Performer`,
              facts: [
                { id: 'cast', label: 'Cast', value: `${member.id}. ${member.name}` },
                { id: 'performer', label: 'Performer', value: member.performer || '—' },
              ],
            },
          };
          this.rememberQuery(query);
          return replace ? this.replaceLastReply(reply) : this.reply(reply);
        }
        return this.unavailable(`No cast member or performer matches “${phrase}”.`);
      }
      if (resolved.category !== 'cast') {
        return this.unavailable(`Performer details apply to cast members; ${resolved.label} is not a cast member (${resolved.categoryLabel}).`);
      }
      const member = (project.castMembers || []).find(item => String(item.id) === String(resolved.key));
      if (!member) return this.unavailable(`${resolved.label} is no longer in the cast roster.`);
      const performer = String(member.performer || '').trim();
      reply = {
        kind: 'answer',
        text: performer
          ? `${resolved.label} is played by ${performer}.`
          : `No performer is recorded for ${resolved.label}.`,
        source: 'Breakdown › Cast',
        card: {
          kind: 'record', title: `${resolved.label} · Performer`,
          facts: [
            { id: 'cast', label: 'Cast', value: resolved.label },
            { id: 'performer', label: 'Performer', value: performer || 'Not recorded' },
          ],
        },
      };
      if (resolved.category === 'cast') this.rememberCastResult([resolved.key]);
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
    this.rememberElement(resolved);
    if (resolved.category === 'cast') this.rememberCastResult([resolved.key]);
    else this.clearCastResult();
    const followUps = resolved.category === 'cast'
      ? [
          ...castFollowUps(resolved.key, { scenes: scenes.length, days: days.length }),
          ...(links.length
            ? [{
                label: `Show ${links.length === 1 ? '1 link' : `${links.length} links`}`,
                prompt: `What’s linked to cast ${resolved.key}?`,
                query: { kind: 'elementRecord' as const, category: 'cast', token: resolved.name || resolved.key, attr: 'links' as const },
              }]
            : []),
        ]
      : elementFollowUps(resolved.category, resolved.categoryLabel, resolved.name || resolved.boardId || resolved.key, {
          scenes: scenes.length, days: days.length, links: links.length,
        });
    const actions = followUps.map(item => ({
      ...this.issueAction(item.label, { kind: 'readQuery', query: item.query }),
      prompt: item.prompt,
    }));
    return this.answer(`${resolved.label} — ${resolved.categoryLabel}.`, {
      source: `Breakdown / Schedule › ${snap.versionName}`,
      ...(actions.length ? { actions } : {}),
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

  /** List the live Colors-tab scene type options with scene usage counts. */
  private answerSceneTypes(project: Project | null): VioletReply {
    if (!project) return this.unavailable('Open a project to list its scene types.');
    const catalog = sceneTypeCatalog(project);
    const scenes = project.scenes || [];
    const rows = [
      ...catalog.intExt.map(value => ({
        id: `intExt:${value}`,
        cells: {
          kind: 'I/E',
          type: value,
          scenes: String(scenes.filter(scene => sceneTypeEquals(scene.intExt, value, 'intExt')).length),
        },
      })),
      ...catalog.dayNight.map(value => ({
        id: `dayNight:${value}`,
        cells: {
          kind: 'Day/Night',
          type: value,
          scenes: String(scenes.filter(scene => sceneTypeEquals(scene.dayNight, value, 'dayNight')).length),
        },
      })),
    ];
    return this.answer(`Scene types — I/E: ${catalog.intExt.join(', ')} · Day/Night: ${catalog.dayNight.join(', ')}.`, {
      source: `Design › Colors › Scene Strip Colors · ${project.title || 'project'}`,
      card: {
        kind: 'collection',
        title: 'Scene types',
        table: {
          columns: [
            { key: 'kind', label: 'Kind', width: 100 },
            { key: 'type', label: 'Type', width: 180 },
            { key: 'scenes', label: 'Scenes', width: 80, align: 'right' },
          ],
          rows,
          total: rows.length,
          offset: 0,
          empty: 'No scene types are configured.',
        },
        notes: ['From Design → Colors → Scene Strip Colors.'],
      },
    });
  }

  /** Locate the latest Violet reply before the current user turn. */
  private latestVioletReply(): VioletReply | undefined {
    for (let i = this.messages.length - 1; i >= 0; i -= 1) {
      if (this.messages[i].role === 'violet') return this.messages[i].reply;
    }
    return undefined;
  }

  /** Whether the last structured read was scoped to a day (so generic next /
   *  previous can advance that day even when a one-page table has no pager). */
  private lastReadHadDayScope(project: Project): boolean {
    const context = this.context;
    if (!context) return false;
    const lastRead = context.lastReadQuery;
    if (lastRead) {
      if (lastRead.kind === 'daySummary' || lastRead.kind === 'dayAttr' || lastRead.kind === 'dayElements') return true;
      if ((lastRead.kind === 'roleLookup' || lastRead.kind === 'departmentRoster') && lastRead.dateRef) return true;
      return false;
    }
    const last = context.lastQuery;
    if (last && (last.kind === 'dayCall' || last.kind === 'dayCrew' || last.kind === 'dayScenes')) return true;
    return false;
  }

  /** Execute the live paging action on the latest paged card without side
   *  effects; callers decide whether a boundary falls through to day stepping. */
  private stepPage(direction: 'next' | 'previous', _explicitPage: boolean, _project: Project):
    | { ok: true; reply: VioletReply }
    | { ok: false; reason: 'no-table' | 'first' | 'last' | 'stale' } {
    const context = this.context;
    const pointerId = context?.lastPagerMessageId;
    const pointerMessage = pointerId ? this.messages.find(message => message.id === pointerId) : undefined;
    const reply = pointerMessage?.role === 'violet' ? pointerMessage.reply : this.latestVioletReply();
    const card = reply?.card;
    const table = card && 'table' in card ? card.table : undefined;
    if (!table) return { ok: false, reason: 'no-table' };
    const action = direction === 'next' ? table.next : table.previous;
    if (!action || action.disabledReason) {
      return { ok: false, reason: direction === 'next' ? 'last' : 'first' };
    }
    const stored = this.actions.get(action.id);
    const { key } = this.currentScope();
    if (!stored || stored.scopeKey !== key) return { ok: false, reason: 'stale' };
    if (stored.target.kind === 'pageShootDays') {
      return { ok: true, reply: this.shootDaysReply(stored.target.offset, true) };
    }
    if (stored.target.kind === 'runQuery') {
      return { ok: true, reply: this.runQuery(stored.target.query, stored.target.offset ?? 0, stored.target.replace ?? false) };
    }
    return { ok: false, reason: 'stale' };
  }

  /** Step through shoot days, preserving the last day-scoped question. */
  private stepDay(direction: 'next' | 'previous', project: Project): VioletReply | null {
    if (this.context) this.context.lastPagerMessageId = undefined;
    const context = this.contextForScope();
    let currentDate = context.lastDayDate;
    const lastRead = context.lastReadQuery;
    if (!currentDate && lastRead && 'dateRef' in lastRead && typeof lastRead.dateRef === 'string') {
      const resolved = this.resolveDateRef(lastRead.dateRef, { remember: false });
      if (resolved.kind === 'resolved') currentDate = resolved.date;
    }
    const last = context.lastQuery;
    if (!currentDate && last && (last.kind === 'dayCall' || last.kind === 'dayCrew' || last.kind === 'dayScenes')) {
      currentDate = last.date;
    }
    if (!currentDate) return null;
    const snap = snapshotSchedule(project);
    const index = snap.days.findIndex(day => day.date === currentDate);
    if (index < 0) return null;
    const targetIndex = index + (direction === 'next' ? 1 : -1);
    if (targetIndex < 0) return this.unavailable('That is the first shoot day in the active schedule.');
    if (targetIndex >= snap.days.length) return this.unavailable('That is the last shoot day in the active schedule.');
    const nextDate = snap.days[targetIndex].date;
    const key = this.currentScope().key;
    if (lastRead) {
      if (lastRead.kind === 'daySummary' || lastRead.kind === 'dayAttr' || lastRead.kind === 'dayElements') {
        const nextQuery = { ...lastRead, dateRef: nextDate } as VioletReadQuery;
        return this.finishReadResult(nextQuery, this.runReadQuery(project, nextQuery), key);
      }
      if ((lastRead.kind === 'roleLookup' || lastRead.kind === 'departmentRoster') && lastRead.dateRef) {
        const nextQuery = { ...lastRead, dateRef: nextDate } as VioletReadQuery;
        return this.finishReadResult(nextQuery, this.runReadQuery(project, nextQuery), key);
      }
    }
    if (last?.kind === 'dayCall') return this.answerDateQuery('day.call', nextDate);
    if (last?.kind === 'dayCrew') return this.answerDateQuery('day.crew', nextDate);
    if (last?.kind === 'dayScenes') return this.runQuery({ kind: 'dayScenes', date: nextDate });
    const nextQuery: VioletReadQuery = { kind: 'daySummary', dateRef: nextDate };
    return this.finishReadResult(nextQuery, this.runReadQuery(project, nextQuery), key);
  }

  /** Step through scene records in stripboard order. */
  private stepScene(direction: 'next' | 'previous', project: Project): VioletReply | null {
    if (this.context) this.context.lastPagerMessageId = undefined;
    const lastRead = this.context?.lastReadQuery;
    if (!lastRead || lastRead.kind !== 'sceneRecord') return null;
    const byNumber = scenesByNumber(project, lastRead.number);
    const byId = (project.scenes || []).filter(scene => scene.id === lastRead.number);
    const matches = byNumber.length ? byNumber : byId;
    if (matches.length !== 1) return this.unavailable('That scene reference is ambiguous. Ask for a scene by number first.');
    const currentId = matches[0].id;
    const snap = snapshotSchedule(project);
    const ordered: string[] = [];
    for (const row of snap.computedRows) {
      if (row.type === 'SCENE' && row.sceneId && !ordered.includes(row.sceneId)) ordered.push(row.sceneId);
    }
    for (const scene of project.scenes || []) {
      if (!ordered.includes(scene.id)) ordered.push(scene.id);
    }
    const index = ordered.indexOf(currentId);
    if (index < 0) return null;
    const targetIndex = index + (direction === 'next' ? 1 : -1);
    if (targetIndex < 0) return this.unavailable('That is the first scene in the project.');
    if (targetIndex >= ordered.length) return this.unavailable('That is the last scene in the project.');
    const nextScene = (project.scenes || []).find(scene => scene.id === ordered[targetIndex]);
    if (!nextScene) return this.unavailable('That scene is no longer in the project.');
    const number = String(nextScene.sceneNumber || '').trim();
    const token = number && scenesByNumber(project, number).length === 1 ? number : nextScene.id;
    const nextQuery: VioletReadQuery = { ...lastRead, number: token };
    return this.finishReadResult(nextQuery, this.runReadQuery(project, nextQuery), this.currentScope().key);
  }

  /** Step through cast records in roster order. */
  private stepCast(direction: 'next' | 'previous', project: Project): VioletReply | null {
    if (this.context) this.context.lastPagerMessageId = undefined;
    const lastRead = this.context?.lastReadQuery;
    if (!lastRead || lastRead.kind !== 'castRecord') return null;
    const members = project.castMembers || [];
    const index = members.findIndex(member => String(member.id) === String(lastRead.id));
    if (index < 0) return null;
    const targetIndex = index + (direction === 'next' ? 1 : -1);
    if (targetIndex < 0) return this.unavailable('That is the first cast member.');
    if (targetIndex >= members.length) return this.unavailable('That is the last cast member.');
    const nextQuery: VioletReadQuery = { ...lastRead, id: String(members[targetIndex].id) };
    return this.finishReadResult(nextQuery, this.runReadQuery(project, nextQuery), this.currentScope().key);
  }

  private answerPaging(
    direction: 'next' | 'previous',
    rawTarget: string | undefined,
    project: Project | null,
    _scope: VioletScope,
  ): VioletReply {
    if (!project) return this.unavailable('Open a project to step through results.');
    const raw = (rawTarget || '').toLowerCase();
    const target = raw === 'items' || raw === 'entry' ? 'item' : raw;
    const wantsPage = target === 'page' || target === 'item';
    const wantsDay = target === 'day';
    const wantsScene = target === 'scene';
    const wantsCast = target === 'cast';
    const boundaryText = (reason: 'first' | 'last') =>
      reason === 'last' ? 'You’re already on the last page.' : 'You’re already on the first page.';

    if (wantsPage) {
      const page = this.stepPage(direction, true, project);
      if (!('reason' in page)) return page.reply;
      if (page.reason === 'stale') return this.unavailable('That page is no longer available. Ask again.');
      if (page.reason === 'first' || page.reason === 'last') return this.unavailable(boundaryText(page.reason));
      return this.unavailable('There is no paged list yet. Ask for scenes or shoot days first.');
    }
    if (wantsDay) {
      return this.stepDay(direction, project)
        ?? this.unavailable('Ask about a day first — for example “Day 2” — then say next or previous.');
    }
    if (wantsScene) {
      return this.stepScene(direction, project)
        ?? this.unavailable('Ask about a scene first — for example “scene 12” — then say next or previous.');
    }
    if (wantsCast) {
      return this.stepCast(direction, project)
        ?? this.unavailable('Ask about a cast member first — for example “cast 1” — then say next or previous.');
    }

    // Bare “next” / “previous”: page the latest paged card when it has that
    // direction; a one-page day-scoped list instead advances the day; otherwise
    // follow the last record subject, then days.
    const page = this.stepPage(direction, false, project);
    if (!('reason' in page)) return page.reply;
    if (page.reason === 'stale') return this.unavailable('That page is no longer available. Ask again.');
    if ((page.reason === 'first' || page.reason === 'last') && !this.lastReadHadDayScope(project)) {
      return this.unavailable(boundaryText(page.reason));
    }
    const lastRead = this.context?.lastReadQuery;
    if (lastRead?.kind === 'sceneRecord') {
      const scene = this.stepScene(direction, project);
      if (scene) return scene;
    }
    if (lastRead?.kind === 'castRecord') {
      const cast = this.stepCast(direction, project);
      if (cast) return cast;
    }
    const day = this.stepDay(direction, project);
    if (day) return day;
    return this.unavailable('There is nothing to step through yet. Ask about a day or a list first.');
  }

  private answerWorkflowRecovery(direct: Interpretation, project: Project | null, scope: VioletScope): VioletReply {
    if (direct.slots.group) {
      return this.answerFollowup({ ...direct, intent: 'query.followup', slots: { group: direct.slots.group } }, project, scope);
    }
    if (direct.slots.exclude) {
      return this.answerFollowup({ ...direct, intent: 'query.followup', slots: { subject: `without ${direct.slots.exclude}` } }, project, scope);
    }
    if (direct.slots.scene) {
      return this.invalid(`Which shoot day should scene ${direct.slots.scene} move to? Say “Move scene ${direct.slots.scene} to Day 2”. Nothing was changed.`, {
        examples: ['Move scene 12 to Day 2'],
      });
    }
    if (direct.slots.attempt !== undefined || direct.slots.attempt === '') {
      const attempt = (direct.slots.attempt || '').trim();
      if (/\b(?:move|reschedule|put|schedule)\b.*\bday\b/i.test(attempt)) {
        return this.unavailable('What-if simulations can move a scene, change a day call or change a budget global — they do not simulate moving whole days. For a real day change use Calendar or Day Manager. Nothing was changed.');
      }
      if (/\b(?:delete|remove|create|add|rename|swap|copy|shift|mark)\b/i.test(attempt)) {
        return this.unavailable('What-if scenarios only simulate moving scenes, changing a day call or changing a budget global. Say “What if we move scene 2 to Day 2?” or “What if Day 2 call is 07:30?”. Nothing was changed.', {
          examples: ['What if we move scene 2 to Day 2?', 'What if Day 2 call is 07:30?', 'What if the CONTINGENCY global is 20?'],
        });
      }
      return this.unavailable('I can simulate moving a scene or selected scenes, changing a day call, or changing a project budget global. Nothing was changed.', {
        examples: ['What if we move scene 2 to Day 2?', 'What if Day 2 call is 07:30?', 'What if the CONTINGENCY global is 20?'],
      });
    }
    return this.unavailable('Violet only moves one scene or the selected scenes. Select scene strips and say “Move selected scenes to Day 2”, or name one scene. Nothing was changed.');
  }

  private clearReadContext(): void {
    if (!this.context) return;
    this.context.lastReadQuery = undefined;
    this.context.lastQuery = undefined;
    this.context.lastDayDate = undefined;
    this.context.lastResult = undefined;
  }

  private answerSubjectScenesOrDays(
    group: 'scenes' | 'days',
    project: Project,
    context: VioletContext,
  ): VioletReply | null {
    const key = this.currentScope().key;
    const lastRead = context.lastReadQuery;
    if (lastRead) {
      if (lastRead.kind === 'elementRecord' || lastRead.kind === 'castRecord') {
        const next: VioletReadQuery = { ...lastRead, attr: group };
        return this.finishReadResult(next, this.runReadQuery(project, next), key);
      }
      if (lastRead.kind === 'sceneRecord' && group === 'days') {
        const next: VioletReadQuery = { ...lastRead, attr: 'day' };
        return this.finishReadResult(next, this.runReadQuery(project, next), key);
      }
      const dateRef = lastReadDateRef(lastRead);
      if (group === 'scenes' && dateRef && (lastRead.kind === 'daySummary' || lastRead.kind === 'dayAttr' || lastRead.kind === 'dayElements' || lastRead.kind === 'roleLookup' || lastRead.kind === 'departmentRoster')) {
        const next: VioletReadQuery = { kind: 'dayAttr', dateRef, attr: 'scenes' };
        return this.finishReadResult(next, this.runReadQuery(project, next), key);
      }
    }
    const last = context.lastQuery;
    if (last && 'element' in last && typeof last.element === 'string' && last.element.trim()) {
      return this.runQuery({ kind: group === 'scenes' ? 'entityScenes' : 'entityDays', element: last.element });
    }
    if (group === 'scenes' && context.lastResult?.kind === 'cast' && context.lastResult.ids.length) {
      return this.runQuery({ kind: 'castSetScenes', ids: context.lastResult.ids });
    }
    return null;
  }

  private answerFollowup(direct: Interpretation, project: Project | null, _scope: VioletScope): VioletReply {
    if (!project) return this.unavailable('Open a project to answer that question.');
    const context = this.contextForScope();
    const dateRaw = direct.slots.date;
    const rawSubject = direct.slots.subject;
    if (rawSubject) {
      const exclusion = /^(?:without|excluding|except|but\s+not|not)\s+(.+)$/i.exec(rawSubject.trim());
      if (exclusion) {
        const exclude = exclusion[1].trim();
        const lastRead = context.lastReadQuery;
        if (lastRead && (lastRead.kind === 'count' || lastRead.kind === 'aggregate' || lastRead.kind === 'ordinal' || lastRead.kind === 'most')) {
          if (lastRead.kind === 'most' && lastRead.subject !== 'scenes') {
            return this.unavailable(`I can’t exclude “${exclude}” from that ranking. Ask a scene question first.`);
          }
          const next = { ...lastRead, filter: { ...((lastRead as any).filter || {}), excludeElement: exclude } } as VioletReadQuery;
          return this.finishReadResult(next, this.runReadQuery(project, next), this.currentScope().key);
        }
        if (context.lastQuery?.kind === 'scenesFilter') {
          return this.runQuery({ ...context.lastQuery, exclude });
        }
        return this.unavailable(`What should I exclude “${exclude}” from? Ask a scene or budget question first.`);
      }
      const lastRead = context.lastReadQuery;
      if (lastRead) {
        const continued = continueReadQuery(lastRead, rawSubject, project);
        if (continued) {
          return this.finishReadResult(continued, this.runReadQuery(project, continued), this.currentScope().key);
        }
      }
    }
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
      const rawGroup = (direct.slots.group || '').toLowerCase();
      const group = /^day/.test(rawGroup) ? 'days' : /^scene/.test(rawGroup) ? 'scenes' : rawGroup;
      if (group === 'scenes' || group === 'days') {
        const subjectReply = this.answerSubjectScenesOrDays(group, project, context);
        if (subjectReply) return subjectReply;
        if (group === 'scenes') return this.runQuery({ kind: 'scenesFilter' });
        return this.shootDaysReply(0, false);
      }
      const last = context.lastQuery;
      const date = context.lastDayDate ?? (last?.kind === 'dayCrew' ? last.date : undefined);
      if (!date) return this.unavailable('Ask who is working on a day first.');
      if (!last || last.kind !== 'dayCrew') this.rememberQuery({ kind: 'dayCrew', date });
      return this.dayGroupReply(date, group as 'cast' | 'crew');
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
        const subjectText = subject.trim().replace(/[?!.]+$/g, '');
        const next = continueDaySubject(last.date, subjectText, project);
        if (next) return this.finishReadResult(next, this.runReadQuery(project, next), this.currentScope().key);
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

  private startDayFormDraft(kind: 'location' | 'announcement', rawDate: string, rawText: string): VioletReply {
    const { project } = this.currentScope();
    if (!project) return this.unavailable('Open a project to prepare this day draft.');
    const res = this.resolveDateRef(rawDate);
    if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which day should this draft use?');
    const snap = snapshotSchedule(project);
    const day = findDay(snap, res.date);
    if (!day) return this.answerNoDay(project, res.date);
    if (!rawText.trim()) return this.invalid('Say what the draft should contain.');
    if (rawText.trim().length > 200) return this.invalid('Keep day draft text under 200 characters.');
    const state = kind === 'location'
      ? startDayLocationDraft(project, res.date, rawText)
      : startDayAnnouncementDraft(project, res.date, rawText);
    const inspected = inspectFormDraft(project, state, this.formDraftOptions());
    if (Object.keys(inspected.errors).length) {
      return this.unavailable(`${Object.values(inspected.errors)[0]} Nothing was changed.`, { details: Object.values(inspected.errors) });
    }
    return this.startFormDraft(state);
  }

  private advancedHost(): AdvancedAnswerHost {
    return {
      currentScope: () => this.currentScope(),
      syncSelection: () => this.syncSelection(),
      getLastDayDate: () => this.context?.lastDayDate,
      resolveDateRef: (raw, options) => this.resolveDateRef(raw, options),
      resolveQueryElement: phrase => this.resolveQueryElement(phrase),
      isVioletReply: (value: unknown): value is VioletReply => this.isVioletReply(value as VioletReply | ElementReference),
      answer: (text, extra) => this.answer(text, extra),
      unavailable: (text, extra) => this.unavailable(text, extra),
      invalid: (text, extra) => this.invalid(text, extra),
      issueNavigate: (label, target) => this.issueAction(label, { kind: 'navigate', target }),
      issueOpenCallSheet: (label, date) => this.issueAction(label, { kind: 'openCallSheet', date }),
      issueSimulateReview: (label, request) => this.issueAction(label, {
        kind: 'simulateReview', request, selectionRevision: this.currentSelectionRevision(),
      }),
      getSceneReferenceIds: ref => this.resolveReferencedSceneIds(ref),
      editGate: (scope, project) => this.editGate(scope, project),
      proposeEditRequest: request => this.proposeEditRequest(request),
      rememberDay: date => this.rememberDay(date),
      nextRequestToken: prefix => this.nextId(prefix),
      nowMs: () => this.nowMs(),
    };
  }

  private actionHost(): ActionAnswerHost {
    return {
      currentScope: () => this.currentScope(),
      answer: (text, extra) => this.answer(text, extra),
      unavailable: (text, extra) => this.unavailable(text, extra),
      invalid: (text, extra) => this.invalid(text, extra),
      reply: reply => this.reply(reply),
      syncSelection: () => this.syncSelection(),
      getLastSceneResult: () => this.context?.lastSceneResult,
      resolveDateRef: raw => this.resolveDateRef(raw),
      rememberDay: date => this.rememberDay(date),
      answerNoDay: (project, date) => this.answerNoDay(project, date),
      dayActions: date => this.dayActions(date),
      hasInFlightEdits: () => !!this.deps.hasInFlightEdits?.(),
      getHeldRowIds: () => this.deps.getHeldRowIds?.(),
      navigate: place => this.deps.navigate?.(place),
      issueNavigate: (label, target) => this.issueAction(label, { kind: 'navigate', target }),
      issueClearWorkspace: (label, target) => this.issueAction(label, { kind: 'clearWorkspace', target }),
      getPendingSelectionRequestId: () => this.pendingSelectionRequestId,
      setPendingSelectionRequestId: id => { this.pendingSelectionRequestId = id; },
      getLastWorkspaceAckKey: () => this.lastWorkspaceAckKey,
      setLastWorkspaceAckKey: key => { this.lastWorkspaceAckKey = key; },
    };
  }

  private answerDraftHandoff(draft: VioletDraftView, extraWarnings: string[] = []): VioletReply {
    return hostAnswerDraftHandoff(this.actionHost(), draft, extraWarnings);
  }

  private answerCleanup(): VioletReply {
    return hostAnswerCleanup(this.actionHost());
  }

  private answerCapabilities(scope: VioletScope): VioletReply {
    return hostAnswerCapabilities(this.actionHost(), scope);
  }

  private selectLastScenes(): VioletReply {
    return hostSelectLastScenes(this.actionHost());
  }

  private filterLastScenes(preferSelection = false): VioletReply {
    return hostFilterLastScenes(this.actionHost(), preferSelection);
  }

  private clearWorkspace(target: 'selection' | 'filter' | 'all'): VioletReply {
    return hostClearWorkspace(this.actionHost(), target);
  }

  private openDayByDate(rawDate?: string): VioletReply {
    return hostOpenDayByDate(this.actionHost(), rawDate);
  }

  private explainHost(): VioletExplainHost {
    return {
      currentScope: () => this.currentScope(),
      answer: (text, extra) => this.answer(text, extra),
      unavailable: (text, extra) => this.unavailable(text, extra),
      invalid: (text, extra) => this.invalid(text, extra),
      resolveDateRef: (raw, options) => this.resolveDateRef(raw, options),
      rememberDay: date => this.rememberDay(date),
      getLastDayDate: () => this.context?.lastDayDate,
      explainDate: raw => this.explainDate(raw),
      answerNoDay: (project, date) => this.answerNoDay(project, date),
      dayActions: date => this.dayActions(date),
      reviewAction: (label, target) => this.issueAction(label, { kind: 'navigate', target }),
      resolveQueryElement: phrase => this.resolveQueryElement(phrase),
      isVioletReply: (value: unknown): value is VioletReply => this.isVioletReply(value as VioletReply | ElementReference),
    };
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
    this.rememberQuery({ kind: 'dayCrew', date });
    this.rememberCastResult(day.cast.map(entry => entry.key));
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
      if (followUp || !rawTime.trim()) return this.clarify(!rawTime.trim() ? 'What time should the day call be?' : message, undefined, { examples: ['07:30', '7:30 PM'] });
      return this.invalid(message, { examples: ['07:30', '7:30 PM'] });
    }
    this.pending = null;
    return this.propose({ ...base, time: res.time, rawTime: undefined });
  }

  // ---- Guided action flows (RM-542) --------------------------------------

  private startGuided(flow: GuidedFlowId, scope: VioletScope, project: Project | null, scopeKey: string): VioletReply {
    this.clearReadContext();
    if (!project) return this.unavailable('Open a project before using an action.');
    const def = GUIDED_FLOWS[flow];
    if (!def.steps.length) return this.finishGuided(flow, {}, scope, project, scopeKey);
    return this.askGuidedStep({
      type: 'guided', scopeKey, createdAt: this.nowMs(), flow,
      stepIndex: 0, values: {}, question: '',
    }, project);
  }

  private askGuidedStep(pending: GuidedPending, project: Project | null, note?: string): VioletReply {
    const def = GUIDED_FLOWS[pending.flow];
    const step = def.steps[pending.stepIndex];
    if (!step) return this.finishGuided(pending.flow, pending.values, this.currentScope().scope, project, pending.scopeKey);
    const rawQuestion = typeof step.question === 'function' ? step.question(pending.values) : step.question;
    const choices = guidedChoices(project ? step.choices?.(project) : undefined, prefix => this.nextId(prefix));
    const question = note ? `${note} ${rawQuestion}` : rawQuestion;
    this.pending = { ...pending, createdAt: this.nowMs(), question, choices };
    const examples = step.examples?.(pending.values, project);
    return this.clarify(question, choices, examples?.length ? { examples } : {});
  }

  private resolveGuidedValue(pending: GuidedPending, raw: string): VioletReply {
    const { scope, project, key } = this.currentScope();
    const def = GUIDED_FLOWS[pending.flow];
    const step = def.steps[pending.stepIndex];
    if (!step) {
      this.pending = null;
      return this.finishGuided(pending.flow, pending.values, scope, project, key);
    }
    const value = raw.trim();
    const problem = step.validate ? step.validate(value) : (!value ? 'Give me a value.' : null);
    if (problem) return this.askGuidedStep(pending, project, problem);
    let storedValue = value;
    if (pending.flow === 'link' && (step.key === 'a' || step.key === 'b')) {
      if (!project) return this.unavailable('Open a project before using an action.');
      const res = resolveLinkEndpoint(project, value);
      if (res.kind === 'category') {
        const choices = guidedChoices(res.elements.map(element => ({ label: element.label, value: linkEndpointPhrase(element) })), prefix => this.nextId(prefix));
        const question = `Which ${res.label.toLowerCase()} element should it link ${step.key === 'a' ? 'from' : 'to'}?`;
        this.pending = { ...pending, createdAt: this.nowMs(), question, choices };
        return this.clarify(question, choices);
      }
      if (res.kind === 'ambiguous') {
        const choices = guidedChoices(res.options.map(option => ({ label: option.label, value: linkEndpointPhrase(option) })), prefix => this.nextId(prefix));
        const question = `Which did you mean for the link ${step.key === 'a' ? 'start' : 'target'}?`;
        this.pending = { ...pending, createdAt: this.nowMs(), question, choices };
        return this.clarify(question, choices);
      }
      if (res.kind === 'not_found') return this.askGuidedStep(pending, project, res.message);
      storedValue = linkEndpointPhrase(res.endpoint);
    }
    const values = { ...pending.values, [step.key]: storedValue };
    const nextIndex = pending.stepIndex + 1;
    this.pending = null;
    if (nextIndex >= def.steps.length) return this.finishGuided(pending.flow, values, scope, project, key);
    return this.askGuidedStep({ ...pending, values, stepIndex: nextIndex }, project);
  }

  private finishGuided(
    flow: GuidedFlowId,
    values: Record<string, string>,
    scope: VioletScope,
    project: Project | null,
    scopeKey: string,
  ): VioletReply {
    if (!project) return this.unavailable('Open a project before using an action.');
    this.pending = null;
    this.clearReadContext();
    const route = (intent: Interpretation['intent'], slots: Record<string, string>, input: string): VioletReply =>
      this.route({ intent, slots } as Interpretation, input, scope, project, scopeKey);
    switch (flow) {
      case 'set-day-call':
        return route('day.setCall', { date: values.date || '', time: values.time || '' },
          `Set ${values.date || ''} day call to ${values.time || ''}`);
      case 'move-scene':
        return route('scene.move', { number: values.number || '', ...(values.date ? { date: values.date } : {}) },
          `Move scene ${values.number || ''} to ${values.date || ''}`);
      case 'move-selected':
        return route('scene.moveSelected', { ref: 'selected', ...(values.date ? { date: values.date } : {}) },
          `Move selected scenes to ${values.date || ''}`);
      case 'add-day-note':
        return route('day.addNote', { date: values.date || '', text: values.text || '' },
          `Add a note to ${values.date || ''}: ${values.text || ''}`);
      case 'add-day-break':
        return route('day.addBreak', { date: values.date || '', minutes: values.minutes || '', label: 'BREAK' },
          `Add a ${values.minutes || ''} minute break to ${values.date || ''}`);
      case 'set-scene-duration':
        return route('scene.setDuration', { number: values.number || '', minutes: values.minutes || '' },
          `Set scene ${values.number || ''} duration to ${values.minutes || ''} minutes`);
      case 'booking-terms':
        return route('draft.booking', { element: values.element || '' }, `Prepare booking terms for ${values.element || ''}`);
      case 'link':
        return route('draft.link', { a: values.a || '', b: values.b || '' },
          `Prepare a link from ${values.a || ''} to ${values.b || ''}`);
      case 'availability-rule':
        return route('draft.rule', { element: values.element || '', ...(values.date ? { date: values.date } : {}) },
          `Prepare an availability rule for ${values.element || ''} on ${values.date || ''}`);
      case 'crew-role':
        return route('draft.crewRole', { name: values.name || '', department: values.department || '' },
          `Create crew role ${values.name || ''} in ${values.department || ''}`);
      case 'call-sheet':
        return route('report.callSheetChecklist', { date: values.date || '' },
          `Prepare a call sheet checklist for ${values.date || ''}`);
      case 'department-report':
        return route('report.departmentDraft', { department: values.department || '' },
          `Prepare a department report draft for ${values.department || ''}`);
      case 'open-scene-sheet': {
        const matches = scenesByNumber(project, values.number || '');
        if (matches.length !== 1) {
          return matches.length > 1
            ? this.unavailable(`Scene ${values.number} is ambiguous — use the scene sheet to pick it.`, {
                details: matches.map(scene => sceneLabel(scene)),
              })
            : this.unavailable(`No scene numbered “${values.number || ''}” was found.`);
        }
        const place: AppPlace = { tab: 'breakdown', sub: 'sheet', sceneId: matches[0].id };
        this.deps.navigate?.(place);
        return this.answer(`Opening ${sceneLabel(matches[0])} in Scene Sheet.`, {
          navigation: { kind: 'internal', place },
          examples: [
            ...(matches[0].sceneNumber ? [`Who's in scene ${matches[0].sceneNumber}?`] : []),
            ...this.followUpExamplesForPlace({ tab: 'breakdown', sub: 'sheet' }).slice(0, 2),
          ],
        });
      }
      case 'open-call-sheet': {
        const res = this.resolveDateRef(values.date || '');
        if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which day’s call sheet should I open?');
        const day = findDay(snapshotSchedule(project), res.date);
        if (!day) return this.unavailable('That shoot day is not in the active schedule.');
        const place: AppPlace = { tab: 'production', sub: 'days', mode: 'callsheet', daySection: day.sectionIndex };
        this.deps.navigate?.(place);
        return this.answer(`Opening the call sheet for ${dayHeading(day)}.`, {
          navigation: { kind: 'internal', place },
          examples: this.dayFollowUpExamples(day.date),
        });
      }
      case 'add-event': {
        const res = this.resolveDateRef(values.date || '');
        if (res.kind !== 'resolved') return this.invalid(res.kind === 'invalid' ? res.message : 'Which day should the event go on?');
        const day = findDay(snapshotSchedule(project), res.date);
        if (!day) return this.unavailable('That shoot day is not in the active schedule.');
        const place: AppPlace = { tab: 'production', sub: 'days', mode: 'manager', daySection: day.sectionIndex };
        this.deps.navigate?.(place);
        requestVioletHandoff({ kind: 'event', date: day.date });
        return this.answer(`Opening a new event on ${dayHeading(day)} in Day Manager.`, {
          navigation: { kind: 'internal', place },
          examples: this.dayFollowUpExamples(day.date),
        });
      }
      case 'open-call-times': {
        const selection = this.syncSelection();
        const day = selection.dayDate ? findDay(snapshotSchedule(project), selection.dayDate) : undefined;
        const place: AppPlace = {
          tab: 'production', sub: 'days', mode: 'manager',
          ...(day ? { daySection: day.sectionIndex } : {}),
        };
        this.deps.navigate?.(place);
        requestVioletHandoff({ kind: 'callTimes' });
        return this.answer('Opening call time settings in Day Manager.', {
          navigation: { kind: 'internal', place },
          examples: this.dayFollowUpExamples(day?.date ?? this.nextShootDayDate()),
        });
      }
      case 'add-crew-member': {
        const selection = this.syncSelection();
        const day = selection.dayDate ? findDay(snapshotSchedule(project), selection.dayDate) : undefined;
        const place: AppPlace = {
          tab: 'production', sub: 'days', mode: 'manager',
          ...(day ? { daySection: day.sectionIndex } : {}),
        };
        this.deps.navigate?.(place);
        requestVioletHandoff({ kind: 'addCrew' });
        return this.answer('Opening Add Crew Member in Day Manager.', {
          navigation: { kind: 'internal', place },
          examples: this.dayFollowUpExamples(day?.date ?? this.nextShootDayDate()),
        });
      }
    }
  }

  private proposeEditRequest(request: VioletEditRequest): VioletReply {
    const { scope, project, key } = this.currentScope();
    this.syncScope(key);
    const gate = this.editGate(scope, project);
    if (gate) return this.unavailable(`${gate} Nothing was changed.`);
    if (!project) return this.unavailable('Open a project before asking Violet to change it. Nothing was changed.');
    const planned = buildPlan(request, project, this.deps.getHeldRowIds?.());
    if ('message' in planned) return this.unavailable(`${planned.message} Nothing was changed.`, planned.details ? { details: planned.details } : {});
    const preview: StoredPreview = {
      id: this.nextId('proposal'), scopeKey: key, createdAt: this.nowMs(),
      selectionRevision: this.currentSelectionRevision(), plan: planned.plan,
    };
    this.preview = preview;
    this.pending = null;
    this.draft = null;
    return this.reply(this.previewReply(preview));
  }

  private propose(pending: Pending & { type: 'edit' }): VioletReply {
    const request: VioletEditRequest = pending.kind === 'day.setCall'
      ? { kind: 'day.setCall', date: pending.date!, time: pending.time! }
      : { kind: 'scene.move', sceneNumber: pending.sceneNumber || '', date: pending.date! };
    return this.proposeEditRequest(request);
  }

  private previewReply(preview: StoredPreview): VioletReply {
    this.clearReadContext();
    const { project } = this.currentScope();
    const plan = preview.plan;
    const request = plan.request;
    const { title, changes } = reviewChangesFor(plan, project);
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
    if (!preview) return this.unavailable(this.variant('waitingConfirm'));
    if (expectedId && preview.id !== expectedId) {
      return this.unavailable(`${violetLabels.expired} Nothing was changed.`);
    }
    const { scope, project, key } = this.currentScope();
    this.syncScope(key);
    this.expireContext();
    if (!this.preview || this.preview.id !== preview.id) {
      return this.unavailable('That preview expired or the project changed. Nothing was changed. Ask again to see a fresh preview.');
    }
    if (preview.selectionRevision !== this.currentSelectionRevision()) {
      this.preview = null;
      this.draft = null;
      return this.unavailable('The selection or day changed after that preview, so I did not apply it. Nothing was changed. Ask again to see a fresh preview.');
    }
    const gate = this.editGate(scope, project);
    if (gate) { this.preview = null; return this.unavailable(`${gate} Nothing was changed.`); }
    if (!project) { this.preview = null; return this.unavailable('The project closed. Nothing was changed.'); }
    // Capture readable facts before dispatch, while the old values still exist.
    const appliedReview = reviewChangesFor(preview.plan, project);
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
    let done: string;
    switch (req.kind) {
      case 'day.setCall': done = `Done. ${formatDateKey(req.date)} now has a ${displayTime(req.time)} day call.`; break;
      case 'scene.move': done = `Done. Scene ${req.sceneNumber} is now scheduled on ${formatDateKey(req.date)}.`; break;
      case 'scene.moveSelected': done = `Done. ${req.sceneIds.length} selected scene${req.sceneIds.length === 1 ? '' : 's'} moved to ${formatDateKey(req.date)}.`; break;
      case 'day.addNote': done = `Done. Added the note to ${formatDateKey(req.date)}.`; break;
      case 'day.addBreak': done = `Done. Added a ${formatDuration(req.minutes)} break to ${formatDateKey(req.date)}.`; break;
      case 'scene.setDuration': done = `Done. Scene ${req.sceneNumber} duration is now ${formatDuration(req.minutes)}.`; break;
      case 'crewRole.create': done = `Done. Crew role “${req.label}” was created.`; break;
      case 'cast.create': done = `Done. Cast member ${req.name} was created.`; break;
      case 'cast.bookingTerms': done = `Done. Booking terms for cast ${req.castId} were updated.`; break;
      case 'link.add': done = 'Done. The link was added.'; break;
      case 'rule.add': done = `Done. Availability rule added for ${formatDateKey(req.date)}.`; break;
      case 'day.setLocation': done = `Done. Master location updated for ${formatDateKey(req.date)}.`; break;
      case 'day.setAnnouncement': done = `Done. Day announcement updated for ${formatDateKey(req.date)}.`; break;
      case 'crew.assignRole': done = 'Done. Role assignment updated.'; break;
      case 'budget.setGlobal': done = `Done. Budget global ${req.symbol} is now ${req.value}.`; break;
      case 'duplicateSchedule': done = `Done. ${req.name} was created with ${req.sceneIds.length} scene${req.sceneIds.length === 1 ? '' : 's'} moved; the original version is unchanged.`; break;
    }
    const outcomeExamples = this.actionExamplesForRequest(fresh.plan.request);
    return this.reply({
      kind: 'outcome', text: done, details: ['Verified in the open project.'], source: fresh.plan.source,
      ...(outcomeExamples.length ? { examples: outcomeExamples } : {}),
      card: {
        kind: 'review', title: appliedReview.title, status: violetLabels.applied,
        changes: appliedReview.changes,
        ...(appliedBasis ? { basis: appliedBasis } : {}),
        ...(fresh.plan.warnings.length ? { warnings: fresh.plan.warnings } : {}),
      },
    });
  }
}
