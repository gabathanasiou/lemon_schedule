import type { BudgetLine } from '../../types';
import {
  canonicalLineRefProperty, formulaSerializeExpression, LINE_REF_PROPERTIES, linePropertyKey,
  type FormulaLineRefLabelMap, type FormulaLineRefTarget, type FormulaSerializeResult,
  type LinePropertyKey, type LineRefProperty,
} from './formula';
import { formulaFragmentAt, type FormulaBookEntry } from './formulaBook';
import { formatFormulaNumber, type FormulaFieldKey } from './formulaEntry';

/**
 * Pure helpers for the `@` line-reference picker (roadmap 431): caret query
 * detection, display-token insertion, `.Property` completion and line
 * suggestion entries. The evaluator/display/serialize engine stays in
 * `formula.ts`; identity is always a line id, labels are display-only and never
 * parsed for binding.
 */
export interface FormulaLinePickerTarget extends FormulaLineRefTarget {
  /** Current effective values/errors per canonical reference property. */
  qty?: number;
  qtyError?: string;
  rate?: number;
  rateError?: string;
  mult?: number;
  multError?: string;
  total?: number;
  totalError?: string;
}

/** Host-provided line-reference context for a line formula field (Qty, Rate
 *  or Mult). Globals never receive one. */
export interface FormulaLineRefsContext {
  field: FormulaFieldKey;
  /** Every line in the edited budget version (including filtered/hidden rows). */
  targets: readonly FormulaLinePickerTarget[];
  /** Unique human labels from `buildFormulaLineRefLabels` (id → label). */
  labels: Readonly<Record<string, string | undefined>>;
}

export interface FormulaLineQueryRange {
  /** Index of the `@` that opened the query. */
  start: number;
  /** End of the text the selection replaces (includes an existing property token). */
  end: number;
  /** Text typed after `@` (spaces/punctuation included). */
  query: string;
}

/** Active `.Property` completion range at the caret (after a bound line token). */
export interface FormulaLinePropertyQueryRange {
  /** Index of the `@` that opens the reference. */
  tokenStart: number;
  /** Index of the `.` the property selection replaces (includes a prior
   *  property when the user typed `.` again after a complete token). */
  start: number;
  /** End of the property text the selection replaces. */
  end: number;
  /** Display base token before the dot, e.g. `@Director of Photography`. */
  base: string;
  /** Text typed after `.`. */
  query: string;
  /** Canonical property when `query` is already a complete property. */
  property: LineRefProperty | null;
}

export interface FormulaLinePropertyChoice {
  property: LineRefProperty;
  key: LinePropertyKey;
  label: LineRefProperty;
  value?: number;
  error?: string;
  detail?: string;
}

export interface FormulaLineSerializeOptions {
  /** A line chosen in stage 1 whose `.Property` has not been committed to
   *  `bindings` yet (its base token already exists in the draft). */
  pendingBaseBinding?: { base: string; lineId: string } | null;
}

function clampIndex(value: number, length: number): number {
  if (!Number.isFinite(value)) return length;
  return Math.max(0, Math.min(Math.trunc(value), length));
}

function labelOf(
  lineId: string,
  target: FormulaLinePickerTarget | undefined,
  labels: FormulaLineRefLabelMap | undefined,
): string {
  const fromMap = labels
    ? (typeof (labels as ReadonlyMap<string, string>).get === 'function'
      ? (labels as ReadonlyMap<string, string>).get(lineId)
      : (labels as Readonly<Record<string, string | undefined>>)[lineId])
    : undefined;
  if (fromMap && fromMap.trim()) return fromMap.trim();
  const description = target?.description?.trim();
  return description || 'Untitled line';
}

/** Disambiguated display base `@<label>` for a line id against existing
 *  property bindings (same label suffix across all four properties). */
function uniqueBaseForId(
  lineId: string,
  label: string,
  bindings?: Readonly<Record<string, string>>,
): string {
  const conflicts = (baseLabel: string) => !!bindings && LINE_REF_PROPERTIES.some(property => {
    const token = `@${baseLabel}.${property}`;
    return !!bindings[token] && bindings[token] !== lineId;
  });
  let baseLabel = label;
  let n = 2;
  while (conflicts(baseLabel)) {
    baseLabel = `${label} (${n})`;
    n++;
  }
  return `@${baseLabel}`;
}

/** Friendly base token `@<label>` (stage 1 inserts it with a trailing `.`). */
export function formulaLineRefBaseToken(
  lineId: string,
  targets: readonly FormulaLinePickerTarget[],
  labels: Readonly<Record<string, string | undefined>>,
  bindings?: Readonly<Record<string, string>>,
): string {
  const target = targets.find(item => item.id === lineId);
  return uniqueBaseForId(lineId, labelOf(lineId, target, labels), bindings);
}

/** Full display token `@<label>.<Property>` for a target. */
export function formulaLineRefToken(
  target: FormulaLinePickerTarget,
  labels: Readonly<Record<string, string | undefined>>,
  property: LineRefProperty = 'Qty',
  bindings?: Readonly<Record<string, string>>,
): string {
  const base = uniqueBaseForId(target.id, labelOf(target.id, target, labels), bindings);
  return `${base}.${property}`;
}

/** Full display token for a known line id. */
export function formulaLineRefTokenForId(
  lineId: string,
  targets: readonly FormulaLinePickerTarget[],
  labels: Readonly<Record<string, string | undefined>>,
  property: LineRefProperty = 'Qty',
  bindings?: Readonly<Record<string, string>>,
): string {
  const base = formulaLineRefBaseToken(lineId, targets, labels, bindings);
  return `${base}.${property}`;
}

const CANONICAL_PROPERTY_TOKEN = /\.(?:Qty|Rate|Mult|Total)(?![A-Za-z0-9_])/i;

/**
 * Active `@...` line query at the caret. Spaces, punctuation and account text
 * are part of the query. A completed `.<Property>` token ends the query;
 * editing inside an existing token includes its trailing `.Property` in the
 * replacement range so a line pick swaps the whole reference.
 */
export function formulaLineQueryAt(text: string, caret: number): FormulaLineQueryRange | null {
  const source = String(text ?? '');
  const pos = clampIndex(caret, source.length);
  const before = source.slice(0, pos);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  const query = before.slice(at + 1);
  if (query.includes('@') || query.includes('\n')) return null;
  if (CANONICAL_PROPERTY_TOKEN.test(query)) return null;
  // Editing the `.q…`/`.r…` property suffix of an existing token is stage 2,
  // not a line-label query.
  const suffixField = /\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(query)?.[1];
  if (suffixField && LINE_REF_PROPERTIES.some(property => property.toLowerCase().startsWith(suffixField.toLowerCase()))) {
    return null;
  }
  let end = pos;
  const after = source.slice(pos);
  const suffix = /^[^@\n]*?\.(?:Qty|Rate|Mult|Total)(?![A-Za-z0-9_])/i.exec(after);
  if (suffix) end = pos + suffix[0].length;
  return { start: at, end, query };
}

/**
 * Active `.Property` completion at the caret. Detects a trailing dot segment
 * after the last `@`, including a repeated dot after a complete token
 * (`@Label.Qty.` replaces the prior property on pick). The caller confirms the
 * `base` is a bound/known line token; this helper stays purely lexical.
 */
export function formulaLinePropertyQueryAt(text: string, caret: number): FormulaLinePropertyQueryRange | null {
  const source = String(text ?? '');
  const pos = clampIndex(caret, source.length);
  const before = source.slice(0, pos);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  const afterAt = before.slice(at + 1);
  if (afterAt.includes('\n') || !afterAt.includes('.')) return null;
  const dot = afterAt.lastIndexOf('.');
  const query = afterAt.slice(dot + 1);
  if (query !== '' && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(query)) return null;
  let base = `@${afterAt.slice(0, dot)}`;
  if (base === '@') return null;
  let start = at + 1 + dot;
  // `@Label.Qty.` / `@Label.Qty.R`: a property was already complete; re-pick
  // replaces from the prior dot so no `.Qty.Rate` double token is produced.
  const priorDot = afterAt.slice(0, dot).lastIndexOf('.');
  if (priorDot >= 0) {
    const priorProperty = afterAt.slice(priorDot + 1, dot);
    if (canonicalLineRefProperty(priorProperty)) {
      base = `@${afterAt.slice(0, priorDot)}`;
      start = at + 1 + priorDot;
    }
  }
  let end = pos;
  const rest = /^[A-Za-z0-9_]*/.exec(source.slice(pos));
  if (rest) end += rest[0].length;
  return {
    tokenStart: at,
    start,
    end,
    base,
    query,
    property: canonicalLineRefProperty(query),
  };
}

/** Property suggestions for stage 2 (`q/r/m/t` filter; Qty first for empty). */
export function formulaLinePropertySuggestions(
  query = '',
  target?: FormulaLinePickerTarget,
): FormulaLinePropertyChoice[] {
  const needle = query.trim().toLowerCase();
  return LINE_REF_PROPERTIES
    .filter(property => !needle || property.toLowerCase().startsWith(needle))
    .map(property => {
      const { value, error } = formulaLinePropertyValue(target, property);
      const detail = value !== undefined
        ? `= ${formatFormulaNumber(value)}`
        : error || undefined;
      return {
        property,
        key: linePropertyKey(property),
        label: property,
        ...(value !== undefined ? { value } : {}),
        ...(error ? { error } : {}),
        ...(detail ? { detail } : {}),
      };
    });
}

export function formulaLinePropertyValue(
  target: FormulaLinePickerTarget | undefined,
  property: LineRefProperty,
): { value?: number; error?: string } {
  if (!target) return {};
  const key = linePropertyKey(property);
  const raw = key === 'qty'
    ? target.qty
    : key === 'rate'
      ? target.rate
      : key === 'mult'
        ? target.mult
        : target.total;
  const error = key === 'qty'
    ? target.qtyError
    : key === 'rate'
      ? target.rateError
      : key === 'mult'
        ? target.multError
        : target.totalError;
  return {
    ...(typeof raw === 'number' && Number.isFinite(raw) ? { value: raw } : {}),
    ...(error ? { error } : {}),
  };
}

/**
 * Insert a token at the caret. With a `range` (from `formulaLineQueryAt` /
 * `formulaLinePropertyQueryAt`) it replaces the whole reference/query;
 * otherwise it replaces the identifier fragment under the caret.
 */
export function insertFormulaLineToken(
  text: string,
  caret: number,
  token: string,
  range?: Pick<FormulaLineQueryRange, 'start' | 'end'> | null,
): { next: string; caret: number } {
  const source = String(text ?? '');
  const pos = clampIndex(caret, source.length);
  let start = pos;
  let end = pos;
  if (range) {
    start = clampIndex(range.start, source.length);
    end = Math.max(start, clampIndex(range.end, source.length));
  } else {
    const { start: fragmentStart } = formulaFragmentAt(source, pos);
    start = fragmentStart;
  }
  const next = source.slice(0, start) + token + source.slice(end);
  return { next, caret: start + token.length };
}

/** Base token → line id map derived from complete property bindings. */
export function formulaLineRefBaseBindings(
  bindings: Readonly<Record<string, string>>,
): Record<string, string> {
  const bases: Record<string, string> = {};
  for (const [token, id] of Object.entries(bindings)) {
    if (!token.startsWith('@')) continue;
    const match = /^(.*)\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(token);
    if (!match) continue;
    if (!canonicalLineRefProperty(match[2])) continue;
    if (!(match[1] in bases)) bases[match[1]] = id;
  }
  return bases;
}

/** Add bindings for manually typed canonical `@<knownLineId>.<Property>`
 *  tokens. Only ids present in `knownLineIds` are accepted; existing display
 *  bindings win (never silently rebind a label token). */
export function bindFormulaLineRefsForDraft(
  display: string,
  bindings: Readonly<Record<string, string>>,
  knownLineIds: Iterable<string>,
): Record<string, string> {
  const next: Record<string, string> = { ...bindings };
  const known = knownLineIds instanceof Set ? knownLineIds as ReadonlySet<string> : new Set(knownLineIds);
  const text = String(display ?? '');
  const re = /@([A-Za-z0-9_-]+)\.([A-Za-z_][A-Za-z0-9_]*)(?![A-Za-z0-9_])/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text))) {
    if (!canonicalLineRefProperty(match[2])) continue;
    const id = match[1];
    if (!known.has(id)) continue;
    const token = match[0];
    if (!Object.prototype.hasOwnProperty.call(next, token)) next[token] = id;
  }
  return next;
}

/**
 * Serialize a display draft to canonical `@<lineId>.<Property>` syntax.
 * Accepts manual canonical refs to known line ids, bound display tokens, and
 * property edits/re-picks on an existing bound base. Incomplete (`@Label.`) and
 * unknown (`@Label.Foo`) properties return clear errors and never silently add
 * `.Qty`.
 */
export function serializeFormulaLineDisplay(
  display: string,
  bindings: Readonly<Record<string, string>>,
  knownLineIds: Iterable<string>,
  options: FormulaLineSerializeOptions = {},
): FormulaSerializeResult {
  const text = String(display ?? '');
  const known = knownLineIds instanceof Set ? knownLineIds as ReadonlySet<string> : new Set(knownLineIds);
  const merged = bindFormulaLineRefsForDraft(text, bindings, known);
  const baseOwners = formulaLineRefBaseBindings(bindings);
  if (options.pendingBaseBinding) {
    const { base, lineId } = options.pendingBaseBinding;
    if (base && !(base in baseOwners)) baseOwners[base] = lineId;
  }
  for (const id of known) {
    const base = `@${id}`;
    if (!(base in baseOwners)) baseOwners[base] = id;
  }
  const bases = Object.keys(baseOwners).sort((a, b) => b.length - a.length);
  for (let i = 0; i < text.length;) {
    if (text[i] !== '@') { i++; continue; }
    const base = bases.find(candidate => text.startsWith(candidate, i));
    if (!base) { i++; continue; }
    const afterBase = text.slice(i + base.length);
    if (!afterBase.startsWith('.')) { i++; continue; }
    const propMatch = /^\.([A-Za-z_][A-Za-z0-9_]*)?/.exec(afterBase);
    const propText = propMatch?.[1] ?? '';
    if (!propText) {
      return { ok: false, error: 'Choose a property (.Qty, .Rate, .Mult or .Total).' };
    }
    const property = canonicalLineRefProperty(propText);
    if (!property) {
      return {
        ok: false,
        error: `Unknown line property .${propText} — use Qty, Rate, Mult or Total (#REF!).`,
      };
    }
    const matchedLength = 1 + propText.length;
    const afterProperty = afterBase.slice(matchedLength);
    if (afterProperty.startsWith('.')) {
      return { ok: false, error: 'Choose a property (.Qty, .Rate, .Mult or .Total).' };
    }
    const token = `${base}.${propText}`;
    if (!Object.prototype.hasOwnProperty.call(merged, token)) {
      merged[token] = baseOwners[base];
    }
    i += base.length + matchedLength;
  }
  return formulaSerializeExpression(text, merged);
}

export interface TypedFormulaLineRefOptions {
  /** Also resolve a complete reference at the very end of the text (valid
   *  commit / preview); when false, a following delimiter is required. */
  includeTrailing?: boolean;
  /** Caret position to map through canonical display replacements. */
  caret?: number;
}

export interface TypedFormulaLineRefResult {
  display: string;
  bindings: Record<string, string>;
  changed: boolean;
  caret: number;
}

/**
 * Auto-tokenise manually typed `@<label>.<Property>` references (RM-433) once
 * the complete property is unambiguous and followed by a delimiter or a valid
 * commit. The label must match one target exactly (case-insensitive) — never a
 * label fragment, edited/unknown property, partial typing or an already-bound
 * base. Operators and whitespace stay byte-for-byte intact; the display label
 * is canonicalised to the target's current label and the binding maps the
 * display token to its stable line id for canonical storage.
 */
export function resolveTypedFormulaLineRefs(
  display: string,
  bindings: Readonly<Record<string, string>>,
  targets: readonly FormulaLinePickerTarget[],
  labels: Readonly<Record<string, string | undefined>>,
  options: TypedFormulaLineRefOptions = {},
): TypedFormulaLineRefResult {
  const text = String(display ?? '');
  const caretStart = Math.max(0, Math.min(Math.trunc(options.caret ?? text.length), text.length));
  if (!text.includes('@')) {
    return { display: text, bindings: { ...bindings }, changed: false, caret: caretStart };
  }
  const baseGroups = new Map<string, { base: string; ids: Set<string> }>();
  for (const target of targets) {
    if (!target.id) continue;
    const base = formulaLineRefBaseToken(target.id, targets, labels, bindings);
    if (!base.startsWith('@') || base.length <= 1) continue;
    const key = base.toLowerCase();
    const existing = baseGroups.get(key);
    if (existing) existing.ids.add(target.id);
    else baseGroups.set(key, { base, ids: new Set([target.id]) });
  }
  const candidates = [...baseGroups.values()]
    .filter(group => group.ids.size === 1)
    .map(group => ({ base: group.base, lower: group.base.toLowerCase(), lineId: [...group.ids][0] }))
    .sort((a, b) => b.base.length - a.base.length);
  if (candidates.length === 0) {
    return { display: text, bindings: { ...bindings }, changed: false, caret: caretStart };
  }
  const existingBaseOwners = new Map<string, string>();
  for (const [token, id] of Object.entries(bindings)) {
    if (!token.startsWith('@')) continue;
    const match = /^(.*)\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(token);
    if (match && canonicalLineRefProperty(match[2])) existingBaseOwners.set(match[1].toLowerCase(), id);
  }
  const knownIds = new Set(targets.map(target => target.id));
  const knownIdsLower = new Set(targets.map(target => target.id.toLowerCase()));
  let nextBindings = bindings;
  let changed = false;
  let caret = caretStart;
  let out = '';
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '@') { out += text[i]; i++; continue; }
    const previous = i > 0 ? text[i - 1] : '';
    if (previous && /[A-Za-z0-9_@.]/.test(previous)) { out += text[i]; i++; continue; }
    let match: { base: string; lower: string; lineId: string } | null = null;
    for (const candidate of candidates) {
      if (text.slice(i, i + candidate.base.length).toLowerCase() !== candidate.lower) continue;
      if (text[i + candidate.base.length] !== '.') continue;
      match = candidate;
      break;
    }
    if (!match) { out += text[i]; i++; continue; }
    const afterBase = text.slice(i + match.base.length);
    if (!afterBase.startsWith('.')) { out += text[i]; i++; continue; }
    const propMatch = /^\.([A-Za-z_][A-Za-z0-9_]*)(?![A-Za-z0-9_])/.exec(afterBase);
    const property = propMatch ? canonicalLineRefProperty(propMatch[1]) : null;
    if (!propMatch || !property) { out += text[i]; i++; continue; }
    const tokenEnd = i + match.base.length + propMatch[0].length;
    const nextChar = text[tokenEnd];
    const delimiterAfter = nextChar !== undefined && /[^A-Za-z0-9_@.]/.test(nextChar);
    const allowed = delimiterAfter || (nextChar === undefined && options.includeTrailing === true);
    if (!allowed) { out += text[i]; i++; continue; }
    const typedBaseRaw = text.slice(i + 1, i + match.base.length);
    // A typed raw canonical line id wins over a label match for another line.
    if (knownIds.has(typedBaseRaw) || knownIdsLower.has(typedBaseRaw.toLowerCase())) {
      out += text[i];
      i++;
      continue;
    }
    const existingOwner = existingBaseOwners.get(match.lower);
    const canonicalToken = `${match.base}.${property}`;
    const boundOwner = Object.prototype.hasOwnProperty.call(nextBindings, canonicalToken)
      ? nextBindings[canonicalToken]
      : existingOwner;
    if (boundOwner !== undefined && boundOwner !== match.lineId) { out += text[i]; i++; continue; }
    if (nextBindings[canonicalToken] !== match.lineId) {
      nextBindings = { ...nextBindings, [canonicalToken]: match.lineId };
      changed = true;
    }
    const replacement = canonicalToken;
    if (replacement !== text.slice(i, tokenEnd)) {
      changed = true;
      const delta = replacement.length - (tokenEnd - i);
      if (caret >= tokenEnd) caret += delta;
      else if (caret > i) caret = i + Math.max(0, Math.min(caret - i, replacement.length));
    }
    out += replacement;
    i = tokenEnd;
  }
  return { display: out, bindings: changed ? nextBindings : { ...bindings }, changed, caret };
}

function formatLineDetail(target: FormulaLinePickerTarget): { detail: string; account?: string } {
  const parts: string[] = [];
  const accountParts = [target.accountNumber?.trim(), target.accountName?.trim()].filter(Boolean) as string[];
  const account = accountParts.length > 0 ? accountParts.join(' · ') : undefined;
  if (account) parts.push(account);
  if (typeof target.qty === 'number' && Number.isFinite(target.qty)) {
    parts.push(`Qty ${formatFormulaNumber(target.qty)}`);
  } else if (target.qtyError) {
    parts.push(`Qty ${target.qtyError}`);
  }
  return { detail: parts.length > 0 ? parts.join(' · ') : 'Qty reference', ...(account ? { account } : {}) };
}

function lineEntryMatches(entry: FormulaBookEntry, target: FormulaLinePickerTarget, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    entry.key,
    entry.label,
    entry.detail,
    entry.account || '',
    entry.lineId || '',
    typeof entry.qty === 'number' ? String(entry.qty) : '',
    target.description || '',
    target.accountNumber || '',
    target.accountName || '',
    'qty',
    'line',
  ].join(' ').toLowerCase();
  if (haystack.includes(q)) return true;
  // Whitespace/comma-separated terms AND-match at any position, so
  // "2101 Camera" and "Camera (2101)" both find the right line.
  const terms = q
    .split(/[\s,]+/)
    .map(term => term.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);
  return terms.length > 0 && terms.every(term => haystack.includes(term));
}

/**
 * Line entries for the stage-1 `@` picker. Each entry is a `kind: 'line'`
 * FormulaBookEntry with `lineId`/`account`/`qty` metadata and a friendly
 * `@<label>.` stage-1 insert token (property is chosen in stage 2). Every
 * target is listed regardless of filters; `query` matches description,
 * account number/name, line id and current quantity.
 */
export function formulaLineRefSuggestions(
  targets: readonly FormulaLinePickerTarget[],
  labels: Readonly<Record<string, string | undefined>>,
  query = '',
  options: { bindings?: Readonly<Record<string, string>> } = {},
): FormulaBookEntry[] {
  const usedKeys = new Set<string>();
  const out: FormulaBookEntry[] = [];
  const entriesById = new Map<string, FormulaBookEntry>();
  for (const target of targets) {
    if (entriesById.has(target.id)) continue;
    const label = labelOf(target.id, target, labels);
    let key = label;
    let n = 2;
    while (usedKeys.has(key.toLowerCase())) {
      key = `${label} (${n})`;
      n++;
    }
    usedKeys.add(key.toLowerCase());
    const { detail, account } = formatLineDetail(target);
    const qty = typeof target.qty === 'number' && Number.isFinite(target.qty) ? target.qty : undefined;
    const base = uniqueBaseForId(target.id, label, options.bindings);
    const entry: FormulaBookEntry = {
      key,
      kind: 'line',
      label: key,
      detail,
      insert: `${base}.`,
      lineId: target.id,
      ...(account ? { account } : {}),
      ...(qty !== undefined ? { qty } : {}),
    };
    entriesById.set(target.id, entry);
    if (lineEntryMatches(entry, target, query)) out.push(entry);
  }
  return out;
}

/** Stable account-group key for a line entry (account number · name). */
export function formulaLineAccountGroupKey(account: string | undefined): string {
  return `line-account:${account?.trim() || '__none__'}`;
}

/** Visible account group header label; lines without an account stay grouped. */
export function formulaLineAccountGroupLabel(account: string | undefined): string {
  return account?.trim() || 'No account';
}

export interface FormulaLineRefAccountGroup {
  key: string;
  label: string;
  entries: FormulaBookEntry[];
}

/** Group line entries by their account context (first appearance order) for
 *  the categorized picker; non-line entries are ignored and each line appears
 *  exactly once even when the caller passed a filtered list. */
export function formulaLineRefAccountGroups(
  entries: readonly FormulaBookEntry[],
): FormulaLineRefAccountGroup[] {
  const map = new Map<string, FormulaLineRefAccountGroup>();
  const seenLineIds = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== 'line') continue;
    const identity = entry.lineId || entry.key;
    if (seenLineIds.has(identity)) continue;
    seenLineIds.add(identity);
    const key = formulaLineAccountGroupKey(entry.account);
    let group = map.get(key);
    if (!group) {
      group = { key, label: formulaLineAccountGroupLabel(entry.account), entries: [] };
      map.set(key, group);
    }
    group.entries.push(entry);
  }
  return [...map.values()];
}

/** Compact row metadata for the account-grouped picker (the group header
 *  already carries the account): `Qty 20` / `Qty #REF!`, or empty when absent. */
export function formulaLineRefEntryMeta(entry: FormulaBookEntry): string {
  const account = entry.account?.trim();
  let detail = entry.detail.trim();
  if (account && detail.startsWith(account)) {
    detail = detail.slice(account.length).replace(/^\s*[·-]\s*/, '').trim();
  }
  if (!detail || detail === 'Qty reference') return '';
  return detail;
}

export interface FormulaLineRefAccountInfo {
  number?: string;
  name?: string;
}

export interface FormulaLineRefPropertyInfo {
  qty?: number;
  rate?: number;
  mult?: number;
  total?: number;
  errors?: Partial<Record<LinePropertyKey, string>>;
  /** Legacy single error (applies to qty when `errors.qty` is absent). */
  error?: string;
  qtyError?: string;
  rateError?: string;
  multError?: string;
  totalError?: string;
}

type FormulaLineValueInfo = number | FormulaLineRefPropertyInfo;

/** Build picker targets from the version's lines + account lookup (+ optional
 *  per-line effective values/errors map or callback). A bare number keeps the
 *  legacy Qty-only shape. Pair with `buildFormulaLineRefLabels` from
 *  `formula.ts` for the unique labels map. */
export function buildFormulaLineRefTargets(
  lines: readonly Pick<BudgetLine, 'id' | 'description' | 'accountId'>[],
  accountFor: ReadonlyMap<string, FormulaLineRefAccountInfo> | ((accountId: string) => FormulaLineRefAccountInfo | undefined),
  valueFor?: ReadonlyMap<string, FormulaLineValueInfo> | ((line: Pick<BudgetLine, 'id'>) => FormulaLineValueInfo | undefined),
): FormulaLinePickerTarget[] {
  const accountOf = (accountId: string): FormulaLineRefAccountInfo | undefined =>
    typeof accountFor === 'function' ? accountFor(accountId) : accountFor.get(accountId);
  const infoOf = (line: Pick<BudgetLine, 'id'>): FormulaLineValueInfo | undefined => {
    if (!valueFor) return undefined;
    return typeof valueFor === 'function' ? valueFor(line) : valueFor.get(line.id);
  };
  const finite = (value: number | undefined): number | undefined =>
    typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  return lines.map(line => {
    const account = accountOf(line.accountId);
    const info = infoOf(line);
    const values = typeof info === 'number'
      ? { qty: info }
      : info
        ? {
          qty: info.qty,
          rate: info.rate,
          mult: info.mult,
          total: info.total,
          qtyError: info.errors?.qty ?? info.qtyError ?? info.error,
          rateError: info.errors?.rate ?? info.rateError,
          multError: info.errors?.mult ?? info.multError,
          totalError: info.errors?.total ?? info.totalError,
        }
        : {};
    const qty = finite(values.qty);
    const rate = finite(values.rate);
    const mult = finite(values.mult);
    const total = finite(values.total);
    return {
      id: line.id,
      description: line.description,
      ...(account?.number ? { accountNumber: account.number } : {}),
      ...(account?.name ? { accountName: account.name } : {}),
      ...(qty !== undefined ? { qty } : {}),
      ...(values.qtyError ? { qtyError: values.qtyError } : {}),
      ...(rate !== undefined ? { rate } : {}),
      ...(values.rateError ? { rateError: values.rateError } : {}),
      ...(mult !== undefined ? { mult } : {}),
      ...(values.multError ? { multError: values.multError } : {}),
      ...(total !== undefined ? { total } : {}),
      ...(values.totalError ? { totalError: values.totalError } : {}),
    };
  });
}
