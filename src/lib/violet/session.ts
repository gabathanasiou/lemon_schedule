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
import { addDaysToKey, cleanDatePhrase, formatDateKey, localDateKey, resolveDate, resolveTime } from './dates';
import { interpretViolet, normalizeVioletInput, RATE_CALC_RE, stripDirectAddress } from './interpret';
import { calculateConversion, calculateRateExpression } from './rates';
import { buildPlan, samePlan, type VioletEditRequest, type VioletPlan } from './plans';
import { dayHeading, displayTime, findDay, nonShootOn, resolvePlace, snapshotSchedule } from './project';
import type {
  Interpretation, VioletChoice, VioletMessage, VioletReply, VioletScope,
} from './types';
import { sceneLabel } from '../a11yLabels';
import { violetLabels, type CardAction, type DraftEdit, type VioletCard, type VioletTable } from './cards';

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

type ActionTarget =
  | { kind: 'pageShootDays'; offset: number }
  | { kind: 'query'; intent: DateQueryIntent; date: string; range?: string }
  | { kind: 'openDay'; date: string }
  | { kind: 'apply'; proposalId: string }
  | { kind: 'cancel' }
  | { kind: 'reviewDraft' };

interface StoredAction {
  scopeKey: string;
  createdAt: number;
  target: ActionTarget;
}

const SHOOT_DAYS_PAGE = 8;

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
  }

  /** Host close / project, version or access change: discard context + transcript. */
  resetConversation(): void {
    this.pending = null;
    this.preview = null;
    this.draft = null;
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
      return /^(?:today|tomorrow|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun|\d{4}-\d{2}-\d{2}|\d{1,2}[\/-]\d{1,2})$/i.test(cleaned);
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
    const res = resolveDate(value, this.deps.now());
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
          return this.clarify(base.question, undefined, { examples: ['Monday', '2026-12-21'] });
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
    const res = resolveDate(rawDate, this.deps.now());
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
    if (intent === 'day.call') {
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
    const res = resolveDate(rawDate, this.deps.now());
    if (res.kind === 'ambiguous') {
      const choices = res.options.map(o => ({ id: this.nextId('choice'), label: o.label, value: o.date }));
      this.pending = { ...base, missing: 'date', createdAt: this.nowMs(), choices, question: 'Which date did you mean?' };
      return this.clarify('Which date did you mean?', choices);
    }
    if (res.kind !== 'resolved') {
      const message = res.kind === 'invalid' ? res.message : 'Which date?';
      this.pending = { ...base, createdAt: this.nowMs(), choices: undefined };
      if (followUp) return this.clarify(`${message} ${base.question}`, undefined, { examples: ['tomorrow', 'Monday', '2026-12-21'] });
      return this.invalid(message, { examples: ['tomorrow', 'Monday', '2026-12-21'] });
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
