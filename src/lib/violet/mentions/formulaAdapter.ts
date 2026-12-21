/** Formula-mode adapters for the Violet composer (RM-523). Reuses the ONE
 * formula book, line picker, serializer and atomic reference helpers; never
 * invents a second evaluator or searches display labels after confirmation. */
import type { Project } from '../../../types';
import { computeBudget, flatBudgetLines } from '../../budget/calc';
import {
  buildFormulaLineRefLabels, canonicalLineRefProperty, type LineRefProperty,
} from '../../budget/formula';
import {
  buildFormulaLineRefTargets, formulaLinePropertyQueryAt, formulaLinePropertySuggestions,
  formulaLineQueryAt, formulaLineRefBaseBindings, formulaLineRefBaseToken, formulaLineRefSuggestions,
  insertFormulaLineToken, resolveTypedFormulaLineRefs, serializeFormulaLineDisplay,
  type FormulaLinePickerTarget,
} from '../../budget/formulaLinePicker';
import {
  buildFormulaBook, caretInsideUnitArgument, formulaBookKindLabel, formulaFragmentAt, formulaUnitInsertText, insertFormulaText,
  searchFormulaBook, type FormulaBookEntry, type FormulaBookKind,
} from '../../budget/formulaBook';
import { formulaRefRanges, type FormulaRefRange } from '../../budget/formulaRefEditing';
import { computeScheduleQuantities, computeSystemGlobals } from '../../budget/scheduleSync';
import { activeBudgetVersion } from '../../budget/model';
import { isCanonicalBudgetLineId } from '../budgetQuery';

export interface FormulaCompletionContext {
  targets: FormulaLinePickerTarget[];
  labels: Record<string, string | undefined>;
  book: FormulaBookEntry[];
  knownLineIds: Set<string>;
}

export interface FormulaMenuItem {
  id: string;
  label: string;
  detail?: string;
  group: string;
  kind: 'book' | 'line' | 'property';
  entry?: FormulaBookEntry;
  lineId?: string;
  property?: LineRefProperty;
}

export interface FormulaMenuGroup {
  key: string;
  label: string;
  count?: number;
}

export interface FormulaMenuModel {
  key: string;
  mode: 'book' | 'line' | 'property';
  query: string;
  queryEmpty: boolean;
  items: FormulaMenuItem[];
  groups: FormulaMenuGroup[];
}

export type FormulaBindings = Readonly<Record<string, string>>;

export interface PendingFormulaBase {
  base: string;
  lineId: string;
}

export function buildFormulaCompletionContext(project: Project | null): FormulaCompletionContext {
  if (!project) return { targets: [], labels: {}, book: [], knownLineIds: new Set() };
  const model = computeBudget(project);
  const version = model?.version || (project.budget ? activeBudgetVersion(project.budget) : undefined);
  const accountFor = new Map((project.budget?.accounts || []).map(account => [
    account.id, { number: account.number, name: account.name },
  ]));
  const computedById = new Map(model ? flatBudgetLines(model).map(item => [item.line.id, item]) : []);
  const lines = version?.lines || [];
  const targets = buildFormulaLineRefTargets(lines, accountFor, line => {
    const computed = computedById.get(line.id);
    if (!computed) return undefined;
    return { qty: computed.qty, rate: computed.rateCents / 100, mult: computed.multiplier, total: computed.localBaseCents / 100 };
  });
  const labels = buildFormulaLineRefLabels(targets);
  const quantities = computeScheduleQuantities(project);
  const system = computeSystemGlobals(project, quantities);
  const book = buildFormulaBook({
    system,
    globals: project.budget?.globals || [],
    units: project.budget?.units || [],
  });
  return { targets, labels, book, knownLineIds: new Set(lines.map(line => line.id)) };
}

export interface FormulaTextParts {
  command?: string;
  leadingEquals?: boolean;
  expression: string;
  bodyStart: number;
}

export function splitFormulaText(text: string): FormulaTextParts {
  const source = String(text ?? '');
  const eq = /^\s*=/.exec(source);
  if (eq) return { leadingEquals: true, expression: source.slice(eq[0].length).trimStart(), bodyStart: eq[0].length };
  const command = /^\s*(evaluate|calculate|calc|compute|work out)\b\s*/i.exec(source);
  if (command) {
    return { command: command[1], expression: source.slice(command[0].length), bodyStart: command[0].length };
  }
  return { expression: source, bodyStart: 0 };
}

function looksFormulaLike(expression: string): boolean {
  const t = expression.trim();
  if (!t) return false;
  if (/^[=@(]/.test(t) || /^\d/.test(t)) return true;
  if (/^[A-Za-z_][A-Za-z0-9_]*\s*\(/.test(t)) return true;
  if (/^[A-Z][A-Z0-9_]*\b/.test(t)) return true;
  if (/^[A-Za-z_][A-Za-z0-9_]*(?:\s*[+\-*/×÷^]\s*|\s+(?:times|plus|minus|divided\s+by|over)\s+).+/.test(t)) return true;
  return false;
}

/** Explicit formula expression (leading `=`, evaluate/calculate command with
 * formula-like body, standalone `@line.Property` expression) or manual mode. */
export function isFormulaComposerText(text: string, formulaMode = false): boolean {
  if (formulaMode) return true;
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('=')) return true;
  const raw = String(text ?? '');
  const command = /^(?:evaluate|calculate|calc|compute|work out)\b\s*(.*)$/i.exec(trimmed);
  if (command) {
    if (!command[1].trim()) return /\s$/.test(raw);
    return looksFormulaLike(command[1]);
  }
  if (/\?$/.test(trimmed)) return false;
  const body = trimmed.replace(/[?!.]+$/g, '').trim();
  if (/\b(?:what|which|who|when|where|why|how|show|tell|list|is|are|does|do|can|please|with|without|has|have|that|whether|find|give|read|check|compare|between)\b/i.test(body)) return false;
  return /@[^@\n]+\.(?:Qty|Rate|Mult|Total)\b/i.test(body);
}

function baseOwnersFor(
  ctx: FormulaCompletionContext,
  bindings: FormulaBindings,
  pendingBase: PendingFormulaBase | null,
): Record<string, string> {
  const owners = formulaLineRefBaseBindings(bindings);
  if (pendingBase && !(pendingBase.base in owners)) owners[pendingBase.base] = pendingBase.lineId;
  for (const target of ctx.targets) {
    const base = formulaLineRefBaseToken(target.id, ctx.targets, ctx.labels, bindings);
    if (!(base in owners)) owners[base] = target.id;
    const canonical = `@${target.id}`;
    if (!(canonical in owners)) owners[canonical] = target.id;
  }
  // Unique plain `@<label>` bases for manually typed references.
  for (const target of ctx.targets) {
    const base = `@${(ctx.labels[target.id] || target.description || target.id).trim()}`;
    if (!(base in owners) && ctx.targets.filter(item => `@${(ctx.labels[item.id] || item.description || item.id).trim()}` === base).length === 1) {
      owners[base] = target.id;
    }
  }
  return owners;
}

export function formulaBaseOwners(
  ctx: FormulaCompletionContext,
  bindings: FormulaBindings,
  pendingBase: PendingFormulaBase | null = null,
): Record<string, string> {
  return baseOwnersFor(ctx, bindings, pendingBase);
}

export function formulaRangesFor(
  text: string,
  ctx: FormulaCompletionContext,
  bindings: FormulaBindings,
  pendingBase: PendingFormulaBase | null = null,
): FormulaRefRange[] {
  return formulaRefRanges(text, baseOwnersFor(ctx, bindings, pendingBase));
}

function lineGroupLabel(entry: FormulaBookEntry): string {
  return entry.account || formulaBookKindLabel('line');
}

function itemForBook(entry: FormulaBookEntry, group: string): FormulaMenuItem {
  const isLine = entry.kind === 'line';
  const detail = isLine
    ? (entry.detail || '')
    : entry.value === undefined
      ? formulaBookKindLabel(entry.kind)
      : `= ${entry.value}`;
  return {
    id: `${entry.kind}:${entry.key}:${entry.lineId || ''}`,
    label: isLine || entry.kind === 'unit' ? entry.label : entry.key + (entry.kind === 'function' ? '(' : ''),
    ...(detail ? { detail } : {}),
    group,
    kind: isLine ? 'line' : 'book',
    entry,
    ...(isLine && entry.lineId ? { lineId: entry.lineId } : {}),
  };
}

function lineItems(entries: FormulaBookEntry[]): FormulaMenuItem[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    const key = entry.label.trim().toLowerCase();
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return entries.slice(0, 40).map(entry => {
    const item = itemForBook(entry, lineGroupLabel(entry));
    if ((counts.get(entry.label.trim().toLowerCase()) || 0) > 1 && entry.lineId) {
      item.label = `${item.label} (${entry.lineId})`;
    }
    return item;
  });
}

function compactBook(entries: FormulaBookEntry[], query: string): FormulaMenuItem[] {
  const lower = query.toLowerCase();
  const ordered = query
    ? [
        ...entries.filter(entry => entry.key.toLowerCase().startsWith(lower) || entry.label.toLowerCase().startsWith(lower)),
        ...entries.filter(entry => !(entry.key.toLowerCase().startsWith(lower) || entry.label.toLowerCase().startsWith(lower))),
      ]
    : entries;
  const items = ordered.slice(0, 40).map(entry => itemForBook(
    entry,
    entry.kind === 'line' ? lineGroupLabel(entry) : formulaBookKindLabel(entry.kind),
  ));
  const lineLabels = new Map<string, number>();
  for (const item of items) if (item.kind === 'line') lineLabels.set(item.label.toLowerCase(), (lineLabels.get(item.label.toLowerCase()) || 0) + 1);
  for (const item of items) {
    if (item.kind === 'line' && item.lineId && (lineLabels.get(item.label.toLowerCase()) || 0) > 1) {
      item.label = `${item.label} (${item.lineId})`;
    }
  }
  return items;
}

function groupsFor(items: FormulaMenuItem[]): FormulaMenuGroup[] {
  const map = new Map<string, FormulaMenuGroup>();
  for (const item of items) {
    const existing = map.get(item.group);
    if (existing) existing.count = (existing.count || 0) + 1;
    else map.set(item.group, { key: item.group, label: item.group, count: 1 });
  }
  return [...map.values()];
}

export function buildFormulaMenuModel(args: {
  text: string;
  caret: number;
  context: FormulaCompletionContext;
  bindings?: FormulaBindings;
  pendingBase?: PendingFormulaBase | null;
}): FormulaMenuModel | null {
  const { text, caret, context } = args;
  const bindings = args.bindings || {};
  const pendingBase = args.pendingBase || null;
  const source = String(text ?? '');
  const pos = Math.max(0, Math.min(caret, source.length));
  const parts = splitFormulaText(source);

  // Stage 2: `.Property` after a bound/known line token.
  const propertyRange = formulaLinePropertyQueryAt(source, pos);
  if (propertyRange) {
    const owners = baseOwnersFor(context, bindings, pendingBase);
    const ownerId = owners[propertyRange.base];
    if (ownerId) {
      const target = context.targets.find(item => item.id === ownerId);
      const choices = formulaLinePropertySuggestions(propertyRange.query, target);
      const propertyGroup = 'Line properties';
      const items: FormulaMenuItem[] = choices.map(choice => ({
        id: `property:${choice.property}`,
        label: choice.property,
        ...(choice.detail ? { detail: choice.detail } : {}),
        group: propertyGroup,
        kind: 'property',
        property: choice.property,
      }));
      if (!items.length) return null;
      return {
        key: `property:${propertyRange.tokenStart}:${propertyRange.start}:${propertyRange.end}`,
        mode: 'property',
        query: propertyRange.query,
        queryEmpty: propertyRange.query.trim() === '',
        items,
        groups: [],
      };
    }
  }

  // Stage 1: `@...` line query.
  const lineQuery = formulaLineQueryAt(source, pos);
  if (lineQuery) {
    const entries = formulaLineRefSuggestions(context.targets, context.labels, lineQuery.query, { bindings });
    if (!entries.length) return null;
    const items = lineItems(entries);
    return {
      key: `line:${lineQuery.start}:${lineQuery.end}:${lineQuery.query}`,
      mode: 'line',
      query: lineQuery.query,
      queryEmpty: lineQuery.query.trim() === '',
      items,
      groups: groupsFor(items),
    };
  }

  const fragment = formulaFragmentAt(source, pos);
  const body = parts.expression.trim();
  const beforeCaret = source.slice(0, pos);
  const inUnitArg = caretInsideUnitArgument(beforeCaret);
  // Units are only valid as time units with positive hours; outside a unit
  // argument choosing one inserts the required HOURS(...) wrapper.
  const eligibleBook = context.book.filter(entry =>
    entry.kind !== 'unit' || (entry.unitType === 'time' && entry.unitHoursValid === true));
  const entries = inUnitArg ? eligibleBook.filter(entry => entry.kind === 'unit') : eligibleBook;
  const browseAll = body === '' || (inUnitArg && !fragment.fragment);
  if (!browseAll && !fragment.fragment) return null;
  const bookMatches = browseAll ? entries.slice(0, 40) : searchFormulaBook(entries, fragment.fragment);
  if (!browseAll && bookMatches.some(entry => entry.insert === fragment.fragment)) return null;
  const lineMatches = !browseAll && !inUnitArg && fragment.fragment
    ? formulaLineRefSuggestions(context.targets, context.labels, fragment.fragment, { bindings }).slice(0, 20)
    : [];
  const combined = [...bookMatches, ...lineMatches];
  if (combined.length === 0) return null;
  const items = compactBook(combined, browseAll ? '' : fragment.fragment);
  return {
    key: `book:${browseAll ? 'all' : fragment.start}:${byKindQuery(fragment.fragment)}`,
    mode: 'book',
    query: browseAll ? '' : fragment.fragment,
    queryEmpty: browseAll,
    items,
    groups: groupsFor(items),
  };
}

function byKindQuery(query: string): string {
  return query.trim().toLowerCase();
}

export interface FormulaEditResult {
  text: string;
  caret: number;
  bindings: Record<string, string>;
  pendingBase: PendingFormulaBase | null;
}

export function applyFormulaMenuItem(args: {
  text: string;
  caret: number;
  bindings: FormulaBindings;
  pendingBase?: PendingFormulaBase | null;
  context: FormulaCompletionContext;
  item: FormulaMenuItem;
}): FormulaEditResult {
  const { text, caret, context, item } = args;
  const bindings = { ...args.bindings };
  const pendingBase = args.pendingBase || null;
  if (item.kind === 'line' && item.lineId) {
    const range = formulaLineQueryAt(text, caret);
    const baseToken = formulaLineRefBaseToken(item.lineId, context.targets, context.labels, bindings);
    const { next, caret: after } = insertFormulaLineToken(text, caret, `${baseToken}.`, range);
    return { text: next, caret: after, bindings, pendingBase: { base: baseToken, lineId: item.lineId } };
  }
  if (item.kind === 'property' && item.property) {
    const range = formulaLinePropertyQueryAt(text, caret);
    if (!range) return { text, caret, bindings, pendingBase };
    const owners = baseOwnersFor(context, bindings, pendingBase);
    const ownerId = owners[range.base];
    if (!ownerId) return { text, caret, bindings, pendingBase };
    const token = `${range.base}.${item.property}`;
    if (bindings[token] && bindings[token] !== ownerId) return { text, caret, bindings, pendingBase };
    bindings[token] = ownerId;
    const replacement = `.${item.property}`;
    const next = text.slice(0, range.start) + replacement + text.slice(range.end);
    return { text: next, caret: range.start + replacement.length, bindings, pendingBase: null };
  }
  if (item.kind === 'book' && item.entry) {
    const entry = item.entry;
    if (entry.kind === 'unit') {
      const insertText = formulaUnitInsertText(text, caret, entry);
      if (insertText === null) return { text, caret, bindings, pendingBase };
      const inserted = insertFormulaText(text, caret, insertText);
      return { text: inserted.next, caret: inserted.caret, bindings, pendingBase: null };
    }
    const inserted = insertFormulaText(text, caret, entry.insert);
    return { text: inserted.next, caret: inserted.caret, bindings, pendingBase: null };
  }
  return { text, caret, bindings, pendingBase };
}

export type FormulaSerializeOutcome =
  | { ok: true; text: string; canonical: string }
  | { ok: false; error: string };

/** Resolve typed/picked line refs and serialize to canonical line IDs for the
 * session. Unknown or ambiguous references are refused with a clear message. */
export function serializeFormulaComposerText(args: {
  text: string;
  bindings: FormulaBindings;
  pendingBase?: PendingFormulaBase | null;
  context: FormulaCompletionContext;
}): FormulaSerializeOutcome {
  const parts = splitFormulaText(args.text);
  const expression = parts.expression.trim().replace(/^=\s*/, '').trim();
  if (!expression || expression === '=') return { ok: false, error: 'Give me a formula expression to evaluate.' };
  for (const [token, lineId] of Object.entries(args.bindings)) {
    if (!args.context.knownLineIds.has(lineId)) {
      return { ok: false, error: `Line reference “${token}” no longer exists in the active budget version — choose the line again.` };
    }
  }
  if (args.pendingBase && !args.context.knownLineIds.has(args.pendingBase.lineId)) {
    return { ok: false, error: `Line reference “${args.pendingBase.base}” no longer exists in the active budget version — choose the line again.` };
  }
  // A missing canonical/id-shaped reference must never fall through to a
  // surviving line whose description happens to equal the dead id.
  const rawRefRe = /@([A-Za-z0-9_-]+)\.(?:Qty|Rate|Mult|Total)\b/gi;
  let rawMatch: RegExpExecArray | null;
  while ((rawMatch = rawRefRe.exec(expression))) {
    const id = rawMatch[1];
    if (isCanonicalBudgetLineId(id) && !args.context.knownLineIds.has(id)) {
      return { ok: false, error: `Budget line reference “${id}” is not in the active budget version — choose the line again.` };
    }
  }
  const typed = resolveTypedFormulaLineRefs(
    expression,
    args.bindings,
    args.context.targets,
    args.context.labels,
    { includeTrailing: true },
  );
  const serialized = serializeFormulaLineDisplay(
    typed.display ?? expression,
    typed.bindings ?? args.bindings,
    args.context.knownLineIds,
    { pendingBaseBinding: args.pendingBase || null },
  );
  if (!('expression' in serialized)) {
    const rawError = 'error' in serialized ? serialized.error : '';
    const error = rawError && !/Choose a line/i.test(rawError)
      ? rawError
      : 'Unresolved line reference — choose a budget line from the suggestions before sending.';
    return { ok: false, error };
  }
  const canonical = serialized.expression;
  const missingIds = new Set<string>();
  const refRe = /@([A-Za-z0-9_-]+)\.(?:Qty|Rate|Mult|Total)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = refRe.exec(canonical))) {
    if (!args.context.knownLineIds.has(match[1])) missingIds.add(match[1]);
  }
  if (missingIds.size) {
    return { ok: false, error: `Budget line reference “${[...missingIds][0]}” is not in the active budget version — choose the line again.` };
  }
  const prefix = parts.leadingEquals ? 'evaluate' : parts.command || 'evaluate';
  return { ok: true, text: `${prefix} ${canonical}`, canonical };
}

/** Drop formula bindings whose exact token is no longer present in the draft. */
export function reconcileFormulaBindings(
  text: string,
  bindings: FormulaBindings,
  pendingBase: PendingFormulaBase | null = null,
): { bindings: Record<string, string>; pendingBase: PendingFormulaBase | null } {
  const source = String(text ?? '');
  const next: Record<string, string> = {};
  for (const [token, lineId] of Object.entries(bindings)) {
    if (source.includes(token)) next[token] = lineId;
  }
  const keepPending = pendingBase && source.includes(`${pendingBase.base}.`) ? pendingBase : null;
  return { bindings: next, pendingBase: keepPending };
}

export { canonicalLineRefProperty };
