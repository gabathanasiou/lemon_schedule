import { addClockMinutes, parseDurationInput } from '@gabriel/ui-kit';
import { addMinutesToTime, formatDuration, normalizeTime, parseDuration } from './timeUtils';
import type { CallStageDef, CallTimeSettings, ElementCallTimes, Project } from '../types';

/**
 * Optional 1st-AD call-time helper (item 99, D9-D11). Computed on read from
 * the settings + schedule; only OVERRIDES are stored (`daybreakMeta.elementCalls`).
 *
 * Legacy expressions stay byte-for-byte compatible:
 *   absolute (`7:30`, `730`, `7:30am`) or relative (`-1h`, `+30m`, bare `2h`)
 *   measured from the next stage / day call / first scene call.
 *
 * Live call references (RM-479) use canonical tokens inside the same stored
 * string: `@day` (the day's general call) and `@dept:<id>` (a department call).
 * They can be combined with ± elapsed durations:
 *   `@day - 30m`, `@dept:Camera - 20m`, `@dept:Sound + 1h 15m`.
 * A clock reference ± duration yields a clock (carrying a +1/-1 day offset
 * across midnight); adding/subtracting two clocks is rejected. A missing
 * source or dependency cycle is reported as an issue (never midnight / never a
 * silent fallback to the day call). Human-readable display labels like
 * `@Crew call` / `@Camera` display tokens live only in the edit buffer and are
 * mapped back to these stable tokens by `serializeCallExpressionDisplay`.
 */

export type TimeExpression =
  | { kind: 'absolute'; time: string }
  | { kind: 'relative'; minutes: number }
  | { kind: 'empty' };

export type CallTimeRef =
  | { kind: 'day' }
  | { kind: 'dept'; dept: string };

export type CallResolutionIssueCode =
  | 'missing-source'
  | 'cycle'
  | 'invalid-expression'
  | 'two-clocks'
  | 'invalid-duration'
  | 'unknown-token'
  | 'incomplete';

export interface CallResolutionIssue {
  code: CallResolutionIssueCode;
  message: string;
  /** Human-readable dependency chain (e.g. Camera → Lighting → Camera). */
  path?: readonly string[];
}

export interface CallRefContext {
  /** The day's general call (governing daybreak call time). */
  dayCall: string;
  /** Effective precall expressions by department ID (blank = inherits day). */
  precalls?: Readonly<Record<string, string | undefined>>;
  /** Known department IDs for missing-source checks (defaults to precall keys). */
  departments?: readonly string[];
}

export interface ResolvedDepartmentCall {
  dept: string;
  time: string;
  source: 'precall' | 'day';
  expr?: string;
  /** Nonzero (+1 next day / -1 previous day) when the resolved clock crossed midnight. */
  dayOffset?: number;
  issue?: CallResolutionIssue;
}

export interface ResolvedCallTimeExpression {
  status: 'empty' | 'clock' | 'relative' | 'error';
  time?: string;
  minutes?: number;
  /** Nonzero day carry (+1 next day / -1 previous day). */
  dayOffset?: number;
  /** True when a relative expression was resolved against `options.anchor`
   *  (its dayOffset is then a carry relative to the anchor's day). */
  relativeToAnchor?: boolean;
  issue?: CallResolutionIssue;
  refs?: readonly CallTimeRef[];
}

export interface ResolveCallTimeOptions {
  /** Anchor used to resolve a plain relative expression into a clock. */
  anchor?: string;
  context?: CallRefContext;
  dayCall?: string;
  precalls?: Readonly<Record<string, string | undefined>>;
  departments?: readonly string[];
}

// ---------------------------------------------------------------------------
// Canonical call-reference tokens + display labels
// ---------------------------------------------------------------------------

const REF_TOKEN_RE = /@(?:day\b|dept:[A-Za-z0-9_.~%]+)/g;
const REF_TOKEN_AT_START_RE = /^@(?:day\b|dept:[A-Za-z0-9_.~%]+)/;

function encodeTokenId(value: string): string {
  return Array.from(encodeURIComponent(value)).map(ch =>
    /[A-Za-z0-9_.~%]/.test(ch)
      ? ch
      : `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  ).join('');
}

function decodeTokenId(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

export const DAY_CALL_TOKEN = '@day';

/** Standard message for a call draft that is not a recognizable expression. */
export const INVALID_CALL_DRAFT_MESSAGE = 'Enter a time like 7:30, an offset like -30m, or a call reference.';

export function deptCallToken(dept: string): string {
  return `@dept:${encodeTokenId(dept.trim())}`;
}

export function callRefToken(ref: CallTimeRef): string {
  return ref.kind === 'day' ? DAY_CALL_TOKEN : deptCallToken(ref.dept);
}

export function callRefKey(ref: CallTimeRef): string {
  return ref.kind === 'day' ? 'day' : `dept:${ref.dept}`;
}

export function callRefLabel(ref: CallTimeRef): string {
  return ref.kind === 'day' ? 'Crew call' : `${ref.dept} · Call time`;
}

/** Budget-style display label inside an `@` reference token while editing:
 *  `@Crew call` / `@Camera` (the picker keeps the friendlier
 *  `Camera · Call time` label). Never persisted — canonical storage stays
 *  `@day` / `@dept:<encoded>`. */
export function callRefDisplayLabel(ref: CallTimeRef): string {
  return ref.kind === 'day' ? 'Crew call' : ref.dept;
}

export interface CallRefOption {
  ref: CallTimeRef;
  label: string;
}

/** Available token-picker entries: the day's crew call plus every department. */
export function callRefOptions(departments: readonly string[]): CallRefOption[] {
  const seen = new Set<string>();
  const out: CallRefOption[] = [{ ref: { kind: 'day' }, label: callRefLabel({ kind: 'day' }) }];
  for (const dept of departments) {
    const name = dept.trim();
    if (!name || name === 'Crew call' || seen.has(name)) continue;
    seen.add(name);
    out.push({ ref: { kind: 'dept', dept: name }, label: callRefLabel({ kind: 'dept', dept: name }) });
  }
  return out;
}

function parseRefToken(token: string): CallTimeRef | null {
  if (/^@day(?:\b|$)/.test(token)) return { kind: 'day' };
  const match = /^@dept:([A-Za-z0-9_.~%]+)/.exec(token);
  if (!match) return null;
  const dept = decodeTokenId(match[1]);
  return dept ? { kind: 'dept', dept } : null;
}

export interface CallRefTokenMatch {
  start: number;
  end: number;
  token: string;
  ref: CallTimeRef;
}

/** Every raw canonical call-reference token (`@day`, `@dept:…`) in `text`,
 *  in source order. Shares the resolver's token regex + parser. */
export function findCallRefTokens(text: string | undefined | null): CallRefTokenMatch[] {
  const source = String(text ?? '');
  const out: CallRefTokenMatch[] = [];
  // Fresh regex instance so shared REF_TOKEN_RE.lastIndex never leaks.
  const re = new RegExp(REF_TOKEN_RE.source, 'g');
  let match: RegExpExecArray | null;
  while ((match = re.exec(source)) !== null) {
    const ref = parseRefToken(match[0]);
    if (ref) {
      out.push({
        start: match.index,
        end: match.index + match[0].length,
        token: match[0],
        ref,
      });
    }
  }
  return out;
}

export function containsCallRef(raw: string | undefined | null): boolean {
  return REF_TOKEN_RE.test(String(raw ?? '')) && (REF_TOKEN_RE.lastIndex = 0, true);
}

export function isStructuredCallExpression(raw: string | undefined | null): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return false;
  if (text.startsWith('=') || containsCallRef(text)) return true;
  return /[+\-*/×÷]/.test(text) || /\d\s*[hm]\b/i.test(text);
}

/** Format stored canonical tokens as editable `@` reference tokens
 *  (`@Crew call`, `@Camera`) like the Budget formula editor's `@` references. */
export function formatCallExpressionDisplay(
  raw: string | undefined | null,
  options: readonly CallRefOption[],
): string {
  const known = new Set(options.map(option => callRefKey(option.ref)));
  return String(raw ?? '').replace(REF_TOKEN_RE, token => {
    const ref = parseRefToken(token);
    if (!ref) return token;
    if (ref.kind === 'dept' && !known.has(callRefKey(ref))) return '@Unknown call';
    return `@${callRefDisplayLabel(ref)}`;
  });
}

export interface CallDisplayTokenMatch {
  start: number;
  end: number;
  token: string;
  ref: CallTimeRef;
}

/** Every reference token in an EDIT draft — Budget-style display labels
 *  (`@Crew call`, `@Camera`) and raw canonical tokens (`@day`, `@dept:…`) —
 *  resolved against the current option snapshot. Known labels match
 *  longest-first with a boundary after the label so `@Camera` never splits a
 *  longer department name. */
export function findCallDisplayTokens(
  display: string | undefined | null,
  options: readonly CallRefOption[],
): CallDisplayTokenMatch[] {
  const source = String(display ?? '');
  if (!source || !source.includes('@')) return [];
  const labels = new Map<string, CallTimeRef>();
  for (const option of options) {
    const label = callRefDisplayLabel(option.ref).trim().toLowerCase();
    if (label && !labels.has(label)) labels.set(label, option.ref);
  }
  if (!labels.has('crew call')) labels.set('crew call', { kind: 'day' });
  if (!labels.has('day call')) labels.set('day call', { kind: 'day' });
  const ordered = [...labels.entries()].sort((a, b) => b[0].length - a[0].length);
  const out: CallDisplayTokenMatch[] = [];
  let i = 0;
  while (i < source.length) {
    if (source[i] !== '@') {
      i++;
      continue;
    }
    const rest = source.slice(i);
    const canonical = REF_TOKEN_AT_START_RE.exec(rest);
    if (canonical) {
      const ref = parseRefToken(canonical[0]);
      if (ref) {
        out.push({ start: i, end: i + canonical[0].length, token: canonical[0], ref });
        i += canonical[0].length;
        continue;
      }
    }
    const lowerRest = rest.slice(1).toLowerCase();
    let matched: { label: string; ref: CallTimeRef } | null = null;
    for (const [label, ref] of ordered) {
      if (!lowerRest.startsWith(label)) continue;
      const after = lowerRest.charAt(label.length);
      if (after && /[A-Za-z0-9_]/.test(after)) continue;
      matched = { label, ref };
      break;
    }
    if (matched) {
      const len = 1 + matched.label.length;
      out.push({ start: i, end: i + len, token: source.slice(i, i + len), ref: matched.ref });
      i += len;
      continue;
    }
    i++;
  }
  return out;
}

export interface CallExpressionSerializeResult {
  ok: boolean;
  raw: string;
  error?: CallResolutionIssue;
}

/** Map editable `@` reference tokens (`@Crew call`, `@Camera`) back to the
 *  canonical stable tokens (`@day`, `@dept:…`). Raw canonical tokens pass
 *  through unchanged. Display labels never reach storage. */
export function serializeCallExpressionDisplay(
  display: string | undefined | null,
  options: readonly CallRefOption[],
): CallExpressionSerializeResult {
  const text = String(display ?? '');
  const matches = findCallDisplayTokens(text, options);
  if (matches.length === 0) return { ok: true, raw: text };
  let raw = '';
  let last = 0;
  for (const match of matches) {
    raw += text.slice(last, match.start) + callRefToken(match.ref);
    last = match.end;
  }
  raw += text.slice(last);
  return { ok: true, raw };
}

// ---------------------------------------------------------------------------
// Legacy expression parser (unchanged contract; token expressions fall through)
// ---------------------------------------------------------------------------

export function parseTimeExpression(raw: string | undefined | null): TimeExpression {
  const s = (raw || '').trim();
  if (!s) return { kind: 'empty' };
  // Token / explicit expressions belong to the structured resolver below.
  if (s.startsWith('@') || containsCallRef(s)) return { kind: 'empty' };
  if (/^[+-]/.test(s)) {
    const minutes = parseDuration(s.replace(/^[+-]/, ''));
    if (!Number.isNaN(minutes) && minutes > 0) {
      return { kind: 'relative', minutes: s.startsWith('-') ? -minutes : minutes };
    }
    return { kind: 'empty' };
  }
  const time = normalizeTime(s);
  if (time) return { kind: 'absolute', time };
  // Bare duration with h/m units (no sign) → BEFORE the next stage (negative).
  // Checked AFTER normalizeTime so clock formats like `7:30am` stay absolute;
  // formats like `12.30`, `12:30`, `1230` contain no h/m units anyway.
  if (/\d\s*[hm]/i.test(s)) {
    const minutes = parseDuration(s);
    if (!Number.isNaN(minutes) && minutes > 0) {
      return { kind: 'relative', minutes: -minutes };
    }
  }
  return { kind: 'empty' };
}

// ---------------------------------------------------------------------------
// Structured expression parsing + resolution
// ---------------------------------------------------------------------------

type ParsedCallTerm =
  | { kind: 'clock'; time: string }
  | { kind: 'ref'; ref: CallTimeRef }
  | { kind: 'duration'; minutes: number };

type ParsedCallExpression =
  | { ok: true; terms: ParsedCallTerm[]; ops: readonly ('+' | '-')[]; refs: readonly CallTimeRef[] }
  | { ok: false; status: 'empty'; refs: readonly CallTimeRef[] }
  | { ok: false; status: 'error'; issue: CallResolutionIssue; refs: readonly CallTimeRef[] };

function issue(code: CallResolutionIssueCode, message: string, path?: readonly string[]): CallResolutionIssue {
  return { code, message, ...(path && path.length ? { path } : {}) };
}

function parseGeneralCallExpression(body: string): ParsedCallExpression {
  const text = body.trim();
  if (!text) return { ok: false, status: 'empty', refs: [] };
  const terms: ParsedCallTerm[] = [];
  const ops: ('+' | '-')[] = [];
  const refs: CallTimeRef[] = [];
  const len = text.length;
  const skipSpaces = (pos: number): number => {
    let i = pos;
    while (i < len && /\s/.test(text[i])) i++;
    return i;
  };
  let i = 0;
  let termIndex = 0;
  while (true) {
    i = skipSpaces(i);
    if (i >= len) {
      return { ok: false, status: 'error', issue: issue('incomplete', 'Incomplete call expression.'), refs };
    }
    let termSign = 1;
    if (termIndex === 0 && (text[i] === '+' || text[i] === '-' || text[i] === '−')) {
      termSign = text[i] === '-' || text[i] === '−' ? -1 : 1;
      i = skipSpaces(i + 1);
      if (i >= len) {
        return { ok: false, status: 'error', issue: issue('incomplete', 'Incomplete call expression.'), refs };
      }
    }
    if (text[i] === '@') {
      const matched = REF_TOKEN_AT_START_RE.exec(text.slice(i));
      if (!matched) {
        return {
          ok: false,
          status: 'error',
          issue: issue('invalid-expression', `Invalid call reference near “${text.slice(i, i + 16)}”.`),
          refs,
        };
      }
      const ref = parseRefToken(matched[0]);
      if (!ref) {
        return { ok: false, status: 'error', issue: issue('unknown-token', 'Unknown call reference.'), refs };
      }
      if (termSign === -1) {
        return {
          ok: false,
          status: 'error',
          issue: issue('invalid-expression', 'Start a call expression with the call reference, then subtract durations.'),
          refs,
        };
      }
      terms.push({ kind: 'ref', ref });
      if (ref.kind === 'dept') refs.push(ref);
      i += matched[0].length;
    } else {
      let j = i;
      while (j < len && text[j] !== '+' && text[j] !== '-' && text[j] !== '−') j++;
      const rawTerm = text.slice(i, j).trim();
      if (!rawTerm) {
        return {
          ok: false,
          status: 'error',
          issue: issue('invalid-expression', 'Expected a duration or clock after the operator.'),
          refs,
        };
      }
      i = j;
      let parsedTerm: ParsedCallTerm | null = null;
      const clockCandidate =
        /^\d{1,2}:\d{2}(?:\s*(?:am|pm|a|p))?$/i.test(rawTerm)
        || /^\d{1,2}\.\d{2}(?:\s*(?:am|pm|a|p))?$/i.test(rawTerm)
        || /^\d{3,4}$/.test(rawTerm)
        || /^\d{1,2}\s*(?:am|pm|a|p)$/i.test(rawTerm);
      if (termSign === 1 && clockCandidate) {
        const clock = normalizeTime(rawTerm);
        if (clock) parsedTerm = { kind: 'clock', time: clock };
      }
      if (!parsedTerm) {
        const unsigned = /^[+-]/.test(rawTerm) ? rawTerm.slice(1).trim() : rawTerm;
        const duration = parseDurationInput(unsigned);
        if (duration.status === 'valid') {
          parsedTerm = { kind: 'duration', minutes: termSign * duration.value };
        } else if (duration.status === 'invalid' && duration.code === 'negative-duration') {
          return {
            ok: false,
            status: 'error',
            issue: issue('invalid-duration', duration.message),
            refs,
          };
        }
      }
      if (!parsedTerm) {
        return {
          ok: false,
          status: 'error',
          issue: issue('invalid-expression', `Invalid call expression near “${rawTerm}”.`),
          refs,
        };
      }
      terms.push(parsedTerm);
    }
    termIndex++;
    i = skipSpaces(i);
    if (i >= len) break;
    const op = text[i];
    if (op !== '+' && op !== '-' && op !== '−') {
      return {
        ok: false,
        status: 'error',
        issue: issue('invalid-expression', `Expected + or - between “${text.slice(0, i)}” and “${text.slice(i)}”.`),
        refs,
      };
    }
    ops.push(op === '−' ? '-' : op);
    i++;
  }
  return { ok: true, terms, ops, refs };
}

interface ClockValue {
  ok: true;
  time: string;
  dayOffset: number;
}

interface ClockError {
  ok: false;
  issue: CallResolutionIssue;
}

interface RefResolver {
  resolveRef: (ref: CallTimeRef, stack: readonly string[]) => ClockValue | ClockError;
}

function applyRelativeExpression(
  minutes: number,
  options: ResolveCallTimeOptions,
): ResolvedCallTimeExpression {
  if (options.anchor === undefined) {
    return { status: 'relative', minutes };
  }
  const base = normalizeTime(options.anchor);
  if (!base) {
    return {
      status: 'error',
      issue: issue('missing-source', options.anchor.trim()
        ? `The anchor call “${options.anchor}” is not a valid clock.`
        : 'The anchor call is missing.'),
    };
  }
  const shifted = addClockMinutes(base, minutes);
  if (!shifted) {
    return { status: 'error', issue: issue('invalid-duration', 'The call time could not be calculated.') };
  }
  return {
    status: 'clock',
    time: shifted.time,
    relativeToAnchor: true,
    ...(shifted.dayCarry ? { dayOffset: shifted.dayCarry } : {}),
  };
}

function resolveParsedValue(
  raw: string,
  resolver: RefResolver,
  options: ResolveCallTimeOptions,
  stack: readonly string[],
): ResolvedCallTimeExpression {
  const trimmed = raw.trim();
  if (!trimmed) return { status: 'empty' };
  const explicit = trimmed.startsWith('=');
  const body = explicit ? trimmed.slice(1).trim() : trimmed;
  if (!body) {
    return {
      status: 'error',
      issue: issue('incomplete', 'Enter a time, offset or call expression.'),
    };
  }
  const hasInnerOperator = /[+\-−×÷]/.test(body.slice(1));
  if (!explicit && !containsCallRef(body) && !hasInnerOperator) {
    const legacy = parseTimeExpression(body);
    if (legacy.kind === 'absolute') return { status: 'clock', time: legacy.time };
    if (legacy.kind === 'relative') return applyRelativeExpression(legacy.minutes, options);
  }
  const parsed = parseGeneralCallExpression(body);
  if ('status' in parsed) {
    if (parsed.status === 'empty') return { status: 'empty', refs: parsed.refs };
    return { status: 'error', issue: parsed.issue, refs: parsed.refs };
  }
  const first = parsed.terms[0];
  if (!first) return { status: 'empty' };
  if (first.kind === 'duration') {
    if (parsed.terms.slice(1).some(term => term.kind !== 'duration')) {
      return {
        status: 'error',
        issue: issue('invalid-expression', 'Start a call expression with the clock or call reference.'),
        refs: parsed.refs,
      };
    }
    let minutes = first.minutes;
    for (let i = 1; i < parsed.terms.length; i++) {
      const term = parsed.terms[i];
      if (term.kind !== 'duration') continue;
      const sign = parsed.ops[i - 1] === '-' ? -1 : 1;
      minutes += sign * term.minutes;
    }
    if (minutes === 0) return { status: 'empty', refs: parsed.refs };
    const applied = applyRelativeExpression(minutes, options);
    return parsed.refs.length ? { ...applied, refs: parsed.refs } : applied;
  }
  let start: ClockValue;
  if (first.kind === 'clock') {
    start = { ok: true, time: first.time, dayOffset: 0 };
  } else {
    const resolved = resolver.resolveRef(first.ref, stack);
    if ('issue' in resolved) return { status: 'error', issue: resolved.issue, refs: parsed.refs };
    start = resolved;
  }
  let delta = 0;
  for (let i = 1; i < parsed.terms.length; i++) {
    const term = parsed.terms[i];
    if (term.kind !== 'duration') {
      return {
        status: 'error',
        issue: issue('two-clocks', 'Use one clock source; add or subtract a duration instead of another clock.'),
        refs: parsed.refs,
      };
    }
    const sign = parsed.ops[i - 1] === '-' ? -1 : 1;
    delta += sign * term.minutes;
  }
  let time = start.time;
  let dayOffset = start.dayOffset;
  if (delta !== 0) {
    const shifted = addClockMinutes(time, delta);
    if (!shifted) {
      return { status: 'error', issue: issue('invalid-duration', 'The call time could not be calculated.'), refs: parsed.refs };
    }
    time = shifted.time;
    dayOffset += shifted.dayCarry;
  }
  return {
    status: 'clock',
    time,
    ...(dayOffset ? { dayOffset } : {}),
    refs: parsed.refs,
  };
}

function makeContext(options: ResolveCallTimeOptions): CallRefContext {
  if (options.context) return options.context;
  return {
    dayCall: options.dayCall ?? options.anchor ?? '',
    ...(options.precalls ? { precalls: options.precalls } : {}),
    ...(options.departments ? { departments: options.departments } : {}),
  };
}

function issuePathLabel(path: readonly string[]): string {
  return path.join(' → ');
}

function createCallResolver(context: CallRefContext): {
  resolver: RefResolver;
  resolveDepartment: (dept: string, stack: readonly string[]) => ResolvedDepartmentCall;
} {
  const precalls = context.precalls || {};
  const known = new Set<string>([...(context.departments || []), ...Object.keys(precalls)]);
  const cache = new Map<string, ResolvedDepartmentCall>();
  const day = context.dayCall.trim() ? normalizeTime(context.dayCall) : null;
  const dayIssue = (stack: readonly string[]): CallResolutionIssue => issue(
    'missing-source',
    context.dayCall.trim()
      ? `The day call “${context.dayCall}” is not a valid clock.`
      : 'The day call is missing.',
    stack.length ? stack : undefined,
  );

  const resolver: RefResolver = {
    resolveRef(ref, stack) {
      if (ref.kind === 'day') {
        if (!day) return { ok: false, issue: dayIssue(stack) };
        return { ok: true, time: day, dayOffset: 0 };
      }
      if (!known.has(ref.dept)) {
        const path = [...stack, ref.dept];
        return {
          ok: false,
          issue: issue(
            'missing-source',
            `Call reference source “${ref.dept}” was not found${path.length > 1 ? ` (${issuePathLabel(path)})` : ''}.`,
            path,
          ),
        };
      }
      if (stack.includes(ref.dept)) {
        const path = [...stack, ref.dept];
        return {
          ok: false,
          issue: issue('cycle', `Call reference cycle: ${issuePathLabel(path)}.`, path),
        };
      }
      const resolved = resolveDepartment(ref.dept, [...stack, ref.dept]);
      if (resolved.issue) return { ok: false, issue: resolved.issue };
      return { ok: true, time: resolved.time, dayOffset: resolved.dayOffset || 0 };
    },
  };

  function resolveDepartment(dept: string, stack: readonly string[]): ResolvedDepartmentCall {
    const cached = cache.get(dept);
    if (cached) return cached;
    const expr = (precalls[dept] ?? '').trim();
    if (!expr) {
      if (!day) {
        return { dept, time: '', source: 'day', issue: dayIssue(stack) };
      }
      const result: ResolvedDepartmentCall = { dept, time: day, source: 'day' };
      cache.set(dept, result);
      return result;
    }
    const resolved = resolveParsedValue(
      expr,
      resolver,
      { dayCall: context.dayCall, precalls, departments: context.departments, anchor: day || undefined },
      stack,
    );
    if (resolved.status === 'clock' && resolved.time) {
      const result: ResolvedDepartmentCall = {
        dept,
        time: resolved.time,
        source: 'precall',
        expr,
        ...(resolved.dayOffset ? { dayOffset: resolved.dayOffset } : {}),
      };
      cache.set(dept, result);
      return result;
    }
    if (resolved.status === 'error') {
      if (!isStructuredCallExpression(expr) && day) {
        // Preserve legacy tolerance for unparseable plain text: fall back to
        // the day call (never for reference/structured failures).
        const result: ResolvedDepartmentCall = { dept, time: day, source: 'day', expr };
        cache.set(dept, result);
        return result;
      }
      return {
        dept,
        time: '',
        source: 'precall',
        expr,
        issue: resolved.issue
          ? { ...resolved.issue, ...(resolved.issue.path?.length ? {} : { path: stack }) }
          : issue('invalid-expression', 'Invalid call expression.', stack),
      };
    }
    if (!day) {
      return { dept, time: '', source: 'precall', expr, issue: dayIssue(stack) };
    }
    const result: ResolvedDepartmentCall = { dept, time: day, source: 'day', expr };
    cache.set(dept, result);
    return result;
  }

  return { resolver, resolveDepartment };
}

/**
 * Resolve one call expression against an optional anchor/context. Plain
 * absolute/relative expressions keep their legacy meaning; token/compound
 * expressions resolve references, reject two clocks, and report missing
 * sources/cycles without ever inventing midnight.
 */
export function resolveCallTimeExpression(
  raw: string | undefined | null,
  options: ResolveCallTimeOptions = {},
): ResolvedCallTimeExpression {
  const context = makeContext(options);
  const { resolver } = createCallResolver(context);
  const resolved = resolveParsedValue(String(raw ?? ''), resolver, options, []);
  if (resolved.status === 'clock' && resolved.time) {
    return { ...resolved, time: normalizeTime(resolved.time) || resolved.time };
  }
  return resolved;
}

/** True when a stored/draft expression is syntactically valid and non-empty
 *  (reference targets are validated separately against the day's context). */
export function isValidTimeExpression(raw: string | undefined | null): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return false;
  if (!text.startsWith('=') && !containsCallRef(text) && !/[+\-−×÷]/.test(text.slice(1))) {
    const legacy = parseTimeExpression(text);
    if (legacy.kind !== 'empty') return true;
  }
  const body = text.startsWith('=') ? text.slice(1).trim() : text;
  const parsed = parseGeneralCallExpression(body);
  if (!parsed.ok || parsed.terms.length === 0) return false;
  // A lone zero offset is still "empty" (existing zero-offset convention).
  if (parsed.terms.every(term => term.kind === 'duration' && term.minutes === 0)) return false;
  return true;
}

/** True for a live/relative formula rather than a plain absolute clock — the
 *  quiet ƒ cue and readable-label editing apply to these at rest. */
export function isCallFormulaExpression(raw: string | undefined | null): boolean {
  const text = String(raw ?? '').trim();
  if (!text) return false;
  if (text.startsWith('=') || containsCallRef(text)) return true;
  const legacy = parseTimeExpression(text);
  if (legacy.kind === 'relative') return true;
  if (legacy.kind === 'absolute') return false;
  return isValidTimeExpression(text);
}

/** Resolve the full department precall graph with cycle/missing detection. */
export function resolveDepartmentCalls(
  precalls: Readonly<Record<string, string | undefined>>,
  dayCall: string,
  departments?: readonly string[],
): Record<string, ResolvedDepartmentCall> {
  const context: CallRefContext = {
    dayCall,
    precalls,
    ...(departments ? { departments } : {}),
  };
  const { resolveDepartment } = createCallResolver(context);
  const known = new Set<string>([...(departments || []), ...Object.keys(precalls)]);
  const out: Record<string, ResolvedDepartmentCall> = {};
  for (const dept of known) out[dept] = resolveDepartment(dept, [dept]);
  return out;
}

/**
 * Resolves a stored call expression against an anchor time (the general call
 * for department precalls / crew overrides): absolute → the time itself,
 * relative → anchor + offset, reference expression → resolved clock; empty /
 * invalid / missing source → ''. One source for every single-expression
 * consumer so raw tokens never leak into call sheets.
 */
export function resolveCallExpression(
  raw: string | undefined | null,
  anchor: string,
  context?: CallRefContext,
): string {
  const resolved = resolveCallTimeExpression(raw, {
    anchor,
    ...(context
      ? { context }
      : { dayCall: anchor, precalls: {}, departments: [] }),
  });
  return resolved.status === 'clock' && resolved.time ? resolved.time : '';
}

/** Detailed single-expression resolution (used by TimeField / Glide previews). */
export function resolveCallTimePreview(
  raw: string | undefined | null,
  options: ResolveCallTimeOptions,
): ResolvedCallTimeExpression {
  return resolveCallTimeExpression(raw, options);
}

export interface ResolveCallDraftOptions {
  /** Anchor for relative expressions (default resolver only). */
  anchor?: string;
  /** Call graph context (default resolver only). */
  context?: CallRefContext;
  /** Host graph-aware resolver (department precall graph, stage chain…).
   *  Defaults to `resolveCallTimeExpression(raw, { anchor, context })`. */
  resolve?: (raw: string) => ResolvedCallTimeExpression;
  /** Exact trimmed drafts treated as empty (e.g. crew-slot `-`). */
  emptyValues?: readonly string[];
  /** Message when a valid candidate resolves without a clock or issue. */
  missingMessage?: string;
}

/**
 * Shared draft-validation path for call-time expression fields and Glide
 * call cells: trims, treats blanks (and explicit empty tokens) as empty,
 * rejects syntactically invalid drafts with the standard message, resolves
 * through the host graph resolver (or the default resolver with anchor /
 * context), and turns a no-time result into a missing-source error. Never
 * invents midnight; invalid drafts return `status: 'error'`.
 */
export function resolveCallDraft(
  raw: string | undefined | null,
  options: ResolveCallDraftOptions = {},
): ResolvedCallTimeExpression {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { status: 'empty' };
  if (options.emptyValues?.includes(trimmed)) return { status: 'empty' };
  if (!isValidTimeExpression(trimmed)) {
    return {
      status: 'error',
      issue: { code: 'invalid-expression', message: INVALID_CALL_DRAFT_MESSAGE },
    };
  }
  const resolved = options.resolve
    ? options.resolve(trimmed)
    : resolveCallTimeExpression(trimmed, {
        ...(options.anchor !== undefined ? { anchor: options.anchor } : {}),
        ...(options.context ? { context: options.context } : {}),
      });
  if (resolved.status === 'error') return resolved;
  if (resolved.status === 'clock' && resolved.time) return resolved;
  return {
    status: 'error',
    issue: {
      code: 'missing-source',
      message: options.missingMessage ?? 'The call time has no valid source.',
    },
  };
}

/**
 * One crew slot's call time for a day (item 146). The chain is:
 *   day call → department pre-call resolves against it = DEPARTMENT call
 *            → the slot override resolves against the department call.
 * A missing / invalid department pre-call leaves the day call as the anchor
 * for legacy plain text; a structured reference failure returns '' (never a
 * silent day fallback). An explicit `noCall` is handled by the caller.
 */
export function resolveCrewCall(
  override: string | null | undefined,
  precall: string | null | undefined,
  dayCall: string,
  context?: CallRefContext,
): string {
  const day = normalizeTime(dayCall) || '';
  const ctx: CallRefContext = context ?? { dayCall: day, precalls: {}, departments: [] };
  const precallRaw = (precall || '').trim();
  let deptCall = day;
  if (precallRaw) {
    const resolvedDept = resolveCallTimeExpression(precallRaw, { anchor: day, context: ctx });
    if (resolvedDept.status === 'clock' && resolvedDept.time) {
      deptCall = resolvedDept.time;
    } else if (resolvedDept.status === 'error' && isStructuredCallExpression(precallRaw)) {
      return '';
    }
  }
  if (override) {
    const resolvedOverride = resolveCallTimeExpression(override, {
      anchor: deptCall,
      context: { ...ctx, dayCall: day || ctx.dayCall },
    });
    if (resolvedOverride.status === 'clock' && resolvedOverride.time) return resolvedOverride.time;
    if (resolvedOverride.status === 'error' && isStructuredCallExpression(override)) return '';
    const parsed = parseTimeExpression(override);
    if (parsed.kind === 'absolute') return parsed.time;
    if (parsed.kind === 'relative') return deptCall ? addMinutesToTime(deptCall, parsed.minutes) : '';
  }
  return deptCall;
}

export const DEFAULT_CALL_STAGES: CallStageDef[] = [
  { key: 'pickup', label: 'Pickup', abbrev: 'P', lead: '-1h' },
  { key: 'arrive', label: 'Arrive', abbrev: 'Arr', lead: '-30m' },
  { key: 'hmua', label: 'HMU', abbrev: 'HMU', lead: '-1h' },
  { key: 'costume', label: 'Costume', abbrev: 'Cost', lead: '-30m' },
  { key: 'onSet', label: 'On Set', abbrev: 'OnSet' },
];

export const DEFAULT_CATEGORY_STAGES: Record<string, string[]> = {
  cast: ['pickup', 'arrive', 'hmua', 'costume', 'onSet'],
  backgroundActors: ['arrive', 'onSet'],
};

/** Settings merged with the defaults (project may have never opened the
 *  Call Times tab). */
export function getCallTimeSettings(project: Project): CallTimeSettings {
  const s = project.productionInfo?.callTimes;
  return {
    stages: s?.stages?.length ? s.stages : DEFAULT_CALL_STAGES,
    categoryStages: { ...DEFAULT_CATEGORY_STAGES, ...(s?.categoryStages || {}) },
    ...(s?.resourceTracking ? { resourceTracking: { ...s.resourceTracking } } : {}),
  };
}

export interface ResolvedCall {
  time: string;
  source: 'override' | 'computed';
  /** The raw override expression, when one is stored. */
  expr?: string;
  /** Nonzero when the resolved clock crossed midnight (+1 next / -1 previous). */
  dayOffset?: number;
  /** Reference resolution failure (missing source, cycle, two clocks…). */
  issue?: CallResolutionIssue;
}

/**
 * Computes every stage's call time for one element. The LAST stage in
 * `stageKeys` is the anchor (On Set) — its computed default is the element's
 * first scene call. Earlier stages walk backwards, each using its override
 * (absolute, relative or live call reference) or its configured default lead.
 * The anchor takes the same overrides: absolute/reference pins the time,
 * relative measures from the first-scene call.
 */
export function computeElementCallChain(
  stages: CallStageDef[],
  stageKeys: string[],
  anchor: string,
  overrides?: ElementCallTimes,
  context?: CallRefContext,
): Record<string, ResolvedCall> {
  const byKey = new Map(stages.map(s => [s.key, s]));
  // Order follows the CONFIGURED stage order (Call Times settings), not the
  // category's key list — reordering stages there reorders the chain (the last
  // stage is the anchor).
  const keySet = new Set(stageKeys);
  const ordered = stages.filter(s => keySet.has(s.key)).map(s => s.key);
  const out: Record<string, ResolvedCall> = {};
  if (ordered.length === 0) return out;
  const refContext: CallRefContext = context ?? {
    dayCall: anchor,
    precalls: {},
    departments: [],
  };

  let nextTime = anchor;
  let nextDayOffset = 0;

  const hasRefFailure = (raw: string, resolved: ResolvedCallTimeExpression): boolean =>
    resolved.status === 'error' && (containsCallRef(raw) || isStructuredCallExpression(raw));

  const withOffset = (offset: number) => (offset ? { dayOffset: offset } : {});

  for (let i = ordered.length - 1; i >= 0; i--) {
    const key = ordered[i];
    const override = (overrides as Record<string, string | undefined> | undefined)?.[key];
    const isAnchor = i === ordered.length - 1;

    if (isAnchor) {
      if (!override) {
        out[key] = { time: anchor, source: 'computed' };
        nextTime = anchor;
        nextDayOffset = 0;
        continue;
      }
      const resolved = resolveCallTimeExpression(override, { anchor, context: refContext });
      if (resolved.status === 'clock' && resolved.time) {
        const offset = resolved.dayOffset || 0;
        out[key] = {
          time: resolved.time,
          source: 'override',
          expr: override,
          ...withOffset(offset),
        };
        nextTime = resolved.time;
        nextDayOffset = offset;
      } else if (hasRefFailure(override, resolved)) {
        out[key] = {
          time: '',
          source: 'override',
          expr: override,
          ...(resolved.issue ? { issue: resolved.issue } : {}),
        };
        nextTime = '';
        nextDayOffset = 0;
      } else {
        // Legacy invalid/unparseable override falls back to the computed anchor.
        out[key] = { time: anchor, source: 'computed' };
        nextTime = anchor;
        nextDayOffset = 0;
      }
      continue;
    }

    if (!nextTime) {
      out[key] = {
        time: '',
        source: override ? 'override' : 'computed',
        ...(override ? { expr: override } : {}),
        issue: issue('missing-source', 'The later call stage has no valid time.'),
      };
      continue;
    }

    const expr = override ?? byKey.get(key)?.lead;
    if (!expr) {
      out[key] = { time: nextTime, source: 'computed', ...withOffset(nextDayOffset) };
      continue;
    }
    const resolved = resolveCallTimeExpression(expr, { anchor: nextTime, context: refContext });
    if (resolved.status === 'clock' && resolved.time) {
      const offset = (resolved.relativeToAnchor ? nextDayOffset : 0) + (resolved.dayOffset || 0);
      const source: ResolvedCall['source'] = override ? 'override' : 'computed';
      out[key] = {
        time: resolved.time,
        source,
        ...(override || resolved.relativeToAnchor ? { expr: override } : {}),
        ...withOffset(offset),
      };
      nextTime = resolved.time;
      nextDayOffset = offset;
    } else if (hasRefFailure(expr, resolved)) {
      out[key] = {
        time: '',
        source: override ? 'override' : 'computed',
        ...(override ? { expr: override } : {}),
        ...(resolved.issue ? { issue: resolved.issue } : {}),
      };
      nextTime = '';
      nextDayOffset = 0;
    } else {
      out[key] = { time: nextTime, source: 'computed', ...withOffset(nextDayOffset) };
    }
  }
  return out;
}

/**
 * Plain-words explanation of a calculated (non-overridden) stage's default
 * time from the configured ordered stage chain: relative to the next stage's
 * configured lead, the first-scene call for the final anchor stage, or a short
 * neutral fallback when the stage/lead is unknown or unparseable.
 */
function describeRelativeMinutes(minutes: number, target: string): string | null {
  if (minutes < 0) return `${formatDuration(-minutes)} before ${target}`;
  if (minutes > 0) return `${formatDuration(minutes)} after ${target}`;
  return null;
}

export function describeCalculatedCallStage(
  stages: CallStageDef[],
  stageKeys: string[],
  stageKey: string,
): string {
  const keySet = new Set(stageKeys);
  const ordered = stages.filter(s => keySet.has(s.key));
  const index = ordered.findIndex(s => s.key === stageKey);
  if (index < 0) return 'Calculated';
  const stage = ordered[index];
  if (index === ordered.length - 1) return 'First scene call';
  const next = ordered[index + 1];
  const nextLabel = next.label || next.key;
  const rawLead = (stage.lead || '').trim();
  if (!rawLead) return `Same as ${nextLabel}`;
  const parsed = parseTimeExpression(rawLead);
  if (parsed.kind === 'relative') {
    const phrase = describeRelativeMinutes(parsed.minutes, nextLabel);
    if (phrase) return phrase;
  }
  if (parsed.kind === 'absolute') return `Same as ${nextLabel}`;
  return 'Calculated';
}

/**
 * Plain-words explanation of a STORED stage override, in the same configured
 * stage order as the chain: a relative override (signed or bare duration, e.g.
 * `-2h`, `2h`, `+30m`) reads `2h before Costume` / `30m after On Set`, or
 * `30m after first scene call` when the stage is the chain anchor. A live
 * reference expression reads `Live call reference`; only an actual absolute
 * clock override reads `Custom value`; unknown/invalid text also falls back to
 * `Custom value`.
 */
export function describeCallStageOverride(
  stages: CallStageDef[],
  stageKeys: string[],
  stageKey: string,
  expression: string | undefined | null,
): string {
  const keySet = new Set(stageKeys);
  const ordered = stages.filter(s => keySet.has(s.key));
  const index = ordered.findIndex(s => s.key === stageKey);
  if (index < 0) return 'Custom value';
  const raw = (expression || '').trim();
  if (!raw) return describeCalculatedCallStage(stages, stageKeys, stageKey);
  if (containsCallRef(raw) || raw.startsWith('=')) return 'Live call reference';
  const parsed = parseTimeExpression(raw);
  if (parsed.kind === 'absolute') return 'Custom value';
  if (parsed.kind === 'relative') {
    const target = index === ordered.length - 1
      ? 'first scene call'
      : (ordered[index + 1].label || ordered[index + 1].key);
    const phrase = describeRelativeMinutes(parsed.minutes, target);
    if (phrase) return phrase;
  }
  // Zero-offset relative forms (`0m`, `0h`, `0h 0m`, `+0m`, `-0m`) express no
  // override and fall back to the calculated description. Bare `0`/`00` are
  // absolute clock expressions (midnight) and already returned above.
  if (/^[+-]?\s*(?:0+\s*h(?:\s*0+\s*m)?|0+\s*m)$/i.test(raw)) {
    return describeCalculatedCallStage(stages, stageKeys, stageKey);
  }
  return 'Custom value';
}

/**
 * Immutably sets (or clears, when `raw` is blank or unparseable) one element's
 * override for a single stage inside a day's `elementCalls` map. Returns
 * `undefined` when the map would be empty so callers can drop the field
 * entirely. This is the ONE write path for overrides — the Call Times table and
 * the Day Times sheet both go through it, so the two surfaces can never drift.
 */
export function setElementCall(
  elementCalls: Record<string, Record<string, ElementCallTimes>> | undefined,
  category: string,
  elementKey: string,
  stageKey: string,
  raw: string,
): Record<string, Record<string, ElementCallTimes>> | undefined {
  const next = { ...(elementCalls || {}) };
  const catCalls = { ...(next[category] || {}) };
  const current: ElementCallTimes = { ...(catCalls[elementKey] || {}) };
  // Only a parseable expression is stored — blank OR garbage clears the stage,
  // so an unparseable override can never sit in the store being ignored.
  const value = raw.trim();
  if (value && isValidTimeExpression(value)) (current as Record<string, string>)[stageKey] = value;
  else delete (current as Record<string, string | undefined>)[stageKey];
  if (Object.keys(current).length > 0) catCalls[elementKey] = current;
  else delete catCalls[elementKey];
  if (Object.keys(catCalls).length > 0) next[category] = catCalls;
  else delete next[category];
  return Object.keys(next).length > 0 ? next : undefined;
}

export { normalizeTime };
export { issuePathLabel };
