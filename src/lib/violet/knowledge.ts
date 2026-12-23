/**
 * Violet knowledge answers (RM-542) — the ONE help/wiki lookup path.
 * One structured ranker decides ranking, confidence and ambiguity; this module
 * only shapes the reply and resolves "Do you mean…?" choices. Read-only.
 */
import type { AppPlace } from '../appNav';
import {
  ALL_HELP_KINDS,
  buildHelpIndex,
  rankHelp,
  type HelpIndexEntry,
  type HelpSearchHit,
} from '../helpSearch';
import { getWikiArticle, WIKI_ARTICLES } from '../wiki/registry';
import { GLOSSARY } from '../../components/help/dictionaryData';
import type { VioletSection } from './types';

export interface KnowledgeAnswer {
  text: string;
  details: string[];
  sections: VioletSection[];
  /** Article id when this answer came from a wiki how-to. */
  wikiId?: string;
  /** Destination action (wiki articles) rendered as a button. */
  action?: AppPlace;
  /** Related wiki questions shown as clickable chips. */
  related: string[];
  /** Glossary terms worth offering as definition follow-ups. */
  terms?: string[];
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

/** Words too generic to imply a real relationship between help articles. */
const RELATED_STOP = new Set([
  'how', 'what', 'why', 'where', 'when', 'who', 'the', 'and', 'for', 'with', 'from', 'into', 'onto',
  'that', 'this', 'these', 'those', 'you', 'your', 'its', 'are', 'was', 'were', 'every', 'each',
  'use', 'using', 'used', 'add', 'adds', 'added', 'open', 'opens', 'opened', 'pick', 'set', 'sets',
  'make', 'makes', 'get', 'gets', 'see', 'sees', 'show', 'shows', 'choose', 'edit', 'edits',
  'can', 'will', 'would', 'should', 'could', 'may', 'might', 'must', 'not', 'never', 'only', 'also',
  'all', 'any', 'one', 'two', 'new', 'more', 'than', 'then', 'after', 'before', 'through', 'via',
  'own', 'same', 'other', 'still', 'just', 'but', 'has', 'have', 'had', 'been', 'being', 'does',
  'did', 'done', 'value', 'values', 'option', 'options', 'item', 'items', 'row', 'rows',
  'click', 'tap', 'select', 'selected', 'type', 'enter', 'field', 'fields', 'button', 'menu',
  'tab', 'panel', 'default', 'once', 'per', 'them', 'they', 'keep', 'keeps', 'stay', 'stays',
  'count', 'counts', 'setting', 'settings', 'time', 'times', 'assign', 'assigns', 'assigned',
  'include', 'includes', 'included', 'exclude', 'excludes', 'excluded', 'plu', 'project', 'projects',
]);

function stemToken(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith('s') && !/(?:ss|us|is|as|os)$/.test(token)) return token.slice(0, -1);
  return token;
}

function articleTerms(article: typeof WIKI_ARTICLES[number]): Map<string, number> {
  const terms = new Map<string, number>();
  const add = (text: string, weight: number) => {
    for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
      if (raw.length < 3 || RELATED_STOP.has(raw)) continue;
      const token = stemToken(raw);
      if (token.length < 3 || RELATED_STOP.has(token)) continue;
      terms.set(token, Math.max(terms.get(token) || 0, weight));
    }
  };
  add(article.title, 4);
  add((article.aliases || []).join(' '), 4);
  add(article.terms.join(' '), 5);
  add(article.answer, 2);
  add(article.steps.join(' '), 1);
  add((article.gotchas || []).join(' '), 1);
  return terms;
}

/** Related wiki how-tos: weighted shared-topic matching (rare/title/term tokens
 *  count most), never alphabetical “same area” filler. */
function relatedWikiQuestions(hit: HelpIndexEntry): string[] {
  let matches: typeof WIKI_ARTICLES = [];
  if (hit.kind === 'wiki' && hit.wikiId) {
    const current = getWikiArticle(hit.wikiId);
    if (current) {
      const docs = WIKI_ARTICLES.map(article => ({ article, tokens: articleTerms(article) }));
      const df = new Map<string, number>();
      for (const doc of docs) {
        for (const token of doc.tokens.keys()) df.set(token, (df.get(token) || 0) + 1);
      }
      const total = docs.length || 1;
      const currentDoc = docs.find(doc => doc.article.id === current.id);
      if (currentDoc) {
        matches = docs
          .filter(doc => doc.article.id !== current.id)
          .map(doc => {
            let score = 0;
            let strong = false;
            for (const [token, weightA] of currentDoc.tokens) {
              const weightB = doc.tokens.get(token);
              if (!weightB) continue;
              const count = df.get(token) || 0;
              const idf = Math.log(1 + total / (1 + count));
              const damp = count > total * 0.12 ? 0.4 : 1;
              score += Math.min(weightA, weightB) * idf * damp;
              if ((weightA >= 3 || weightB >= 3) && count <= Math.max(3, total * 0.12)) strong = true;
            }
            // Same-area related articles rank ahead; cross-area matches need a stronger score.
            if (score > 0 && doc.article.area !== current.area) score *= 0.55;
            return { article: doc.article, score, strong };
          })
          .filter(item => item.strong && item.score >= 4)
          .sort((a, b) => b.score - a.score || a.article.title.localeCompare(b.article.title))
          .map(item => item.article);
      }
    }
  } else if (hit.kind === 'dictionary') {
    const term = hit.title.toLowerCase();
    matches = WIKI_ARTICLES.filter(article => article.terms.some(item => item.toLowerCase() === term));
  }
  return matches.slice(0, 2).map(article => article.title);
}

const GLOSSARY_TERMS = [...new Set(
  Object.values(GLOSSARY).flatMap(group => group.terms.map(entry => entry.term)),
)].filter(term => term !== 'As of').sort((a, b) => b.length - a.length);

export function definitionPrompt(term: string): string {
  return `What is ${term}?`;
}

export function definitionPromptsForTerms(terms: string[], limit = 2): string[] {
  const out: string[] = [];
  for (const term of terms) {
    if (!term || term === 'As of' || !GLOSSARY_TERMS.includes(term)) continue;
    const prompt = definitionPrompt(term);
    if (!out.includes(prompt)) out.push(prompt);
    if (out.length >= limit) break;
  }
  return out;
}

/** Glossary terms that literally appear in an answer/card, longest first. */
export function definitionPromptsForText(text: string, limit = 1): string[] {
  const hay = ` ${text.toLowerCase().replace(/[’']/g, "'")} `;
  const out: string[] = [];
  for (const term of GLOSSARY_TERMS) {
    if (term.length < 5 && !/^[A-Z0-9#/%]+$/.test(term)) continue;
    const escaped = term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (!new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i').test(hay)) continue;
    const prompt = definitionPrompt(term);
    if (!out.includes(prompt)) out.push(prompt);
    if (out.length >= limit) break;
  }
  return out;
}

function termsForHit(hit: HelpIndexEntry, relatedTitles: string[]): string[] {
  if (hit.kind === 'wiki' && hit.wikiId) return getWikiArticle(hit.wikiId)?.terms.slice(0, 2) ?? [];
  if (hit.kind === 'dictionary') {
    const term = hit.title.toLowerCase();
    const articles = WIKI_ARTICLES.filter(article => article.terms.some(item => item.toLowerCase() === term));
    return [...new Set(articles.flatMap(article => article.terms))].filter(t => t.toLowerCase() !== term).slice(0, 2);
  }
  const article = WIKI_ARTICLES.find(candidate => candidate.title === relatedTitles[0]);
  return article?.terms.slice(0, 2) ?? [];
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
        wikiId: article.id,
        ...(article.destination ? { action: article.destination as AppPlace } : {}),
        related,
        terms: article.terms.slice(0, 2),
        source: hit.source,
      };
    }
  }
  const helpRelated = hit.kind === 'wiki' || hit.kind === 'dictionary'
    ? related
    : rankHelp(hit.title, { kinds: ['wiki'], limit: 2 }).hits
      .filter(candidate => candidate.kind === 'wiki' && candidate.score >= 25)
      .map(candidate => candidate.title);
  return {
    text: `${hit.title}: ${hit.body}`,
    details: [],
    sections: [],
    ...(hit.destination ? { action: hit.destination as AppPlace } : {}),
    related: helpRelated,
    terms: termsForHit(hit, helpRelated),
    source: hit.source,
  };
}

export function knowledgeHitById(id: string): HelpIndexEntry | null {
  return buildHelpIndex().find(entry => entry.id === id) ?? null;
}

/** The single knowledge query decision used by Violet's help route. */
export function resolveKnowledgeQuery(query: string, options: { definition?: boolean; howTo?: boolean } = {}): KnowledgeDecision {
  const ranked = rankHelp(query, { kinds: ALL_HELP_KINDS, limit: 8, definition: options.definition });
  if (!ranked.confident || ranked.hits.length === 0) return { kind: 'unknown' };
  const howTo = options.howTo ?? /^(?:how\s+(?:do|can|would|should|could)|how\s+to|where\s+(?:do|can))\b/i.test(query.trim());
  const top = ranked.hits[0];
  // Open-ended how-to questions prefer a solid wiki recipe over a matching
  // single-line Help control row (e.g. “how can I add a line” → the wiki article).
  if (howTo && top.kind !== 'wiki') {
    const wiki = rankHelp(query, { kinds: ['wiki'], limit: 3, definition: options.definition });
    const bestWiki = wiki.hits[0];
    if (wiki.confident && bestWiki && bestWiki.kind === 'wiki' && bestWiki.score >= 50) {
      if (wiki.ambiguous) return { kind: 'clarify', candidates: wiki.candidates };
      return { kind: 'answer', hit: bestWiki, answer: answerKnowledgeHit(bestWiki) };
    }
  }
  if (ranked.ambiguous) return { kind: 'clarify', candidates: ranked.candidates };
  return { kind: 'answer', hit: top, answer: answerKnowledgeHit(top) };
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
