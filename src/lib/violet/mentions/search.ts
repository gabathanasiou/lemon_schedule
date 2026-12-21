/** Search + binding helpers for the headless mention catalog (RM-517/522). */
import type { Project } from '../../../types';
import { captureSubjectRef, validateSubjectRef, type VioletSubjectRef } from '../bindings';
import { buildVioletQueryContext, type VioletQueryContext } from '../query/context';
import { buildMentionCatalog, fieldMentionSuggestions } from './catalog';
import type { MentionNamespace, MentionSuggestion } from './types';

const NAMESPACE_ALIASES: Record<string, MentionNamespace> = {
  day: 'day', days: 'day',
  scene: 'scene', scenes: 'scene',
  cast: 'cast',
  prop: 'prop', props: 'prop',
  set: 'set', sets: 'set',
  element: 'element', elements: 'element',
  crew: 'crew', person: 'crew',
  role: 'role', roles: 'role',
  dept: 'dept', department: 'dept', departments: 'dept',
  location: 'location', locations: 'location',
  line: 'line', lines: 'line',
  account: 'account', accounts: 'account',
  global: 'global', globals: 'global',
  field: 'field', fields: 'field',
};

export interface ParsedMentionQuery {
  namespace?: MentionNamespace;
  query: string;
}

/** Parse `@namespace:query` or plain `@query` while typing. */
export function parseMentionQuery(raw: string): ParsedMentionQuery {
  const text = raw.replace(/^@/, '').trim();
  const split = /^([A-Za-z]+):(.*)$/.exec(text);
  if (split && NAMESPACE_ALIASES[split[1].toLowerCase()]) {
    return { namespace: NAMESPACE_ALIASES[split[1].toLowerCase()], query: split[2].trim() };
  }
  return { query: text };
}

export interface MentionSearchOptions {
  namespace?: MentionNamespace;
  limit?: number;
  project?: Project;
  ctx?: VioletQueryContext;
}

/** Deterministic bounded search over project mentions (fields included). */
export function searchMentions(raw: string, options: MentionSearchOptions = {}): MentionSuggestion[] {
  const project = options.project || options.ctx?.project;
  if (!project) return [];
  const ctx = options.ctx || buildVioletQueryContext(project);
  const parsed = parseMentionQuery(raw);
  const namespace = options.namespace || parsed.namespace;
  const needle = parsed.query.trim().toLowerCase();
  const limit = Math.max(1, Math.min(options.limit ?? 20, 100));
  const catalog = namespace === 'field'
    ? fieldMentionSuggestions(ctx)
    : [...buildMentionCatalog(ctx), ...(namespace ? [] : fieldMentionSuggestions(ctx))];
  // (Field suggestions are always scope-qualified in their typed token.)
  const matches = catalog.filter(item => {
    if (namespace && item.namespace !== namespace) return false;
    if (namespace === 'cast' && item.namespace !== 'cast') return false;
    if (!needle) return true;
    return `${item.label} ${item.token} ${item.detail || ''} ${item.id}`.toLowerCase().includes(needle);
  });
  const groupOrder = new Map<string, number>();
  const ordered = matches.map((item, index) => {
    if (!groupOrder.has(item.group)) groupOrder.set(item.group, groupOrder.size);
    const label = item.label.toLowerCase();
    const score = label === needle ? 0 : label.startsWith(needle) ? 1 : 2;
    return { item, score, group: groupOrder.get(item.group)!, index };
  }).sort((a, b) => a.score - b.score || a.group - b.group || a.index - b.index);
  return ordered.slice(0, limit).map(entry => entry.item);
}

export function suggestionToBinding(suggestion: MentionSuggestion, project: Project, scopeKey: string): VioletSubjectRef {
  return captureSubjectRef({
    kind: suggestion.kind,
    id: suggestion.id,
    label: suggestion.label,
    ...(suggestion.category ? { category: suggestion.category } : {}),
    ...(suggestion.extra ? { extra: suggestion.extra } : {}),
  }, project, scopeKey);
}

export function resolveBoundMention(
  binding: VioletSubjectRef,
  project: Project | null,
  scopeKey: string,
): { ok: true; label: string } | { ok: false; reason: string } {
  return validateSubjectRef(project, scopeKey, binding);
}

/** Canonical readable token for a binding (labels never used as identity). */
export function mentionTokenFor(suggestion: MentionSuggestion): string {
  return suggestion.token;
}
