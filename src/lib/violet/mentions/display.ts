/** Readable display segments for submitted user text containing mention tokens
 * (`@day:2.dayDate` → [Day 2 chip][Date chip]). The session still receives the
 * canonical token text; this only powers the user bubble. */
import type { Project } from '../../../types';
import { buildVioletQueryContext } from '../query/context';
import { buildMentionCatalog, fieldMentionSuggestions, fieldsForMentionSubject } from './catalog';
import type { MentionSuggestion } from './types';

export type VioletDisplayPart =
  | { kind: 'text'; text: string }
  | { kind: 'chip'; label: string; nested?: boolean };

export function splitMentionDisplay(text: string, project: Project): VioletDisplayPart[] {
  const source = String(text ?? '');
  if (!source.includes('@')) return [{ kind: 'text', text: source }];
  const ctx = buildVioletQueryContext(project);
  const byToken = new Map<string, MentionSuggestion>();
  for (const item of [...buildMentionCatalog(ctx), ...fieldMentionSuggestions(ctx)]) byToken.set(item.token, item);
  const tokens = [...byToken.keys()].sort((a, b) => b.length - a.length);
  const fieldLabels = new Map<string, string>();
  const fieldLabelFor = (baseToken: string, fieldKey: string): string => {
    const cacheKey = `${baseToken}\u0000${fieldKey}`;
    const cached = fieldLabels.get(cacheKey);
    if (cached) return cached;
    const item = byToken.get(baseToken);
    const label = item
      ? fieldsForMentionSubject(ctx, item.kind, item.category).find(field => field.key === fieldKey)?.label || fieldKey
      : fieldKey;
    fieldLabels.set(cacheKey, label);
    return label;
  };

  const parts: VioletDisplayPart[] = [];
  let textStart = 0;
  let index = 0;
  while (index < source.length) {
    const at = source.indexOf('@', index);
    if (at < 0) break;
    if (at > 0 && /[A-Za-z0-9._"'<>@-]/.test(source[at - 1])) {
      index = at + 1;
      continue;
    }
    const token = tokens.find(candidate => source.startsWith(candidate, at)
      && (at + candidate.length === source.length || /[\s?!,;.)\]]/.test(source[at + candidate.length])));
    if (!token) {
      index = at + 1;
      continue;
    }
    const item = byToken.get(token)!;
    if (at > textStart) parts.push({ kind: 'text', text: source.slice(textStart, at) });
    parts.push({ kind: 'chip', label: item.label });
    let end = at + token.length;
    if (!token.startsWith('@field:')) {
      const suffix = /^\.([A-Za-z][A-Za-z0-9_]*)/.exec(source.slice(end));
      if (suffix) {
        parts.push({ kind: 'chip', label: fieldLabelFor(token, suffix[1]), nested: true });
        end += suffix[0].length;
      }
    }
    textStart = end;
    index = end;
  }
  if (textStart < source.length) parts.push({ kind: 'text', text: source.slice(textStart) });
  return parts.length ? parts : [{ kind: 'text', text: source }];
}
