/** Pure mention-editing helpers for the Violet composer (RM-522).
 * Controlled text with readable `@namespace:token` tokens + live bindings;
 * no rich-text editor, no raw token execution. */
import type { Project } from '../../../types';
import { captureSubjectRef, validateSubjectRef, type VioletSubjectRef } from '../bindings';
import { resolveCategoryWord, resolveDayNumber, resolveElementReference } from '../references';
import { snapshotSchedule } from '../project';
import { resolveDepartmentName, scenesByNumber } from '../queries';
import { dayHeading } from '../project';
import { departmentOrder } from '../../dayCrew';
import { activeBudgetVersion } from '../../budget/model';
import { approvedFieldKey, fieldPhraseForToken } from './fieldPhrases';
import { mentionNamespaceAlias, parseMentionQuery, suggestionToBinding } from './search';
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
  /** Approved `.field` suffix present on this mention, when any. */
  fieldKey?: string;
}

const SYNTAX_TOKEN_RE = /@(?:day|scene|cast|prop|set|element|crew|role|dept|location|line|account|global|field):[^\s@?!,;)]+/gi;

function clamp(value: number, length: number): number {
  return Math.max(0, Math.min(Math.trunc(value), length));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function isLiteralPayloadAt(text: string, at: number): boolean {
  const source = String(text ?? '');
  const command = /^(?:please\s+|pls\s+|kindly\s+)?(?:(?:add|put|write)\s+(?:a\s+)?note\s+(?:to|on|for)\b|(?:prepare|draft)\s+(?:a\s+|an\s+)?(?:day\s+)?location(?:\s+draft)?\s+for\b|(?:prepare|draft)\s+(?:a\s+|an\s+)?announcement(?:\s+draft)?\s+for\b)/i.exec(source);
  if (!command) return false;
  return clamp(at, source.length) >= command[0].length;
}

/** Active `@...` query at the caret (emails and pasted word@ tokens ignored). */
export function activeMentionAt(text: string, caret: number): ActiveMentionQuery | null {
  const source = String(text ?? '');
  const pos = clamp(caret, source.length);
  const before = source.slice(0, pos);
  const at = before.lastIndexOf('@');
  if (at < 0) return null;
  if (at > 0 && /[A-Za-z0-9._"'<>@-]/.test(before[at - 1])) return null;
  const raw = before.slice(at + 1);
  if (raw.includes('@') || /[\r\n]/.test(raw)) return null;
  if (!raw) return { start: at, end: pos, raw: '', query: '' };
  if (/\s$/.test(raw)) return null;
  // Spaces continue an explicit `namespace:query` or friendly `@day 1` search
  // (line/crew/location labels contain spaces); plain @ search closes on whitespace.
  if (/\s/.test(raw)) {
    const lead = /^([A-Za-z]+)(?::|\s)/.exec(raw);
    if (!lead || !mentionNamespaceAlias(lead[1])) return null;
  }
  if (!/^[A-Za-z0-9:_ .&'()/?!,;-]*$/.test(raw)) return null;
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
    const re = new RegExp(`(^|[\\s(])(${escapeRegExp(token)})(\\.[A-Za-z][A-Za-z0-9_]*)?(?=$|[\\s?!,;)]|\\.)`, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(source))) {
      const start = match.index + match[1].length;
      const suffix = match[3] || '';
      const end = start + token.length + suffix.length;
      if (taken.some(range => start < range.end && end > range.start)) continue;
      const fieldKey = suffix ? suffix.slice(1) : undefined;
      ranges.push({ start, end, token, bound: true, ...(fieldKey ? { fieldKey } : {}) });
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
    const suffix = /^\.([A-Za-z][A-Za-z0-9_]*)/.exec(source.slice(end));
    const fieldKey = suffix?.[1];
    const fullEnd = fieldKey ? end + suffix![0].length : end;
    if (taken.some(range => start < range.end && fullEnd > range.start)) continue;
    if (source.slice(start, end) !== token) continue;
    ranges.push({ start, end: fullEnd, token, bound: false, ...(fieldKey ? { fieldKey } : {}) });
    taken.push({ start, end: fullEnd });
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
  const needsSpace = after.length === 0 || !/^[\s?!,;.)]/.test(after);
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
  const rawBase = before.slice(0, dot);
  const baseText = rawBase.replace(/\s+$/, '');
  const owner = Object.entries(bindings)
    .sort((a, b) => b[0].length - a[0].length)
    .find(([token]) => baseText.endsWith(token) && (baseText.length === token.length || /[\s(]/.test(baseText[baseText.length - token.length - 1])));
  if (!owner) return null;
  const start = baseText.length === rawBase.length ? dot : baseText.length;
  return { start, end: pos, query: afterDot, baseToken: owner[0], binding: owner[1] };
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
  const needsSpace = after.length === 0 || !/^[\s?!,;.)]/.test(after);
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

function tokenTargetError(project: Project, token: string, ref: VioletSubjectRef): string | null {
  const m = /^@([A-Za-z]+):(.+)$/.exec(token);
  if (!m) return null;
  const [, namespace, arg] = m;
  if (ref.kind === 'day') {
    const dayMatch = /^@day:(\d{1,3})$/i.exec(token);
    if (!dayMatch) return 'That day reference is no longer valid. Choose it again.';
    const day = resolveDayNumber(snapshotSchedule(project), Number(dayMatch[1]));
    return day?.date === ref.id ? null : 'That shoot day changed day number or was removed. Choose it again.';
  }
  if (ref.kind === 'scene') {
    const argValue = arg.trim();
    const byNumber = scenesByNumber(project, argValue);
    const byId = (project.scenes || []).filter(scene => scene.id === argValue);
    const candidates = byNumber.length ? byNumber : byId;
    if (candidates.length > 1) return 'That scene reference is now ambiguous. Choose it again.';
    if (candidates.length === 1 && candidates[0].id === ref.id) return null;
    return 'That scene was renumbered, renamed or removed. Choose it again.';
  }
  if (ref.kind === 'element') {
    let elementArg = arg.trim();
    let tokenCategory: string | undefined;
    if (namespace === 'element' && elementArg.includes(':')) {
      const idx = elementArg.indexOf(':');
      tokenCategory = elementArg.slice(0, idx);
      elementArg = elementArg.slice(idx + 1);
    }
    const category = tokenCategory || ref.category || (namespace === 'prop' ? 'props' : namespace === 'set' ? 'set' : namespace === 'cast' ? 'cast' : 'element');
    const resolved = resolveElementReference(project, elementArg, { category });
    if (resolved.kind === 'ambiguous') return 'That element reference is now ambiguous. Choose it again.';
    if (resolved.kind === 'not_found') return 'That element was renamed, renumbered or removed. Choose it again.';
    return resolved.ref.key === String(ref.id) ? null : 'That element was renamed, renumbered or removed. Choose it again.';
  }
  if (ref.kind === 'crew') {
    const people: { id: string; name: string }[] = [];
    for (const list of Object.values(project.crew || {})) {
      for (const person of Array.isArray(list) ? list : []) people.push({ id: String(person.id), name: String(person.name || '') });
    }
    const wanted = arg.trim().toLowerCase();
    const matches = people.filter(person => person.id.toLowerCase() === wanted || person.name.trim().toLowerCase() === wanted);
    if (matches.length !== 1 || matches[0].id !== String(ref.id)) {
      return matches.length > 1 ? 'That crew name is now ambiguous. Choose the person again.' : 'That crew person was renamed or removed. Choose it again.';
    }
    return null;
  }
  if (ref.kind === 'role') {
    const compact = arg.trim().toLowerCase();
    const compactKey = compact.replace(/[^a-z0-9]/g, '');
    const matches = (project.crewRoles || []).filter(role =>
      role.label.trim().toLowerCase() === compact || role.key.toLowerCase() === compact || role.key.toLowerCase() === compactKey);
    return matches.length === 1 && matches[0].key === ref.id ? null : 'That crew role changed or was removed. Choose it again.';
  }
  if (ref.kind === 'department') {
    const resolution = resolveDepartmentName(project, arg.trim());
    return resolution.kind === 'resolved' && resolution.name === ref.id ? null : 'That department changed or was removed. Choose it again.';
  }
  if (ref.kind === 'location') {
    const wanted = arg.trim().toLowerCase();
    const matches = (project.locations || []).filter(location =>
      String(location.id).toLowerCase() === wanted || String(location.name || '').trim().toLowerCase() === wanted);
    if (matches.length !== 1 || String(matches[0].id) !== String(ref.id)) {
      return matches.length > 1 ? 'That location name is now ambiguous. Choose it again.' : 'That location was renamed or removed. Choose it again.';
    }
    return null;
  }
  if (ref.kind === 'budgetLine') {
    const version = project.budget ? activeBudgetVersion(project.budget) : undefined;
    if (!version) return 'That budget version is no longer active. Choose the line again.';
    const wanted = arg.trim().toLowerCase();
    const byId = (version.lines || []).find(line => line.id.toLowerCase() === wanted);
    if (byId) return byId.id === ref.id ? null : 'That budget line was replaced. Choose it again.';
    const byLabel = (version.lines || []).filter(line => String(line.description || '').trim().toLowerCase() === wanted);
    if (byLabel.length !== 1 || byLabel[0].id !== ref.id) {
      return byLabel.length > 1 ? 'That budget line name is now ambiguous. Choose the line again.' : 'That budget line was renamed or removed. Choose it again.';
    }
    return null;
  }
  if (ref.kind === 'budgetAccount') {
    const wanted = arg.trim().toLowerCase();
    const matches = (project.budget?.accounts || []).filter(account =>
      [account.id, account.name, account.number].some(value => String(value || '').trim().toLowerCase() === wanted));
    if (matches.length !== 1 || matches[0].id !== ref.id) {
      return matches.length > 1 ? 'That budget account is now ambiguous. Choose it again.' : 'That budget account was renamed or removed. Choose it again.';
    }
    return null;
  }
  if (ref.kind === 'global') {
    const wanted = arg.trim().toLowerCase();
    const matches = (project.budget?.globals || []).filter(global =>
      String(global.id).toLowerCase() === wanted || String(global.symbol || '').trim().toLowerCase() === wanted);
    if (matches.length !== 1 || matches[0].id !== ref.id) {
      return matches.length > 1 ? 'That budget global is now ambiguous. Choose it again.' : 'That budget global was renamed or removed. Choose it again.';
    }
    return null;
  }
  if (ref.kind === 'field') {
    const tokenScoped = arg.trim().toLowerCase();
    const refScoped = ref.id.trim().toLowerCase();
    return tokenScoped === refScoped || tokenScoped === refScoped.replace(':', '.') ? null : 'That field reference changed. Choose it again.';
  }
  return null;
}

export interface MentionValidationResult {
  ok: boolean;
  bindings: Record<string, VioletSubjectRef>;
  invalid: { token: string; reason: string }[];
}

/** Resolve a typed/pasted syntactic token to its live canonical target so an
 *  unbound mention is validated instead of silently executing stale text. */
function resolveUnboundToken(project: Project, token: string, scopeKey: string): { ok: true; ref: VioletSubjectRef } | { ok: false; reason: string } {
  const m = /^@([A-Za-z]+):(.+)$/.exec(token);
  if (!m) return { ok: false, reason: 'That mention is not a recognised token.' };
  const namespace = m[1].toLowerCase();
  const arg = m[2].trim();
  const capture = (ref: Omit<VioletSubjectRef, 'projectId' | 'scopeKey'>) => ({ ok: true as const, ref: captureSubjectRef(ref, project, scopeKey) });
  if (namespace === 'day') {
    const day = resolveDayNumber(snapshotSchedule(project), Number(arg));
    if (!day) return { ok: false, reason: 'That shoot day is not in the active schedule. Choose it again.' };
    return capture({ kind: 'day', id: day.date, label: dayHeading(day) });
  }
  if (namespace === 'scene') {
    const byNumber = scenesByNumber(project, arg);
    const byId = (project.scenes || []).filter(scene => scene.id === arg);
    const matches = byNumber.length ? byNumber : byId;
    if (matches.length > 1) return { ok: false, reason: 'That scene reference is ambiguous. Choose it again.' };
    if (!matches[0]) return { ok: false, reason: 'That scene is not in the project. Choose it again.' };
    const scene = matches[0];
    return capture({ kind: 'scene', id: scene.id, label: `Scene ${scene.sceneNumber || '?'}` });
  }
  if (namespace === 'crew') {
    const people: { id: string; name: string }[] = [];
    for (const list of Object.values(project.crew || {})) {
      for (const person of Array.isArray(list) ? list : []) people.push({ id: String(person.id), name: String(person.name || '') });
    }
    const wanted = arg.toLowerCase();
    const matches = people.filter(person => person.id.toLowerCase() === wanted || person.name.trim().toLowerCase() === wanted);
    if (matches.length !== 1) return { ok: false, reason: matches.length > 1 ? 'That crew name is ambiguous. Choose the person again.' : 'That crew person is not in the roster. Choose them again.' };
    return capture({ kind: 'crew', id: matches[0].id, label: matches[0].name });
  }
  if (namespace === 'role') {
    const matches = (project.crewRoles || []).filter(role => role.label.trim().toLowerCase() === arg.toLowerCase()
      || role.key.toLowerCase() === arg.toLowerCase()
      || role.key.toLowerCase() === arg.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (matches.length !== 1) return { ok: false, reason: 'That crew role is ambiguous or missing. Choose it again.' };
    return capture({ kind: 'role', id: matches[0].key, label: matches[0].label });
  }
  if (namespace === 'dept') {
    const resolution = resolveDepartmentName(project, arg);
    if (resolution.kind !== 'resolved') return { ok: false, reason: 'That department is not in the crew roster.' };
    return capture({ kind: 'department', id: resolution.name, label: resolution.name });
  }
  if (namespace === 'location') {
    const matches = (project.locations || []).filter(location => String(location.name || '').trim().toLowerCase() === arg.toLowerCase()
      || String(location.id).toLowerCase() === arg.toLowerCase());
    if (matches.length !== 1) return { ok: false, reason: matches.length > 1 ? 'That location name is ambiguous. Choose it again.' : 'That location is not in the project.' };
    return capture({ kind: 'location', id: matches[0].id, label: matches[0].name || matches[0].id });
  }
  if (namespace === 'line') {
    const version = project.budget ? activeBudgetVersion(project.budget) : undefined;
    if (!version) return { ok: false, reason: 'No active budget version.' };
    const byId = (version.lines || []).find(line => line.id === arg);
    const byLabel = (version.lines || []).filter(line => String(line.description || '').trim().toLowerCase() === arg.toLowerCase());
    const line = byId || (byLabel.length === 1 ? byLabel[0] : undefined);
    if (!line) return { ok: false, reason: byLabel.length > 1 ? 'That budget line name is ambiguous. Choose it again.' : 'That budget line is not in the active version.' };
    return capture({ kind: 'budgetLine', id: line.id, label: line.description || line.id, extra: { versionId: version.id } });
  }
  if (namespace === 'account') {
    const matches = (project.budget?.accounts || []).filter(account => String(account.id) === arg
      || String(account.name || '').trim().toLowerCase() === arg.toLowerCase());
    if (matches.length !== 1) return { ok: false, reason: 'That budget account is ambiguous or missing. Choose it again.' };
    return capture({ kind: 'budgetAccount', id: matches[0].id, label: `${matches[0].number || ''} ${matches[0].name}`.trim() });
  }
  if (namespace === 'global') {
    const matches = (project.budget?.globals || []).filter(global => String(global.id) === arg || String(global.symbol || '').toLowerCase() === arg.toLowerCase());
    if (matches.length !== 1) return { ok: false, reason: 'That budget global is ambiguous or missing. Choose it again.' };
    return capture({ kind: 'global', id: matches[0].id, label: matches[0].symbol });
  }
  if (namespace === 'field') {
    const scoped = arg.replace('.', ':');
    return capture({ kind: 'field', id: scoped, label: scoped, extra: (() => { const [scope, key] = scoped.split(':'); return scope && key ? { scope, key } : undefined; })() });
  }
  if (['cast', 'prop', 'set', 'element'].includes(namespace)) {
    let elementArg = arg;
    let category: string;
    if (namespace === 'element' && elementArg.includes(':')) {
      const idx = elementArg.indexOf(':');
      const rawCategory = elementArg.slice(0, idx);
      category = resolveCategoryWord(project, rawCategory) || rawCategory;
      elementArg = elementArg.slice(idx + 1);
    } else {
      category = namespace === 'cast' ? 'cast' : namespace === 'prop' ? 'props' : namespace === 'set' ? 'set' : 'element';
    }
    const resolved = resolveElementReference(project, elementArg, { category });
    if (resolved.kind === 'ambiguous') return { ok: false, reason: 'That element reference is ambiguous. Choose it again.' };
    if (resolved.kind === 'not_found') return { ok: false, reason: resolved.message };
    return capture({ kind: 'element', id: resolved.ref.key, label: resolved.ref.name, category: resolved.ref.category });
  }
  return { ok: false, reason: 'That mention is not a recognised token.' };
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
  const ranges = mentionRanges(text, bindings);
  const extraFields: { token: string; fieldKey: string }[] = [];
  if (project) {
    for (const range of ranges) {
      if (range.bound || range.token in reconciled) continue;
      let token = range.token;
      let fieldKey = range.fieldKey;
      let resolved = resolveUnboundToken(project, token, scopeKey);
      // A pasted subject with a `.field` suffix arrives as one regex run
      // (e.g. `@day:1.dayDate`); split the suffix only when the whole token
      // does not itself resolve. `@field:scope.key` keeps its own dot syntax.
      if ('reason' in resolved && !fieldKey && !/^@field:/i.test(token)) {
        const suffix = /^(.*?)\.([A-Za-z][A-Za-z0-9_]*)$/.exec(token);
        if (suffix && suffix[1].length > 1) {
          const baseResolved = resolveUnboundToken(project, suffix[1], scopeKey);
          if (!('reason' in baseResolved)) {
            token = suffix[1];
            fieldKey = suffix[2];
            resolved = baseResolved;
          }
        }
      }
      if ('reason' in resolved) {
        invalid.push({ token: range.token, reason: resolved.reason });
        continue;
      }
      reconciled[token] = resolved.ref;
      if (fieldKey) extraFields.push({ token, fieldKey });
    }
  }
  for (const [token, ref] of Object.entries(reconciled)) {
    const check = validateSubjectRef(project, scopeKey, ref);
    if (!check.ok) {
      invalid.push({ token, reason: 'reason' in check ? check.reason : 'Choose it again.' });
      continue;
    }
    const tokenError = project ? tokenTargetError(project, token, ref) : null;
    if (tokenError) {
      invalid.push({ token, reason: tokenError });
      continue;
    }
    const fields = [
      ...ranges.filter(range => range.token === token && range.fieldKey).map(range => range.fieldKey!),
      ...extraFields.filter(item => item.token === token).map(item => item.fieldKey),
    ];
    for (const fieldKey of fields) {
      const approved = approvedFieldKey(ref.kind, ref.category, fieldKey);
      if (!approved || fieldPhraseForToken(mentionTokenNamespaceForField(ref), fieldKey) === null) {
        invalid.push({ token: `${token}.${fieldKey}`, reason: `“${fieldKey}” is not an available field on that reference. Choose a suggested field.` });
      }
    }
  }
  return { ok: invalid.length === 0, bindings: reconciled, invalid };
}

function mentionTokenNamespaceForField(ref: VioletSubjectRef): string {
  if (ref.kind === 'element') {
    if (ref.category === 'props') return 'prop';
    if (ref.category === 'set') return 'set';
    if (ref.category === 'cast') return 'cast';
    return 'element';
  }
  return ref.kind;
}

export function mentionValidationMessage(invalid: { token: string; reason: string }[]): string {
  if (!invalid.length) return '';
  const first = invalid[0];
  return `${first.token} — ${first.reason} Choose the reference again before sending.`;
}
