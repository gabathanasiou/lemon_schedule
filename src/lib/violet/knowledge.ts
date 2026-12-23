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
import { getWikiArticle, WIKI_ARTICLES } from '../wiki/registry';
import type { VioletSection } from './types';

export interface KnowledgeAnswer {
  text: string;
  details: string[];
  sections: VioletSection[];
  /** Destination action (wiki articles) rendered as a button. */
  action?: AppPlace;
  /** Related wiki questions shown as clickable chips. */
  related: string[];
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

/** Related wiki how-tos: shared glossary terms for wiki answers, or the
 *  how-to articles that use a glossary term. */
function relatedWikiQuestions(hit: HelpIndexEntry): string[] {
  let matches: typeof WIKI_ARTICLES = [];
  if (hit.kind === 'wiki' && hit.wikiId) {
    const current = getWikiArticle(hit.wikiId);
    if (!current) return [];
    const terms = new Set(current.terms.map(term => term.toLowerCase()));
    matches = WIKI_ARTICLES
      .filter(article => article.id !== current.id)
      .map(article => ({
        article,
        shared: article.terms.filter(term => terms.has(term.toLowerCase())).length,
        sameArea: article.area === current.area ? 0.5 : 0,
      }))
      .filter(item => item.shared > 0 || item.sameArea > 0)
      .sort((a, b) => (b.shared + b.sameArea) - (a.shared + a.sameArea) || a.article.title.localeCompare(b.article.title))
      .map(item => item.article);
  } else if (hit.kind === 'dictionary') {
    const term = hit.title.toLowerCase();
    matches = WIKI_ARTICLES.filter(article => article.terms.some(item => item.toLowerCase() === term));
  }
  return matches.slice(0, 2).map(article => article.title);
}

/** Shape one entry as a Violet answer. Read-only. */
export function answerKnowledgeHit(hit: HelpIndexEntry): KnowledgeAnswer {
  const related = relatedWikiQuestions(hit);
  if (hit.kind === 'wiki' && hit.wikiId) {
    const article = getWikiArticle(hit.wikiId);
    if (article) {
      const sections: VioletSection[] = [];
      if (article.steps.length) sections.push({ title: 'Steps', lines: article.steps });
      if (article.gotchas?.length) sections.push({ title: 'Watch out', lines: article.gotchas });
      return {
        text: article.answer,
        details: [],
        sections,
        ...(article.destination ? { action: article.destination as AppPlace } : {}),
        related,
        source: hit.source,
      };
    }
  }
  const details: string[] = [];
  if (hit.destination) details.push(`Destination: ${placeLabel(hit.destination as AppPlace)}`);
  return { text: `${hit.title}: ${hit.body}`, details, sections: [], related, source: hit.source };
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
