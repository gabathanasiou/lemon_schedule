import { addMinutesToTime, formatDuration, normalizeTime, parseDuration } from './timeUtils';
import type { CallStageDef, CallTimeSettings, ElementCallTimes, Project } from '../types';

/**
 * Optional 1st-AD call-time helper (item 99, D9-D11). Computed on read from
 * the settings + schedule; only OVERRIDES are stored (`daybreakMeta.elementCalls`).
 * A box accepts an ABSOLUTE time (`7:30`, `730`, `7:30am`) or a RELATIVE offset
 * (`-1h`, `-45m`, `+30m`) measured from the NEXT (later) stage. A bare duration
 * (`2h`, `30m`, `2h 30m`) with no sign also means BEFORE the next stage
 * (same as `-2h`). Precedence: signed expression → signed relative; otherwise
 * an absolute clock (normalizeTime) → absolute; otherwise a bare duration
 * containing h/m units → negative relative. This module is the single parser +
 * chain computer — TimeField, the call-times section and the report
 * collections all go through it.
 */

export type TimeExpression =
  | { kind: 'absolute'; time: string }
  | { kind: 'relative'; minutes: number }
  | { kind: 'empty' };

export function parseTimeExpression(raw: string | undefined | null): TimeExpression {
  const s = (raw || '').trim();
  if (!s) return { kind: 'empty' };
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

/** True when the raw string parses to an absolute time or a relative offset. */
export function isValidTimeExpression(raw: string | undefined | null): boolean {
  return parseTimeExpression(raw).kind !== 'empty';
}

/**
 * Resolves a stored call expression against an anchor time (the general call
 * for department precalls / crew overrides): absolute → the time itself,
 * relative → anchor + offset, empty/invalid → ''. One source for every
 * single-expression consumer (crew, departments) so relative values don't leak
 * into call sheets as raw `-30m` text.
 */
export function resolveCallExpression(raw: string | undefined | null, anchor: string): string {
  const parsed = parseTimeExpression(raw);
  if (parsed.kind === 'absolute') return parsed.time;
  if (parsed.kind === 'relative') return addMinutesToTime(anchor, parsed.minutes);
  return '';
}

/**
 * One crew slot's call time for a day (item 146). The chain is:
 *   day call → department pre-call resolves against it = DEPARTMENT call
 *            → the slot override resolves against the department call.
 * A missing / invalid department pre-call leaves the day call as the anchor;
 * an explicit `noCall` is handled by the caller (`resolveSlotCall`).
 */
export function resolveCrewCall(
  override: string | null | undefined,
  precall: string | null | undefined,
  dayCall: string,
): string {
  const deptCall = resolveCallExpression(precall, dayCall) || dayCall;
  if (override) {
    const t = resolveCallExpression(override, deptCall);
    if (t) return t;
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
}

/**
 * Computes every stage's call time for one element. The LAST stage in
 * `stageKeys` is the anchor (On Set) — its computed default is the element's
 * first scene call. Earlier stages walk backwards, each using its override
 * (absolute or relative) or its configured default lead. The anchor takes the
 * same overrides: absolute pins the time, relative measures from the
 * first-scene call — either re-bases the earlier stages.
 */
export function computeElementCallChain(
  stages: CallStageDef[],
  stageKeys: string[],
  anchor: string,
  overrides?: ElementCallTimes,
): Record<string, ResolvedCall> {
  const byKey = new Map(stages.map(s => [s.key, s]));
  // Order follows the CONFIGURED stage order (Call Times settings), not the
  // category's key list — reordering stages there reorders the chain (the last
  // stage is the anchor).
  const keySet = new Set(stageKeys);
  const ordered = stages.filter(s => keySet.has(s.key)).map(s => s.key);
  const out: Record<string, ResolvedCall> = {};
  if (ordered.length === 0) return out;

  let nextTime = anchor;
  for (let i = ordered.length - 1; i >= 0; i--) {
    const key = ordered[i];
    const override = (overrides as Record<string, string | undefined> | undefined)?.[key];
    const isAnchor = i === ordered.length - 1;

    if (isAnchor) {
      const parsed = parseTimeExpression(override);
      if (override && parsed.kind === 'absolute') {
        out[key] = { time: parsed.time, source: 'override', expr: override };
        nextTime = parsed.time;
      } else if (parsed.kind === 'relative') {
        // A relative override measures from the anchor (the first-scene call).
        const time = addMinutesToTime(anchor, parsed.minutes);
        out[key] = { time, source: 'override', expr: override };
        nextTime = time;
      } else {
        out[key] = { time: anchor, source: 'computed' };
        nextTime = anchor;
      }
      continue;
    }

    const expr = override ?? byKey.get(key)?.lead;
    const parsed = parseTimeExpression(expr);
    if (override && parsed.kind === 'absolute') {
      out[key] = { time: parsed.time, source: 'override', expr: override };
      nextTime = parsed.time;
    } else if (parsed.kind === 'relative') {
      const time = addMinutesToTime(nextTime, parsed.minutes);
      out[key] = { time, source: override ? 'override' : 'computed', expr: override };
      nextTime = time;
    } else {
      out[key] = { time: nextTime, source: 'computed' };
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
 * `30m after first scene call` when the stage is the chain anchor. Only an
 * actual absolute clock override (e.g. `12.30`) is a `Custom value`; unknown
 * stages/invalid text also fall back to `Custom value`, while blank/zero
 * expresses no override and falls back to the calculated description.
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
