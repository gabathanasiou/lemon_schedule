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

/** Namespace for a leading mention word (`@day`, `@day 1`, `@cast:MARA`). */
export function mentionNamespaceAlias(word: string): MentionNamespace | undefined {
  return NAMESPACE_ALIASES[word.trim().toLowerCase()];
}

/** Parse `@namespace:query`, `@namespace query` (friendly space form) or a
 * lone namespace alias while typing. */
export function parseMentionQuery(raw: string): ParsedMentionQuery {
  const text = raw.replace(/^@/, '').trim();
  const split = /^([A-Za-z]+)(?::|\s+)(.*)$/.exec(text);
  if (split) {
    const namespace = NAMESPACE_ALIASES[split[1].toLowerCase()];
    if (namespace) return { namespace, query: split[2].trim() };
  }
  const alias = NAMESPACE_ALIASES[text.toLowerCase()];
  if (alias) return { namespace: alias, query: '' };
  return { query: text };
}

export interface MentionSearchOptions {
  namespace?: MentionNamespace;
  limit?: number;
  project?: Project;
  ctx?: VioletQueryContext;
  /** Spread results round-robin across groups so one long group (e.g. 30
   *  shoot days) never crowds every other category out of the menu. */
  balanced?: boolean;
  /** Optional cap of rows per group (applied before balancing). */
  perGroup?: number;
}

export interface MentionSearchResult {
  items: MentionSuggestion[];
  counts: Record<string, number>;
}

/** Deterministic bounded search over project mentions (fields included). */
export function searchMentionsWithCounts(raw: string, options: MentionSearchOptions = {}): MentionSearchResult {
  const project = options.project || options.ctx?.project;
  if (!project) return { items: [], counts: {} };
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
    const wordMatch = !!needle && new RegExp(`(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^a-z0-9])`, 'i').test(label);
    const score = label === needle ? 0 : label.startsWith(needle) || wordMatch ? 1 : 2;
    return { item, score, group: groupOrder.get(item.group)!, index };
  }).sort((a, b) => a.score - b.score || a.group - b.group || a.index - b.index);
  const counts: Record<string, number> = {};
  for (const entry of ordered) counts[entry.item.group] = (counts[entry.item.group] || 0) + 1;
  if (!options.balanced) return { items: ordered.slice(0, limit).map(entry => entry.item), counts };
  const buckets = new Map<string, MentionSuggestion[]>();
  for (const entry of ordered) {
    const key = entry.item.group;
    const bucket = buckets.get(key) || [];
    if (options.perGroup === undefined || bucket.length < options.perGroup) bucket.push(entry.item);
    buckets.set(key, bucket);
  }
  const orderedBuckets = [...buckets.values()];
  const items: MentionSuggestion[] = [];
  let cursor = 0;
  while (items.length < limit) {
    let added = false;
    for (const bucket of orderedBuckets) {
      if (cursor < bucket.length) {
        items.push(bucket[cursor]);
        added = true;
        if (items.length >= limit) break;
      }
    }
    if (!added) break;
    cursor += 1;
  }
  return { items, counts };
}

export function searchMentions(raw: string, options: MentionSearchOptions = {}): MentionSuggestion[] {
  return searchMentionsWithCounts(raw, options).items;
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
