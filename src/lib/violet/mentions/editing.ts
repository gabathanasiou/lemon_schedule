/** Pure mention-editing helpers for the Violet composer (RM-522).
 * Controlled text with readable `@namespace:token` tokens + live bindings;
 * no rich-text editor, no raw token execution. */
import type { Project } from '../../../types';
import { validateSubjectRef, type VioletSubjectRef } from '../bindings';
import { approvedFieldKey } from './fieldPhrases';
import { parseMentionQuery, suggestionToBinding } from './search';
import type { MentionFieldSuggestion, MentionNamespace, MentionSuggestion } from './types';

export type MentionBindings = Readonly<Record<string, VioletSubjectRef>>;

export interface ActiveMentionQuery {
  start: number;
  end: number;
  raw: string;
  namespace?: MentionNamespace;
  query: string;
}

export interface MentionRange {
  start: number;
  end: number;
  token: string;
  bound: boolean;
}

const SYNTAX_TOKEN_RE = /@(?:day|scene|cast|prop|set|element|crew|role|dept|location|line|account|global|field):[^\s@?!,;)]+/gi;

function clamp(value: number, length: number): number {
  return Math.max(0, Math.min(Math.trunc(value), length));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isLiteralPayloadAt(text: string, at: number): boolean {
  const command = /^(?:add|put|write|prepare|draft)\s+(?:a\s+)?(?:note|announcement)\b/i.exec(text);
  if (!command) return false;
  const separator = /(?::|\bsaying\b|\bsays?\b|\bthat\s+says\b|[-–])/i.exec(text.slice(command[0].length, at));
  return !!separator;
}

/** Active `@...` query at the caret (emails and pasted word@ tokens ignored). */
export function activeMentionAt(text: string, caret: number): ActiveMentionQuery | null {
  const source = String(text ?? '');
  const pos = clamp(caret, source.length);
  const before = source.slice(0, pos);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && /[A-Za-z0-9._-]/.test(before[at - 1])) return null;
  const raw = before.slice(at + 1);
  if (raw.includes('@') || /[\r\n]/.test(raw)) return null;
  if (!raw) return { start: at, end: pos, raw: '', query: '' };
  if (/\s$/.test(raw)) return null;
  // Spaces are only part of an explicit `namespace:query` search (line/crew/
  // location labels contain spaces); plain @ search closes on whitespace.
  if (/\s/.test(raw) && !/^[a-z]+:/i.test(raw)) return null;
  if (!/^[A-Za-z0-9:_ .&'()/-]*$/.test(raw)) return null;
  // Trim trailing punctuation that is sentence punctuation rather than a token.
  let end = pos;
  let queryPart = raw;
  while (/[.,;?!)]$/.test(queryPart)) {
    queryPart = queryPart.slice(0, -1);
    end -= 1;
  }
  if (!queryPart) return null;
  const parsed = parseMentionQuery(`@${queryPart}`);
  return { start: at, end, raw: queryPart, ...(parsed.namespace ? { namespace: parsed.namespace } : {}), query: parsed.query };
}

/** Every mention token range in the draft: bound tokens first (longest win),
 * then syntactic `@namespace:token` runs. */
export function mentionRanges(text: string, bindings: MentionBindings = {}): MentionRange[] {
  const source = String(text ?? '');
  const ranges: MentionRange[] = [];
  const taken: { start: number; end: number }[] = [];
  const tokens = Object.keys(bindings).sort((a, b) => b.length - a.length);
  for (const token of tokens) {
    if (!token) continue;
    const re = new RegExp(`(^|[\\s(])(${escapeRegExp(token)})(?=$|[\\s?!,;)]|\\.)`, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(source))) {
      const start = match.index + match[1].length;
      const end = start + token.length;
      if (taken.some(range => start < range.end && end > range.start)) continue;
      ranges.push({ start, end, token, bound: true });
      taken.push({ start, end });
      if (re.lastIndex <= start) re.lastIndex = end;
    }
  }
  SYNTAX_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SYNTAX_TOKEN_RE.exec(source))) {
    let token = match[0];
    const start = match.index;
    let end = start + token.length;
    while (/[.]$/.test(token)) {
      token = token.slice(0, -1);
      end -= 1;
    }
    if (taken.some(range => start < range.end && end > range.start)) continue;
    if (source.slice(start, end) !== token) continue;
    ranges.push({ start, end, token, bound: false });
    taken.push({ start, end });
  }
  return ranges.sort((a, b) => a.start - b.start);
}

export interface MentionRangeEdit {
  text: string;
  caret: number;
  bindings: Record<string, VioletSubjectRef>;
  removed?: string;
}

function boundMap(bindings: MentionBindings): Record<string, VioletSubjectRef> {
  return { ...bindings };
}

/** Backspace at the end of a mention / Delete at its start removes the whole
 * token and its binding so manual edits unbind safely. */
export function editMention(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  key: 'Backspace' | 'Delete',
  bindings: MentionBindings = {},
): MentionRangeEdit | null {
  const source = String(text ?? '');
  const start = clamp(selectionStart, source.length);
  const end = clamp(selectionEnd, source.length);
  const ranges = mentionRanges(source, bindings);
  if (start !== end) {
    const hit = ranges.find(range => range.start < end && range.end > start);
    if (!hit) return null;
    const nextText = source.slice(0, start) + source.slice(end);
    const nextBindings = boundMap(bindings);
    if (hit.bound) delete nextBindings[hit.token];
    return { text: nextText, caret: start, bindings: reconcileMentionBindings(nextText, nextBindings), ...(hit.bound ? { removed: hit.token } : {}) };
  }
  const hit = key === 'Backspace'
    ? ranges.find(range => range.end === start)
    : ranges.find(range => range.start === start);
  if (!hit) return null;
  const nextText = source.slice(0, hit.start) + source.slice(hit.end);
  const nextBindings = boundMap(bindings);
  if (hit.bound) delete nextBindings[hit.token];
  return { text: nextText, caret: hit.start, bindings: reconcileMentionBindings(nextText, nextBindings), ...(hit.bound ? { removed: hit.token } : {}) };
}

/** Arrow steps across a whole token atomically (Shift selects it). */
export function arrowMentionSelection(
  text: string,
  selectionStart: number,
  selectionEnd: number,
  key: 'ArrowLeft' | 'ArrowRight',
  shift: boolean,
  bindings: MentionBindings = {},
): { start: number; end: number } | null {
  const source = String(text ?? '');
  const start = clamp(selectionStart, source.length);
  const end = clamp(selectionEnd, source.length);
  const ranges = mentionRanges(source, bindings).filter(range => range.bound);
  if (shift) {
    if (start !== end) return null;
    if (key === 'ArrowLeft') {
      const hit = ranges.find(range => range.end === start);
      return hit ? { start: hit.start, end: hit.end } : null;
    }
    const hit = ranges.find(range => range.start === start);
    return hit ? { start: hit.start, end: hit.end } : null;
  }
  if (start !== end) return null;
  if (key === 'ArrowLeft') {
    const hit = ranges.find(range => range.end === start || (start > range.start && start < range.end));
    return hit ? { start: hit.start, end: hit.start } : null;
  }
  const hit = ranges.find(range => range.start === start || (start > range.start && start < range.end));
  return hit ? { start: hit.end, end: hit.end } : null;
}

export interface MentionInsertResult {
  text: string;
  caret: number;
  bindings: Record<string, VioletSubjectRef>;
  token: string;
}

/** Replace an active @ query with the selected suggestion token + space and
 * capture its canonical scope-bound reference. */
export function applyMentionSuggestion(
  text: string,
  range: { start: number; end: number },
  suggestion: MentionSuggestion,
  project: Project,
  scopeKey: string,
  bindings: MentionBindings = {},
): MentionInsertResult {
  const source = String(text ?? '');
  const start = clamp(range.start, source.length);
  const end = Math.max(start, clamp(range.end, source.length));
  const token = suggestion.token;
  const after = source.slice(end);
  const needsSpace = after.length > 0 && !/^[\s?!,;)]/.test(after);
  const inserted = `${token}${needsSpace ? ' ' : ''}`;
  const nextText = source.slice(0, start) + inserted + after;
  const nextBindings = { ...bindings, [token]: suggestionToBinding(suggestion, project, scopeKey) };
  return {
    text: nextText,
    caret: start + inserted.length,
    bindings: nextBindings,
    token,
  };
}

export interface MentionFieldQuery {
  start: number;
  end: number;
  query: string;
  baseToken: string;
  binding: VioletSubjectRef;
}

/** Active `.` attribute completion immediately after a bound mention token. */
export function fieldCompletionAt(text: string, caret: number, bindings: MentionBindings = {}): MentionFieldQuery | null {
  const source = String(text ?? '');
  const pos = clamp(caret, source.length);
  const before = source.slice(0, pos);
  const dot = before.lastIndexOf('.');
  if (dot <= 0) return null;
  const afterDot = before.slice(dot + 1);
  if (!/^[A-Za-z0-9_]*$/.test(afterDot)) return null;
  const baseText = before.slice(0, dot);
  const owner = Object.entries(bindings)
    .sort((a, b) => b[0].length - a[0].length)
    .find(([token]) => baseText.endsWith(token) && (baseText.length === token.length || /[\s(]/.test(baseText[baseText.length - token.length - 1])));
  if (!owner) return null;
  return { start: dot, end: pos, query: afterDot, baseToken: owner[0], binding: owner[1] };
}

/** Field suggestions after a bound subject: only Violet's approved
 * relationships, already disclosure-filtered by the mention catalog. */
export function approvedFieldSuggestions(
  fields: MentionFieldSuggestion[],
  binding: VioletSubjectRef,
  query = '',
): MentionFieldSuggestion[] {
  const needle = query.trim().toLowerCase();
  return fields
    .filter(field => approvedFieldKey(binding.kind, binding.category, field.key) !== null)
    .filter(field => !needle
      || field.label.toLowerCase().includes(needle)
      || field.key.toLowerCase().includes(needle)
      || field.scopedId.toLowerCase().includes(needle));
}

export function applyFieldSuggestion(
  text: string,
  range: { start: number; end: number },
  field: MentionFieldSuggestion,
): MentionInsertResultLike {
  const source = String(text ?? '');
  const start = clamp(range.start, source.length);
  const end = Math.max(start, clamp(range.end, source.length));
  const replacement = `.${field.key}`;
  const after = source.slice(end);
  const needsSpace = after.length > 0 && !/^[\s?!,;)]/.test(after);
  const inserted = `${replacement}${needsSpace ? ' ' : ''}`;
  return {
    text: source.slice(0, start) + inserted + after,
    caret: start + inserted.length,
    fieldToken: `${field.key}`,
  };
}

export interface MentionInsertResultLike {
  text: string;
  caret: number;
  fieldToken: string;
}

/** Drop bindings whose token no longer appears in the draft (manual edit/paste). */
export function reconcileMentionBindings(text: string, bindings: MentionBindings): Record<string, VioletSubjectRef> {
  const source = String(text ?? '');
  const ranges = mentionRanges(source, bindings);
  const present = new Set(ranges.filter(range => range.bound).map(range => range.token));
  const next: Record<string, VioletSubjectRef> = {};
  for (const [token, ref] of Object.entries(bindings)) {
    if (present.has(token)) next[token] = ref;
  }
  return next;
}

export interface MentionValidationResult {
  ok: boolean;
  bindings: Record<string, VioletSubjectRef>;
  invalid: { token: string; reason: string }[];
}

/** Live revalidation against the open project/scope before Send/Review. */
export function validateMentionBindings(
  text: string,
  bindings: MentionBindings,
  project: Project | null,
  scopeKey: string,
): MentionValidationResult {
  const reconciled = reconcileMentionBindings(text, bindings);
  const invalid: { token: string; reason: string }[] = [];
  for (const [token, ref] of Object.entries(reconciled)) {
    const check = validateSubjectRef(project, scopeKey, ref);
    if (!check.ok) invalid.push({ token, reason: 'reason' in check ? check.reason : 'Choose it again.' });
  }
  return { ok: invalid.length === 0, bindings: reconciled, invalid };
}

export function mentionValidationMessage(invalid: { token: string; reason: string }[]): string {
  if (!invalid.length) return '';
  const first = invalid[0];
  return `${first.token} — ${first.reason} Choose the reference again before sending.`;
}
