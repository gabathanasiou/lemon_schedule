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
import { buildPlan, samePlan, type VioletPlan } from './plans';
import { dayHeading, displayTime, findDay, nonShootOn, resolvePlace, snapshotSchedule } from './project';
import type {
  Interpretation, VioletChoice, VioletMessage, VioletReply, VioletScope,
} from './types';
import { sceneLabel } from '../a11yLabels';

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
  private serial = 0;
  private messages: VioletMessage[] = [];

  constructor(private deps: VioletDeps) {}

  getHistory(): VioletMessage[] {
    return [...this.messages];
  }

  clearContext(): void {
    this.pending = null;
    this.preview = null;
  }

  /** Host close / project, version or access change: discard context + transcript. */
  resetConversation(): void {
    this.pending = null;
    this.preview = null;
    this.messages = [];
  }

  private nextId(prefix: string): string {
    this.serial += 1;
    return `${prefix}-${this.serial}`;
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
  }

  private expireContext(): boolean {
    const now = this.nowMs();
    let expired = false;
    if (this.pending && now - this.pending.createdAt > PENDING_TTL_MS) { this.pending = null; expired = true; }
    if (this.preview && now - this.preview.createdAt > PENDING_TTL_MS) { this.preview = null; expired = true; }
    return expired;
  }

  private reply(reply: VioletReply): VioletReply {
    this.messages = [...this.messages.slice(-39), {
      id: this.nextId('msg'), role: 'violet', reply,
    }];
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
        return this.clarify('I still have a preview waiting. Reply “yes” to confirm, “no” to cancel, or ask a new question.');
      }
      this.preview = null;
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
    return this.resolvePendingValue(choice.value);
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
        return this.answer('I can answer questions from the open project and Help, calculate results, open places, and propose edits for your confirmation.', {
          details: ['No AI: answers come from Lemon’s data, Help and formula engine. Edits always show a preview first.'],
          examples: canEditHere ? VIOLET_EXAMPLES : VIOLET_EXAMPLES.filter(example => !/^(?:Set|Move)\b/i.test(example)),
        });
      }
      case 'unsupported': {
        if (direct.reason === 'too_long') return this.invalid('That request is too long. Keep Violet requests under 500 characters.');
        return this.unavailable('I did not recognise that request. I can answer project questions, calculate results, search Help, navigate, or propose an edit.', { examples: VIOLET_EXAMPLES.slice(0, 4) });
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
        });
      }
      case 'convert': {
        const outcome = calculateConversion(direct.slots.from || '', direct.slots.to || '', project);
        if ('message' in outcome) return this.unavailable(outcome.message);
        return this.answer(outcome.result.display, {
          details: outcome.details, source: outcome.source, result: outcome.result,
        });
      }
      case 'budget.left': {
        const outcome = calculateBudgetLeft(direct.slots.target || '', project, { asOf: localDateKey(this.deps.now()) });
        if ('message' in outcome) return this.unavailable(outcome.message, outcome.details ? { details: outcome.details } : {});
        return this.answer(outcome.text, {
          details: outcome.details, source: outcome.source, result: outcome.result,
        });
      }
      case 'budget.percent': {
        const basis: BudgetBasis = direct.slots.basis?.toLowerCase() === 'gross' ? 'gross' : 'net';
        const outcome = calculateBudgetPercent(direct.slots.percent || '', project, basis);
        if ('message' in outcome) return this.unavailable(outcome.message);
        return this.answer(outcome.result.display, {
          details: outcome.details, source: outcome.source, result: outcome.result,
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
        });
      }
      case 'schedule.shootDays': {
        if (!project) return this.unavailable('Open a project to count shoot days.');
        const snap = snapshotSchedule(project);
        const days = snap.days;
        const count = days.length;
        const undated = snap.productionSections.filter(s => !snap.sectionDateMap.get(s.index)).length;
        const details: string[] = [];
        if (count > 0) {
          const shown = days.slice(0, 8).map(d => `${dayHeading(d)} (${displayTime(d.callTime)})`);
          details.push(shown.join(' · ') + (count > 8 ? ` · …and ${count - 8} more` : ''));
        }
        if (undated > 0) details.push(`${undated} production section${undated === 1 ? '' : 's'} have no date and are not counted.`);
        if (count === 0) details.push('No production days are scheduled in the active version.');
        return this.answer(`There ${count === 1 ? 'is' : 'are'} ${count} dated shoot day${count === 1 ? '' : 's'} in the active schedule.`, {
          details,
          source: `Schedule ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
          result: { value: count, display: String(count) },
        });
      }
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
      });
    }
    const details: string[] = [];
    if (crew.length > 0) details.push(`Crew (${crew.length}): ${crew.join(', ')}`);
    else details.push('Crew: none assigned');
    if (cast.length > 0) details.push(`Cast (${cast.length}): ${cast.join(', ')}`);
    else details.push('Cast: none scheduled');
    return this.answer(`On ${dayHeading(day)}, ${crew.length} crew member${crew.length === 1 ? ' is' : 's are'} assigned and ${cast.length} cast member${cast.length === 1 ? ' is' : 's are'} scheduled.`, {
      details, source: `Production › Day Manager › ${dayHeading(day)} · ${project.title || 'project'}`,
    });
  }

  private answerNoDay(project: Project, date: string): VioletReply {
    const nonShoot = nonShootOn(project, date);
    if (nonShoot) return this.answer(`${formatDateKey(date)} is marked “${nonShoot.label}” and is not a shooting day.`);
    return this.answer(`There is no scheduled shoot day on ${formatDateKey(date)}.`);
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
    if (day.scenes.length > 0) details.push(`Scenes: ${day.scenes.slice(0, 12).map(s => sceneLabel(s.scene)).join(', ')}${day.scenes.length > 12 ? '…' : ''}`);
    if (day.cast.length > 0) details.push(`Cast: ${day.cast.slice(0, 12).map(c => c.name).join(', ')}${day.cast.length > 12 ? '…' : ''}`);
    for (const w of warnings.slice(0, 6)) details.push(`Warning: ${w.message}`);
    if (warnings.length > 6) details.push(`…and ${warnings.length - 6} more rule warnings.`);
    return this.answer(text, {
      details,
      source: `Production › Day Manager › ${dayHeading(day)} · Schedule ${snap.versionName} · Calendar ${snap.calendarVersionName}`,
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
      });
    }
    if (total === 0) {
      return this.answer(`No rule warnings were found on the ${days.length} shoot day${days.length === 1 ? '' : 's'} in ${scopeLabel}.`, {
        source: `Schedule ${snap.versionName} · Rule warnings`,
      });
    }
    const details: string[] = [];
    for (const day of withWarnings.slice(0, 6)) {
      details.push(`${dayHeading(day)}: ${day.violations.map(v => v.message).join('; ')}`);
    }
    if (withWarnings.length > 6) details.push(`…and warnings on ${withWarnings.length - 6} more days.`);
    return this.answer(`${total} rule warning${total === 1 ? '' : 's'} across ${withWarnings.length} day${withWarnings.length === 1 ? '' : 's'} in ${scopeLabel}.`, {
      details,
      source: `Schedule ${snap.versionName} · Rule warnings (${scopeLabel})`,
      result: { value: total, display: String(total) },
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
    const details = [...planned.plan.details, ...planned.plan.warnings.map(w => `Warning: ${w}`)];
    return this.reply({
      kind: 'preview',
      text: `${planned.plan.summary} Reply “yes” to confirm or “no” to cancel.`,
      details,
      source: planned.plan.source,
      proposalId: preview.id,
    });
  }

  private commitPreview(): VioletReply {
    const preview = this.preview;
    if (!preview) return this.unavailable('Nothing is waiting for confirmation.');
    const { scope, project, key } = this.currentScope();
    this.syncScope(key);
    this.expireContext();
    if (!this.preview || this.preview.id !== preview.id) {
      return this.unavailable('That preview expired or the project changed. Nothing was changed. Ask again to see a fresh preview.');
    }
    const gate = this.editGate(scope, project);
    if (gate) { this.preview = null; return this.unavailable(`${gate} Nothing was changed.`); }
    if (!project) { this.preview = null; return this.unavailable('The project closed. Nothing was changed.'); }
    // Consume the single-use proposal before touching the store.
    this.preview = null;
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
    return this.reply({ kind: 'outcome', text: done, details: ['Verified in the open project.'], source: fresh.plan.source });
  }
}
