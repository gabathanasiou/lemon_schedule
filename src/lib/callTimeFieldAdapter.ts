/**
 * Pure host adapter for call-time expression fields (RM-479).
 *
 * `TimeField` and its Glide cell wrappers become thin UI shells over the shared
 * kit `FormulaInput` / `FormulaBrowserDialog`; every call-specific rule —
 * readable `[Label]` edit buffers, the `[`/`@` suggestion provider, live
 * preview, token decorations, catalog entries, canonical serialization and
 * commit validation — lives here as pure functions over `lib/callTimes.ts`
 * (the sole engine). No React, no DOM, no new parsing grammar: tokens,
 * resolution, labels and serialization stay owned by `callTimes.ts`, and
 * readable labels are never persisted.
 */
import type {
  FormulaCatalogEntry,
  FormulaPreview,
  FormulaReferenceDecoration,
  FormulaSuggestion,
} from '@gabriel/ui-kit';
import {
  DAY_CALL_TOKEN,
  INVALID_CALL_DRAFT_MESSAGE,
  callRefKey,
  callRefLabel,
  callRefToken,
  findCallRefTokens,
  formatCallExpressionDisplay,
  isCallFormulaExpression,
  isValidTimeExpression,
  resolveCallTimeExpression,
  serializeCallExpressionDisplay,
  type CallRefContext,
  type CallRefOption,
  type CallResolutionIssue,
  type CallTimeRef,
  type ResolvedCallTimeExpression,
} from './callTimes';

export type CallFieldResolveExpression = (raw: string) => ResolvedCallTimeExpression;

/**
 * Structural mirror of the kit `FormulaSuggestionProvider` contract, including
 * the optional menu sizing fields the shared `FormulaInput` passes to
 * `SearchMenu`. Defined locally so the adapter compiles against both published
 * kit typings and unreleased kit props.
 */
export interface CallFieldSuggestionContext {
  draft: string;
  caret: number;
  fragment: { start: number; end: number; text: string };
  empty: boolean;
}

export interface CallFieldSuggestionGroup {
  key: string;
  label: string;
  count?: number;
}

export interface CallFieldSuggestionResult {
  items: readonly FormulaSuggestion[];
  groups?: readonly CallFieldSuggestionGroup[];
  query?: string;
  browseAll?: boolean;
  browseExpanded?: boolean;
  expandableGroups?: boolean;
  groupExpandMode?: 'multiple' | 'single';
  highlightOnOpen?: boolean;
  selectedId?: string;
  key?: string;
  panelWidth?: number | string;
  maxMenuHeight?: number;
}

export type CallFieldSuggestionProvider = (
  context: CallFieldSuggestionContext,
) => CallFieldSuggestionResult | null;

/** Standard validation message for an unrecognizable call expression. */
export const CALL_FIELD_INVALID_MESSAGE = INVALID_CALL_DRAFT_MESSAGE;

/** Consistent decoration identity/colors for call-reference tokens (both the
 *  readable `[Label]` form and raw `@day` / `@dept:` tokens). The UI can theme
 *  the CSS variables or target the class name in its stylesheet. */
export const CALL_FIELD_TOKEN_CLASS = 'call-ref-token';
export const CALL_FIELD_TOKEN_COLOR = 'var(--ui-accent-soft-text)';
export const CALL_FIELD_TOKEN_BACKGROUND = 'var(--ui-accent-soft-bg)';

/** One suggestion/catalog group for all call references. */
export const CALL_FIELD_GROUP_KEY = 'call-references';
export const CALL_FIELD_GROUP_LABEL = 'Call references';
export const CALL_FIELD_CATALOG_CATEGORY = 'Call references';

const CALL_FIELD_PANEL_WIDTH = 260;
const CALL_FIELD_MAX_MENU_HEIGHT = 220;
const CALL_FIELD_INVALID_FALLBACK = 'Invalid call expression.';
const CALL_FIELD_UNKNOWN_TOKEN_FALLBACK = 'Unknown call reference.';
const CALL_FIELD_UNKNOWN_TOKEN_TITLE = 'Unknown call reference';

// ---------------------------------------------------------------------------
// Display / rest cues
// ---------------------------------------------------------------------------

/** Midnight day-offset cue (`+1d` / `-1d`), blank when zero/undefined. */
export function callFieldDayOffsetText(offset: number | undefined | null): string {
  if (!offset) return '';
  return offset > 0 ? `+${offset}d` : `-${Math.abs(offset)}d`;
}

/** Midnight day-offset tooltip (`Next day` / `Previous day`). */
export function callFieldDayOffsetTitle(offset: number | undefined | null): string | undefined {
  if (!offset) return undefined;
  return offset > 0 ? 'Next day' : 'Previous day';
}

/** Standard invalid-draft message (kept identical to the engine's wording). */
export function callFieldInvalidMessage(): string {
  return CALL_FIELD_INVALID_MESSAGE;
}

/** Editable buffer text for a stored value: readable labels when expressions
 *  are enabled, the raw value otherwise. */
export function callFieldEditText(
  value: string | undefined | null,
  refOptions: readonly CallRefOption[] = [],
  expressionEnabled = refOptions.length > 0,
): string {
  const raw = String(value ?? '');
  return expressionEnabled ? formatCallExpressionDisplay(raw, refOptions) : raw;
}

export interface CallFieldRestDisplayOptions {
  /** Canonical stored expression/value. */
  value?: string;
  /** Caller-computed resolved clock for the stored value. */
  resolvedTime?: string;
  refOptions?: readonly CallRefOption[];
  /** Defaults to true when `refOptions` is non-empty. */
  expressionEnabled?: boolean;
}

/** Resting display text: resolved clock → readable edit labels → raw → ''. */
export function callFieldRestDisplay(options: CallFieldRestDisplayOptions): string {
  const value = options.value ?? '';
  const refOptions = options.refOptions ?? [];
  const expressionEnabled = options.expressionEnabled ?? refOptions.length > 0;
  const editText = callFieldEditText(value, refOptions, expressionEnabled);
  return options.resolvedTime || editText || value || '';
}

export interface CallFieldRestStateOptions extends CallFieldRestDisplayOptions {
  /** Explicit midnight offset (wins over the stored-expression resolution). */
  resolvedDayOffset?: number;
  /** Call graph used to derive a stored expression's dayOffset at rest. */
  expressionContext?: CallRefContext;
  /** Anchor for the stored-expression offset resolution (defaults to the day call). */
  anchorTime?: string;
}

export interface CallFieldRestState {
  /** Resting text (same as `callFieldRestDisplay`). */
  display: string;
  /** Editable buffer text shown on focus. */
  editText: string;
  /** True when a non-empty stored override/expression exists. */
  hasOverride: boolean;
  /** Quiet ƒ cue: expression field holding a live/relative formula. */
  formulaCue: boolean;
  /** Nonzero midnight carry (+1 next day / -1 previous day). */
  dayOffset: number;
  dayOffsetText: string;
  dayOffsetTitle?: string;
}

/** Rest-state bundle for a call field: display/edit text, override dot, ƒ cue
 *  and midnight-offset badge, all derived from the stored value/context. */
export function callFieldRestState(options: CallFieldRestStateOptions): CallFieldRestState {
  const value = options.value ?? '';
  const refOptions = options.refOptions ?? [];
  const expressionEnabled = options.expressionEnabled ?? refOptions.length > 0;
  const editText = callFieldEditText(value, refOptions, expressionEnabled);
  const display = options.resolvedTime || editText || value || '';
  let dayOffset = options.resolvedDayOffset;
  if (dayOffset === undefined) {
    if (options.expressionContext && value.trim()) {
      const resolved = resolveCallTimeExpression(value, {
        anchor: options.anchorTime ?? options.expressionContext.dayCall,
        context: options.expressionContext,
      });
      dayOffset = resolved.dayOffset ?? 0;
    } else {
      dayOffset = 0;
    }
  }
  const dayOffsetTitle = callFieldDayOffsetTitle(dayOffset);
  return {
    display,
    editText,
    hasOverride: !!value,
    formulaCue: expressionEnabled && isCallFormulaExpression(value),
    dayOffset,
    dayOffsetText: callFieldDayOffsetText(dayOffset),
    ...(dayOffsetTitle ? { dayOffsetTitle } : {}),
  };
}

// ---------------------------------------------------------------------------
// Suggestions (`[` / `@` token picker + empty-draft browse)
// ---------------------------------------------------------------------------

export interface CallFieldSuggestionsOptions {
  refOptions: readonly CallRefOption[];
}

interface CallFieldTokenQuery {
  query: string;
  start: number;
  end: number;
}

function clampCallFieldCaret(caret: number, length: number): number {
  if (!Number.isFinite(caret)) return length;
  return Math.max(0, Math.min(Math.trunc(caret), length));
}

/** Detect a typed `[...` or `@...` token query immediately before the caret
 *  (same semantics as TimeField: `[` allows any non-bracket text, `@` allows
 *  identifier characters). Returns the range the suggestion replaces. */
function callFieldTokenQuery(draft: string, caret: number): CallFieldTokenQuery | null {
  const text = String(draft ?? '');
  const end = clampCallFieldCaret(caret, text.length);
  const before = text.slice(0, end);
  const bracket = /\[([^\[\]]*)$/.exec(before);
  if (bracket) return { query: bracket[1], start: end - bracket[0].length, end };
  const at = /@([A-Za-z0-9_]*)$/.exec(before);
  if (at) return { query: at[1], start: end - at[0].length, end };
  return null;
}

function callFieldSuggestionResult(
  filtered: readonly CallRefOption[],
  range: { start: number; end: number },
  hasQuery: boolean,
): CallFieldSuggestionResult {
  const items: FormulaSuggestion[] = filtered.map(option => ({
    id: callRefKey(option.ref),
    label: option.label,
    insert: `[${option.label}] `,
    replaceRange: { start: range.start, end: range.end },
    group: CALL_FIELD_GROUP_KEY,
  }));
  return {
    items,
    groups: [{ key: CALL_FIELD_GROUP_KEY, label: CALL_FIELD_GROUP_LABEL }],
    // Filtering is pre-applied against option labels; keep the menu query
    // empty so SearchMenu does not filter the already-filtered rows again.
    query: '',
    browseAll: !hasQuery,
    browseExpanded: true,
    highlightOnOpen: hasQuery,
    panelWidth: CALL_FIELD_PANEL_WIDTH,
    maxMenuHeight: CALL_FIELD_MAX_MENU_HEIGHT,
  };
}

/**
 * Kit `FormulaSuggestionProvider` for call references. Opens after `[` or `@`
 * at the caret (filtered by label, replacing the typed token with
 * `[Label] `), and browses all options grouped on an empty draft. Returns null
 * when there is nothing to suggest.
 */
export function callFieldSuggestions({ refOptions }: CallFieldSuggestionsOptions): CallFieldSuggestionProvider {
  return ({ draft, caret, empty }) => {
    const options = refOptions ?? [];
    if (options.length === 0) return null;
    const text = String(draft ?? '');
    const queryInfo = callFieldTokenQuery(text, caret);
    if (!queryInfo && !(empty || text.length === 0)) return null;
    const q = queryInfo ? queryInfo.query.trim().toLowerCase() : '';
    const filtered = q
      ? options.filter(option => option.label.toLowerCase().includes(q))
      : options;
    if (filtered.length === 0) return null;
    const range = queryInfo
      ? { start: queryInfo.start, end: queryInfo.end }
      : { start: 0, end: 0 };
    return callFieldSuggestionResult(filtered, range, q.length > 0);
  };
}

// ---------------------------------------------------------------------------
// Preview
// ---------------------------------------------------------------------------

export interface CallFieldPreviewOptions {
  refOptions?: readonly CallRefOption[];
  /** Call graph used for live preview (default engine resolver). */
  expressionContext?: CallRefContext;
  /** Anchor for relative drafts (defaults to the context's day call). */
  anchorTime?: string;
  /** Host graph-aware resolver (department/stage chains); wins over the
   *  default engine resolver when provided. */
  resolveExpression?: CallFieldResolveExpression;
}

/** Strip the explicit leading `=` entry marker (and outer whitespace). */
function stripCallFieldEntry(raw: string): string {
  return raw.trim().replace(/^=/, '').trim();
}

/** Resolve a canonical (labels serialized, `=` stripped) raw expression the
 *  same way TimeField does: host resolver → engine with context → none. */
function resolveCallFieldRaw(
  raw: string,
  options: CallFieldPreviewOptions,
): ResolvedCallTimeExpression | null {
  if (options.resolveExpression) return options.resolveExpression(raw);
  if (options.expressionContext) {
    return resolveCallTimeExpression(`=${raw}`, {
      anchor: options.anchorTime ?? options.expressionContext.dayCall,
      context: options.expressionContext,
    });
  }
  return null;
}

/**
 * Kit `FormulaInput` preview callback for a call-time draft. Returns null for
 * empty/relative drafts (and when no resolver/context is configured); errors
 * return the issue message as both `result` and `error`; resolved clocks read
 * `→ HH:MM` with an optional ` ±Nd` midnight carry — the exact current
 * TimeField preview wording.
 */
export function callFieldPreview(
  options: CallFieldPreviewOptions,
): (draft: string) => FormulaPreview | null {
  const refOptions = options.refOptions ?? [];
  return (draft: string) => {
    const serialized = serializeCallExpressionDisplay(String(draft ?? '').trim(), refOptions);
    if (!serialized.ok) {
      const message = serialized.error?.message || CALL_FIELD_UNKNOWN_TOKEN_FALLBACK;
      return { result: message, error: message };
    }
    const raw = stripCallFieldEntry(serialized.raw);
    if (!raw) return null;
    const resolved = resolveCallFieldRaw(raw, options);
    if (!resolved) return null;
    if (resolved.status === 'error') {
      const message = resolved.issue?.message || CALL_FIELD_INVALID_FALLBACK;
      return { result: message, error: message };
    }
    if (resolved.status === 'clock' && resolved.time) {
      const offset = resolved.dayOffset ? ` ${callFieldDayOffsetText(resolved.dayOffset)}` : '';
      return { result: `→ ${resolved.time}${offset}` };
    }
    return null;
  };
}

// ---------------------------------------------------------------------------
// Reference decorations
// ---------------------------------------------------------------------------

export interface CallFieldDecorateOptions {
  refOptions: readonly CallRefOption[];
}

function callFieldDecoration(
  start: number,
  end: number,
  ref: CallTimeRef,
  title: string,
): FormulaReferenceDecoration {
  return {
    start,
    end,
    id: callRefKey(ref),
    className: CALL_FIELD_TOKEN_CLASS,
    color: CALL_FIELD_TOKEN_COLOR,
    backgroundColor: CALL_FIELD_TOKEN_BACKGROUND,
    title,
  };
}

/**
 * Kit `FormulaInput` decorate callback: highlights readable `[Label]` tokens
 * (only labels known to `refOptions` / the engine's day aliases) and raw
 * canonical `@day` / `@dept:` tokens in a draft. Unknown `[Label]` text gets
 * no decoration; raw tokens always decorate (resolution reports missing
 * sources separately). Ranges are deterministic, sorted by start offset.
 */
export function callFieldDecorate(
  { refOptions }: CallFieldDecorateOptions,
): (draft: string) => FormulaReferenceDecoration[] {
  const options = refOptions ?? [];
  const labelToRef = new Map<string, CallTimeRef>();
  const keyToLabel = new Map<string, string>();
  for (const option of options) {
    labelToRef.set(option.label.trim().toLowerCase(), option.ref);
    keyToLabel.set(callRefKey(option.ref), option.label);
  }
  return (draft: string) => {
    const text = String(draft ?? '');
    if (!text) return [];
    const decorations: FormulaReferenceDecoration[] = [];
    const bracketRe = /\[([^\[\]]*)\]/g;
    let match: RegExpExecArray | null;
    while ((match = bracketRe.exec(text)) !== null) {
      const label = match[1].trim().toLowerCase();
      const ref = labelToRef.get(label)
        ?? (label === 'crew call' || label === 'day call' ? { kind: 'day' as const } : undefined);
      if (!ref) continue;
      decorations.push(callFieldDecoration(
        match.index,
        match.index + match[0].length,
        ref,
        callRefToken(ref),
      ));
    }
    for (const token of findCallRefTokens(text)) {
      // Never overlap a readable-label decoration (e.g. raw token in brackets).
      if (decorations.some(decoration => token.start < decoration.end && token.end > decoration.start)) continue;
      const title = keyToLabel.get(callRefKey(token.ref))
        ?? (token.ref.kind === 'day' ? callRefLabel(token.ref) : CALL_FIELD_UNKNOWN_TOKEN_TITLE);
      decorations.push(callFieldDecoration(token.start, token.end, token.ref, title));
    }
    return decorations.sort((a, b) => a.start - b.start || a.end - b.end);
  };
}

// ---------------------------------------------------------------------------
// Catalog (shared FormulaBrowserDialog)
// ---------------------------------------------------------------------------

export interface CallFieldCatalogOptions {
  refOptions: readonly CallRefOption[];
}

/**
 * Generic catalog entries for the shared `FormulaBrowserDialog`, grouped under
 * the call-references category. `insert` is the readable `[Label] ` edit
 * buffer form; selection flows through the same serialize/commit path.
 */
export function callFieldCatalog({ refOptions }: CallFieldCatalogOptions): FormulaCatalogEntry[] {
  return (refOptions ?? []).map(option => {
    const ref = option.ref;
    const detail = ref.kind === 'day' ? 'Day general call' : 'Department call';
    const keywords = ref.kind === 'day'
      ? `call time crew call day general call ${DAY_CALL_TOKEN}`
      : `call time department call ${ref.dept} ${callRefToken(ref)}`;
    return {
      key: callRefKey(ref),
      kind: 'reference',
      label: option.label,
      category: CALL_FIELD_CATALOG_CATEGORY,
      detail,
      insert: `[${option.label}] `,
      keywords,
    };
  });
}

// ---------------------------------------------------------------------------
// Serialize / validate / commit
// ---------------------------------------------------------------------------

export interface CallFieldFailure {
  ok: false;
  /** Human-readable validation message. */
  error: string;
  /** Structured issue when available (engine/label errors). */
  issue?: CallResolutionIssue;
}

export type CallFieldSerializeResult = { ok: true; raw: string } | CallFieldFailure;

/** Explicit discriminant guard (keeps narrowing reliable without strict mode). */
function isCallFieldFailure(result: { ok: boolean }): result is CallFieldFailure {
  return result.ok === false;
}

export interface CallFieldCommitOptions extends CallFieldPreviewOptions {
  /** Currently stored canonical value (drives `changed`). */
  value?: string;
  /** Expression handling enabled. Defaults to true when refOptions,
   *  expressionContext or resolveExpression is present. */
  expressionEnabled?: boolean;
}

export type CallFieldCommitResult =
  | { ok: true; raw: string; changed: boolean }
  | CallFieldFailure;

/**
 * Map a readable edit draft (`[Crew call] - 30m`) to canonical stored raw
 * (`@day - 30m`): serialize known labels, reject unknown `[Label]` text, and
 * strip the leading `=` entry marker. Readable labels never reach storage.
 */
export function callFieldSerialize(
  text: string | undefined | null,
  refOptions: readonly CallRefOption[] = [],
): CallFieldSerializeResult {
  const serialized = serializeCallExpressionDisplay(String(text ?? '').trim(), refOptions);
  if (isCallFieldFailure(serialized)) {
    const issue: CallResolutionIssue = serialized.error
      ?? { code: 'unknown-token', message: CALL_FIELD_UNKNOWN_TOKEN_FALLBACK };
    return { ok: false, error: issue.message, issue };
  }
  return { ok: true, raw: stripCallFieldEntry(serialized.raw) };
}

/**
 * Shared commit validation for a call-time draft. Expression fields serialize
 * labels → strip `=` → validate through `resolveExpression` (host graph),
 * else `resolveCallTimeExpression('=' + raw, { anchor, context })`, else
 * `isValidTimeExpression(raw)`. Invalid drafts never commit; a blank draft
 * commits `raw: ''` (clear). Plain non-expression fields trim raw text.
 */
export function callFieldCommit(
  text: string | undefined | null,
  options: CallFieldCommitOptions,
): CallFieldCommitResult {
  const refOptions = options.refOptions ?? [];
  const value = String(options.value ?? '');
  const expressionEnabled = options.expressionEnabled
    ?? !!(refOptions.length || options.expressionContext || options.resolveExpression);
  if (!expressionEnabled) {
    const raw = String(text ?? '').trim();
    return { ok: true, raw, changed: raw !== value };
  }
  const serialized = callFieldSerialize(text, refOptions);
  if (isCallFieldFailure(serialized)) {
    return {
      ok: false,
      error: serialized.error,
      ...(serialized.issue ? { issue: serialized.issue } : {}),
    };
  }
  const raw = serialized.raw;
  if (raw) {
    const resolved = resolveCallFieldRaw(raw, options);
    if (resolved) {
      if (resolved.status === 'error') {
        const message = resolved.issue?.message || CALL_FIELD_INVALID_FALLBACK;
        return {
          ok: false,
          error: message,
          issue: resolved.issue ?? { code: 'invalid-expression', message },
        };
      }
    } else if (!isValidTimeExpression(raw)) {
      const issue: CallResolutionIssue = {
        code: 'invalid-expression',
        message: CALL_FIELD_INVALID_MESSAGE,
      };
      return { ok: false, error: issue.message, issue };
    }
  }
  return { ok: true, raw, changed: raw !== value };
}
