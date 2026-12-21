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
  buildFormulaBook, formulaBookKindLabel, formulaFragmentAt, insertFormulaText, searchFormulaBook,
  type FormulaBookEntry, type FormulaBookKind,
} from '../../budget/formulaBook';
import { formulaRefRanges, type FormulaRefRange } from '../../budget/formulaRefEditing';
import { computeScheduleQuantities, computeSystemGlobals } from '../../budget/scheduleSync';
import { activeBudgetVersion } from '../../budget/model';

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

/** Explicit formula expression (leading `=`, evaluate/calculate command,
 * existing `@line.Property` syntax) or the manual Formula mode. */
export function isFormulaComposerText(text: string, formulaMode = false): boolean {
  if (formulaMode) return true;
  const trimmed = String(text ?? '').trimStart();
  if (!trimmed) return false;
  if (trimmed.startsWith('=')) return true;
  if (/^(?:evaluate|calculate|calc|compute|work out)\b/i.test(trimmed)) return true;
  return /@[^@\n]+\.(?:Qty|Rate|Mult|Total)\b/i.test(trimmed);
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
    label: isLine ? entry.label : entry.key + (entry.kind === 'function' ? '(' : ''),
    ...(detail ? { detail } : {}),
    group,
    kind: isLine ? 'line' : 'book',
    entry,
    ...(isLine && entry.lineId ? { lineId: entry.lineId } : {}),
  };
}

function compactBook(entries: FormulaBookEntry[], query: string): FormulaMenuItem[] {
  const lower = query.toLowerCase();
  const ordered = query
    ? [
        ...entries.filter(entry => entry.key.toLowerCase().startsWith(lower) || entry.label.toLowerCase().startsWith(lower)),
        ...entries.filter(entry => !(entry.key.toLowerCase().startsWith(lower) || entry.label.toLowerCase().startsWith(lower))),
      ]
    : entries;
  return ordered.slice(0, 40).map(entry => itemForBook(
    entry,
    entry.kind === 'line' ? lineGroupLabel(entry) : formulaBookKindLabel(entry.kind),
  ));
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
    const items = entries.slice(0, 40).map(entry => itemForBook(entry, lineGroupLabel(entry)));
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
  const browseAll = body === '';
  if (!browseAll && !fragment.fragment) return null;
  const entries = context.book;
  const bookMatches = browseAll ? entries.slice(0, 40) : searchFormulaBook(entries, fragment.fragment);
  if (!browseAll && bookMatches.some(entry => entry.insert === fragment.fragment)) return null;
  const lineMatches = !browseAll && fragment.fragment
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
    if (entry.kind === 'unit' && entry.unitType !== 'time') return { text, caret, bindings, pendingBase };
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
  const prefix = parts.leadingEquals ? 'evaluate' : parts.command || 'evaluate';
  return { ok: true, text: `${prefix} ${canonical}`, canonical };
}

/** Formula preview/validation text for the composer hint (no session write). */
export function formulaComposerStatus(args: {
  text: string;
  bindings: FormulaBindings;
  pendingBase?: PendingFormulaBase | null;
  context: FormulaCompletionContext;
}): { canonical?: string; error?: string } {
  if (!args.text.trim()) return {};
  const result = serializeFormulaComposerText(args);
  if (!result.ok) {
    // Partial expressions while typing (e.g. trailing operator) are not errors yet.
    if (/[@]/.test(args.text) || /[+\-*/×÷^(]$/.test(args.text.trim())) return { error: 'error' in result ? result.error : 'Unresolved formula reference.' };
    return {};
  }
  return { canonical: result.canonical };
}

export { canonicalLineRefProperty };
