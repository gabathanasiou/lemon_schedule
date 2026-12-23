/**
 * Violet knowledge answers (RM-542) — the ONE help/wiki lookup path.
 * One structured ranker decides ranking, confidence and ambiguity; this module
 * only shapes the reply and resolves "Do you mean…?" choices. Read-only.
 */
import { placeLabel, type AppPlace } from '../appNav';
import {
  ALL_HELP_KINDS,
  buildHelpIndex,
  rankHelp,
  type HelpIndexEntry,
  type HelpSearchHit,
} from '../helpSearch';
import { getWikiArticle } from '../wiki/registry';

export interface KnowledgeAnswer {
  text: string;
  details: string[];
  source?: string;
}

export type KnowledgeDecision =
  | { kind: 'answer'; hit: HelpSearchHit; answer: KnowledgeAnswer }
  | { kind: 'clarify'; candidates: HelpSearchHit[] }
  | { kind: 'unknown' };

/** Short button label for a clarification choice (wiki titles lose their question shell). */
export function knowledgeChoiceLabel(hit: HelpIndexEntry): string {
  if (hit.kind !== 'wiki') return hit.title;
  let label = hit.title.replace(/[?!.]+$/, '').trim();
  label = label.replace(/^(?:How do I|How can I|How to|What is an?|What are|What does|Why can(?:’|')?t I|Why cant I|What can|Where do I|Where can I)\s+/i, '');
  if (label && label[0] === label[0].toLowerCase()) label = label[0].toUpperCase() + label.slice(1);
  return label;
}

/** Shape one entry as a Violet answer (wiki: answer + steps; others: title: body). */
export function answerKnowledgeHit(hit: HelpIndexEntry): KnowledgeAnswer {
  if (hit.kind === 'wiki' && hit.wikiId) {
    const article = getWikiArticle(hit.wikiId);
    if (article) {
      const details = article.steps.map((step, i) => `${i + 1}. ${step}`);
      if (article.destination) details.push(`Destination: ${placeLabel(article.destination as AppPlace)}`);
      return { text: article.answer, details, source: hit.source };
    }
  }
  const details: string[] = [];
  if (hit.destination) details.push(`Destination: ${placeLabel(hit.destination as AppPlace)}`);
  return { text: `${hit.title}: ${hit.body}`, details, source: hit.source };
}

export function knowledgeHitById(id: string): HelpIndexEntry | null {
  return buildHelpIndex().find(entry => entry.id === id) ?? null;
}

/** The single knowledge query decision used by Violet's help route. */
export function resolveKnowledgeQuery(query: string, options: { definition?: boolean } = {}): KnowledgeDecision {
  const ranked = rankHelp(query, { kinds: ALL_HELP_KINDS, limit: 8, definition: options.definition });
  if (!ranked.confident || ranked.hits.length === 0) return { kind: 'unknown' };
  if (ranked.ambiguous) return { kind: 'clarify', candidates: ranked.candidates };
  return { kind: 'answer', hit: ranked.hits[0], answer: answerKnowledgeHit(ranked.hits[0]) };
}

/** Resolve a typed answer to a pending wiki clarification (ordinal, label or keyword). */
export function pickKnowledgeCandidate(input: string, candidateIds: string[]): string | null {
  if (!input.trim() || candidateIds.length === 0) return null;
  const text = input.trim().toLowerCase().replace(/[’']/g, '').replace(/[?!.]+$/g, '').trim();
  const ordinals: Record<string, number> = {
    '1': 0, first: 0, 'the first': 0, 'the first one': 0,
    '2': 1, second: 1, 'the second': 1, 'the second one': 1,
    '3': 2, third: 2, 'the third': 2, 'the third one': 2,
  };
  const ordinal = ordinals[text];
  if (ordinal !== undefined && candidateIds[ordinal]) return candidateIds[ordinal];
  const ranked = rankHelp(input, { kinds: ALL_HELP_KINDS, ids: candidateIds, limit: 3 });
  if (!ranked.confident || ranked.hits.length === 0) return null;
  if (!ranked.ambiguous) return ranked.hits[0].id;
  const second = ranked.hits[1];
  // Within the offered choices a clear top pick wins; a true tie asks again.
  if (second && ranked.hits[0].score > second.score) return ranked.hits[0].id;
  return null;
}
