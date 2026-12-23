/**
 * Shared Help search index (RM-415 index, consumed by Violet RM-486).
 *
 * The index walks the SAME HelpCard / HelpRow elements the modals render and
 * reads the one glossary + Formula Book registries. Never duplicate help copy
 * into a second search list; the UI may later render hits from the same index.
 */
import React from 'react';
import { GLOSSARY, type GlossaryGroupKey } from '../components/help/dictionaryData';
import { HelpGeneralCard } from '../components/help/HelpShell';
import { HelpCard, HelpRow } from '../components/help/HelpShell';
import { ScheduleEditingSections, ScheduleMovingSections, ScheduleSchedulingSections, ScheduleToolsSections } from '../components/help/ScheduleHelp';
import { CalendarEventsSections, CalendarStripsSections } from '../components/help/CalendarHelp';
import { BudgetCostSections, BudgetFormulasSections, BudgetLibrarySections, BudgetSheetSections, BudgetShortcutsSections } from '../components/help/BudgetHelp';
import { buildFormulaBook } from './budget/formulaBook';
import { WIKI_ARTICLES, wikiArticleBody, wikiAreaTitle } from './wiki/registry';

export type HelpIndexKind = 'help' | 'dictionary' | 'formula' | 'wiki';

/** Kinds returned by default (live Help/Help-search and MCP/Violet knowledge). */
export const ALL_HELP_KINDS: HelpIndexKind[] = ['help', 'dictionary', 'formula', 'wiki'];
const DEFAULT_KINDS: HelpIndexKind[] = ALL_HELP_KINDS;

export interface HelpIndexEntry {
  id: string;
  kind: HelpIndexKind;
  title: string;
  /** Full display body (Help row text, dictionary definition or article text). */
  body: string;
  /** Short matching summary; wiki entries use their one-line answer. */
  summary?: string;
  /** Curated alternatives / glossary terms matched at high weight. */
  aliases?: string[];
  terms?: string[];
  /** Owned-page keyword(s) (budget, schedule, breakdown…) matched at high weight. */
  pageTerms?: string[];
  /** Wiki article id for answer shaping. */
  wikiId?: string;
  shortcut?: string;
  modal: string;
  tab: string;
  /** Visible grouping path, e.g. Budget Help › Sheet. */
  source: string;
  destination?: { tab: string; sub?: string; mode?: string };
}

export interface HelpSearchOptions {
  /** Current tab's modal label ('Schedule' | 'Calendar' | 'Budget' | …). */
  modal?: string;
  /** Restrict results to entries shown in one Help modal (including its
   *  Dictionary tabs); the Formula Book browser is separate and excluded. */
  scopeModal?: string;
  /** Limit results to these entry kinds (default: help + dictionary + formula;
   *  pass `['wiki']` to search the wiki content layer). */
  kinds?: HelpIndexKind[];
  /** Restrict to specific entry ids (used to resolve a pending choice). */
  ids?: string[];
  /** Hint: query is a "what is X" definition question (prefers the glossary). */
  definition?: boolean;
  limit?: number;
}

/** Current tab's Help modal label for contextual ranking (or undefined). */
export function helpModalForTab(tab: string): string | undefined {
  if (tab === 'schedule') return 'Schedule';
  if (tab === 'calendar') return 'Calendar';
  if (tab === 'budget') return 'Budget';
  if (tab === 'reports') return 'Reports';
  return undefined;
}

/** True when an entry is shown in that Help modal's sections/Dictionary. */
export function helpEntryVisibleInModal(entry: HelpIndexEntry, modal: string): boolean {
  if (entry.kind === 'formula' || entry.kind === 'wiki') return false;
  if (entry.modal === modal) return true;
  if (entry.kind !== 'dictionary') return false;
  // Every Help modal shows the shared Reports dictionary; Calendar also shows
  // the Schedule dictionary (see DictionaryHelp group lists).
  if (entry.modal === 'Reports' && (modal === 'Schedule' || modal === 'Calendar' || modal === 'Budget')) return true;
  if (entry.modal === 'Schedule' && modal === 'Calendar') return true;
  return false;
}

export interface HelpSearchHit extends HelpIndexEntry {
  score: number;
}

type SectionComponent = () => React.ReactElement;

const HELP_REGISTRY: { modal: string; tab: string; component: SectionComponent; destination?: HelpIndexEntry['destination'] }[] = [
  { modal: 'Schedule', tab: 'Editing', component: ScheduleEditingSections, destination: { tab: 'schedule' } },
  { modal: 'Schedule', tab: 'Moving', component: ScheduleMovingSections, destination: { tab: 'schedule' } },
  { modal: 'Schedule', tab: 'Scheduling', component: ScheduleSchedulingSections, destination: { tab: 'schedule' } },
  { modal: 'Schedule', tab: 'Tools', component: ScheduleToolsSections, destination: { tab: 'schedule' } },
  { modal: 'Calendar', tab: 'Strips', component: CalendarStripsSections, destination: { tab: 'calendar', sub: 'calendar' } },
  { modal: 'Calendar', tab: 'Events', component: CalendarEventsSections, destination: { tab: 'calendar', sub: 'calendar' } },
  { modal: 'Budget', tab: 'Shortcuts', component: BudgetShortcutsSections, destination: { tab: 'budget', sub: 'budget' } },
  { modal: 'Budget', tab: 'Sheet', component: BudgetSheetSections, destination: { tab: 'budget', sub: 'budget' } },
  { modal: 'Budget', tab: 'Formulas', component: BudgetFormulasSections, destination: { tab: 'budget', sub: 'budget' } },
  { modal: 'Budget', tab: 'Costs', component: BudgetCostSections, destination: { tab: 'budget', sub: 'cost' } },
  { modal: 'Budget', tab: 'Library', component: BudgetLibrarySections, destination: { tab: 'budget', sub: 'library' } },
];

const DICTIONARY_MODALS: Record<GlossaryGroupKey, { modal: string; destination?: HelpIndexEntry['destination'] }> = {
  schedule: { modal: 'Schedule', destination: { tab: 'schedule' } },
  budget: { modal: 'Budget', destination: { tab: 'budget', sub: 'budget' } },
  reports: { modal: 'Reports', destination: { tab: 'reports', sub: 'doods' } },
  production: { modal: 'App' },
  breakdown: { modal: 'App' },
  design: { modal: 'App' },
  collab: { modal: 'App' },
};

/** Owned-page keywords: any entry on a page matches the page's keyword(s). */
const PAGE_KEYWORDS: Record<string, string[]> = {
  schedule: ['schedule'],
  calendar: ['calendar'],
  production: ['production'],
  breakdown: ['breakdown'],
  budget: ['budget', 'cost'],
  design: ['design'],
  rules: ['rules'],
  reports: ['reports'],
};
const AREA_PAGE_TERMS: Record<string, string[]> = {
  schedule: ['schedule'],
  'calendar-production': ['calendar', 'production'],
  breakdown: ['breakdown'],
  budget: ['budget', 'cost'],
  'design-reports': ['design', 'reports', 'rules'],
  'collab-app': ['collab'],
};
const MODAL_PAGE_TERMS: Record<string, string[]> = {
  Schedule: ['schedule'],
  Calendar: ['calendar'],
  Budget: ['budget', 'cost'],
  Reports: ['reports'],
};
const DICTIONARY_PAGE_TERMS: Record<GlossaryGroupKey, string[]> = {
  schedule: ['schedule', 'calendar'],
  budget: ['budget', 'cost'],
  reports: ['reports'],
  production: ['production'],
  breakdown: ['breakdown'],
  design: ['design', 'rules'],
  collab: ['collab'],
};

function uniqueTerms(...groups: (string[] | undefined)[]): string[] {
  return [...new Set(groups.flat().filter(Boolean))];
}

/** Plain text inside a help row's key column (kbd / inline elements). */
export function reactNodeText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(reactNodeText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return reactNodeText(node.props.children);
  return '';
}

function normalizeText(text: string): string {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function slug(text: string): string {
  return normalizeText(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function collectElements(
  node: React.ReactNode,
  meta: { modal: string; tab: string; destination?: HelpIndexEntry['destination'] },
  out: HelpIndexEntry[],
  state: { card: string },
): void {
  if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return;
  if (Array.isArray(node)) {
    for (const child of node) collectElements(child, meta, out, state);
    return;
  }
  if (!React.isValidElement(node)) return;
  const props = node.props as { children?: React.ReactNode; title?: string; keys?: React.ReactNode; action?: string };
  const type = node.type;
  if (type === HelpCard) {
    const card = normalizeText(props.title || 'Help');
    const previous = state.card;
    state.card = card;
    collectElements(props.children, meta, out, state);
    state.card = previous;
    return;
  }
  if (type === HelpRow) {
    const title = normalizeText(reactNodeText(props.keys));
    const body = normalizeText(props.action || '');
    if (!title && !body) return;
    const card = state.card || 'Help';
    out.push({
      id: `help:${slug(meta.modal)}:${slug(meta.tab)}:${slug(card)}:${slug(title)}:${slug(body).slice(0, 32)}`,
      kind: 'help',
      title: title || card,
      body,
      shortcut: title,
      pageTerms: MODAL_PAGE_TERMS[meta.modal] || [],
      modal: meta.modal,
      tab: meta.tab,
      source: `${meta.modal} Help › ${meta.tab} › ${card}`,
      ...(meta.destination ? { destination: meta.destination } : {}),
    });
    return;
  }
  if (type === HelpGeneralCard) {
    const previous = state.card;
    state.card = 'App & General';
    // Calling the component yields the ordinary HelpCard element tree.
    collectElements(HelpGeneralCard(), meta, out, state);
    state.card = previous;
    return;
  }
  collectElements(props.children, meta, out, state);
}

const cachedIndex: { value: HelpIndexEntry[] | null } = { value: null };

/** Build the one searchable help index from live Help content + registries. */
export function buildHelpIndex(): HelpIndexEntry[] {
  if (cachedIndex.value) return cachedIndex.value;
  const entries: HelpIndexEntry[] = [];
  for (const reg of HELP_REGISTRY) {
    const tree = reg.component();
    collectElements(tree, { modal: reg.modal, tab: reg.tab, destination: reg.destination }, entries, { card: '' });
  }
  for (const [groupKey, group] of Object.entries(GLOSSARY) as [GlossaryGroupKey, typeof GLOSSARY[GlossaryGroupKey]][]) {
    const meta = DICTIONARY_MODALS[groupKey];
    for (const term of group.terms) {
      entries.push({
        id: `dictionary:${groupKey}:${slug(term.term)}`,
        kind: 'dictionary',
        title: term.term,
        body: term.def,
        pageTerms: DICTIONARY_PAGE_TERMS[groupKey] || [],
        modal: meta.modal,
        tab: 'Dictionary',
        source: `${meta.modal} Help › Dictionary › ${group.title}`,
        ...(meta.destination ? { destination: meta.destination } : {}),
      });
    }
  }
  for (const entry of buildFormulaBook({ linkQty: { offer: true } })) {
    entries.push({
      id: `formula:${slug(entry.kind)}:${slug(entry.key)}`,
      kind: 'formula',
      title: entry.key,
      body: [entry.detail, entry.example ? `Example: ${entry.example}` : ''].filter(Boolean).join(' — '),
      pageTerms: ['budget', 'cost'],
      modal: 'Budget',
      tab: 'Formula Book',
      source: `Budget Help › Formula Book › ${entry.kind}`,
      destination: { tab: 'budget', sub: 'budget' },
    });
  }
  // Wiki how-tos share this ONE index.
  for (const article of WIKI_ARTICLES) {
    entries.push({
      id: `wiki:${article.id}`,
      kind: 'wiki',
      title: article.title,
      body: wikiArticleBody(article),
      summary: article.answer,
      aliases: article.aliases,
      terms: article.terms,
      pageTerms: uniqueTerms(AREA_PAGE_TERMS[article.area], article.destination ? PAGE_KEYWORDS[article.destination.tab] : undefined),
      wikiId: article.id,
      modal: 'Wiki',
      tab: wikiAreaTitle(article.area),
      source: `Wiki › ${wikiAreaTitle(article.area)}`,
      ...(article.destination ? { destination: article.destination } : {}),
    });
  }
  cachedIndex.value = entries;
  return entries;
}

/** Test-only reset for the memoized shared index. */
export function resetHelpIndexForTests(): void {
  cachedIndex.value = null;
}

// ---------------------------------------------------------------------------
// Structured matching (RM-542): one scorer decides ranking, confidence and
// ambiguity. Fields: title/aliases/terms at high weight, short summary/body
// at low weight; wiki steps never dominate matching.
// ---------------------------------------------------------------------------

const UK_US: Record<string, string> = {
  colour: 'color', colours: 'colors', colouring: 'coloring', coloured: 'colored',
  centre: 'center', centres: 'centers', behaviour: 'behavior', behaviours: 'behaviors',
  organise: 'organize', organised: 'organized', organisation: 'organization',
  licence: 'license', favourite: 'favorite', cancelled: 'canceled', travelling: 'traveling',
  labelled: 'labeled', modelling: 'modeling', grey: 'gray',
};

const STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'is', 'are', 'was', 'were', 'to', 'in', 'on', 'for', 'and', 'or',
  'what', 'how', 'why', 'when', 'where', 'who', 'which', 'my', 'our', 'your', 'its', 'it',
  'this', 'that', 'these', 'those', 'do', 'does', 'did', 'can', 'could', 'would', 'should',
  'will', 'shall', 'may', 'might', 'must', 'be', 'been', 'being', 'have', 'has', 'had',
  'i', 'we', 'you', 'me', 'us', 'them', 'they', 'he', 'she', 'his', 'her', 'their', 'about',
  'with', 'at', 'by', 'from', 'as', 'if', 'then', 'so', 'just', 'please', 'pls', 'kindly',
  'tell', 'show', 'know', 'want', 'need', 'like', 'get', 'got', 'some', 'something', 'any',
  'anything', 'there', 'here', 'really', 'very', 'able', 'possible', 'way', 'also', 'not',
  'no', 'yes', 'ok', 'okay', 'thanks', 'thank', 'im', 'ive', 'id', 'ill', 'cant', 'dont',
  'wont', 'isnt', 'arent', 'wasnt', 'werent', 'didnt', 'doesnt', 'couldnt', 'wouldnt',
  'shouldnt',
]);

const QUESTION_PREFIXES: RegExp[] = [
  /^how\s+(?:do|can|would|should|could)\s+(?:i|you|we)\s+/,
  /^how\s+to\s+/,
  /^where\s+(?:do|can|would|should|could)\s+(?:i|you|we)\s+/,
  /^what\s+does\s+/,
  /^what\s+do\s+/,
  /^what\s+is\s+/,
  /^what\s+are\s+/,
  /^whats\s+/,
  /^what\s+/,
  /^explain\s+/,
  /^define\s+/,
  /^tell\s+me\s+about\s+/,
  /^tell\s+me\s+/,
  /^i\s+(?:want|need|would\s+like|d\s+like)\s+to\s+/,
  /^id\s+like\s+to\s+/,
  /^can\s+you\s+(?:tell\s+me\s+|show\s+me\s+|help\s+me\s+)?/,
  /^do\s+you\s+know\s+/,
  /^help\s+me\s+/,
];

function normalizeTokensText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[’']/g, '')
    // How-to verbs are interchangeable (“make/create/build/start/set up a budget”).
    .replace(/\bset[\s-]*up\b/g, 'make')
    .replace(/\b(?:create|creates|created|creating|build|builds|built|building|start|starts|started|starting|begin|begins|began|beginning|setup)\b/g, 'make')
    .replace(/[^a-z0-9_]+/g, ' ')
    .trim();
}

function stemToken(token: string): string {
  let t = UK_US[token] || token;
  if (t.length > 4 && t.endsWith('ies')) t = t.slice(0, -3) + 'y';
  else if (t.length > 5 && t.endsWith('ing')) t = t.slice(0, -3);
  else if (t.length > 4 && t.endsWith('ed')) t = t.slice(0, -2);
  else if (t.length > 3 && t.endsWith('s') && !t.endsWith('ss')) t = t.slice(0, -1);
  return t;
}

function tokenize(text: string): string[] {
  return normalizeTokensText(text).split(' ').filter(Boolean).map(stemToken);
}

function stripQuestionWords(normalized: string): string {
  let out = normalized;
  for (let i = 0; i < 3; i++) {
    const prev = out;
    for (const re of QUESTION_PREFIXES) out = out.replace(re, '');
    out = out.replace(/^(?:please|pls|kindly)\s+/, '');
    if (out === prev) break;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function contentTokens(normalized: string): string[] {
  return normalized.split(' ').filter(t => t.length >= 2 && !STOPWORDS.has(t)).map(stemToken);
}

function tokensMatch(a: string, b: string): boolean {
  if (a === b) return true;
  return a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a));
}

function hasToken(tokens: string[], token: string): boolean {
  return tokens.some(t => tokensMatch(token, t));
}

function containsPhrase(field: string, phrase: string): boolean {
  if (!field || !phrase) return false;
  return ` ${field} `.includes(` ${phrase} `);
}

interface PreparedQuery {
  rawNorm: string;
  queryNorm: string;
  /** Question-stripped phrase with a leading article removed (for phrase matching). */
  phraseNorm: string;
  coreNorm: string;
  tokens: string[];
  definition: boolean;
}

function prepareQuery(query: string): PreparedQuery | null {
  const rawNorm = normalizeTokensText(query);
  if (!rawNorm) return null;
  const queryNorm = stripQuestionWords(rawNorm);
  const tokens = contentTokens(queryNorm);
  // Fall back to raw content tokens if the stripped query was only stopwords.
  const finalTokens = tokens.length > 0 ? tokens : contentTokens(rawNorm);
  if (finalTokens.length === 0) return null;
  const coreNorm = tokens.length > 0 ? tokens.join(' ') : finalTokens.join(' ');
  const phraseNorm = queryNorm.replace(/^(?:the|a|an)\s+/, '').trim();
  const definition = /^(?:whats|what\s+(?:is|are|does)|define|explain|meaning\s+of|tell\s+me\s+about)\b/.test(rawNorm);
  return { rawNorm, queryNorm, phraseNorm, coreNorm, tokens: finalTokens, definition };
}

interface ScoredEntry {
  score: number;
  strong: boolean;
}

function longestPhraseMatch(fields: string[], phrases: string[]): number {
  let best = 0;
  for (const field of fields) {
    for (const phrase of phrases) {
      if (phrase && containsPhrase(field, phrase)) best = Math.max(best, phrase.length);
    }
  }
  return best;
}

function scoreEntry(entry: HelpIndexEntry, q: PreparedQuery, modal?: string): ScoredEntry | null {
  const titleNorm = normalizeTokensText(entry.title);
  const titleTokens = tokenize(entry.title);
  const titleStemNorm = titleTokens.join(' ');
  const queryStemNorm = q.tokens.join(' ');
  const aliasTexts = entry.aliases || [];
  const termTexts = entry.terms || [];
  const aliasTermTokens = [...aliasTexts, ...termTexts].flatMap(tokenize);
  const pageTermTokens = (entry.pageTerms || []).flatMap(tokenize);
  const matchText = entry.kind === 'wiki' ? (entry.summary || entry.body) : entry.body;
  const matchNorm = normalizeTokensText(matchText);
  const matchTokens = tokenize(matchText);

  const phrases = [q.phraseNorm, q.coreNorm].filter(Boolean);
  const exactTitleRaw = !!q.rawNorm && titleNorm === q.rawNorm;
  const exactTitleCore = titleStemNorm === queryStemNorm || titleNorm === q.phraseNorm;
  const exactAliasTerm = [...aliasTexts, ...termTexts].some(field => {
    const norm = normalizeTokensText(field);
    return norm === q.phraseNorm || tokenize(field).join(' ') === queryStemNorm || norm === q.rawNorm;
  });
  const titlePhraseLength = longestPhraseMatch([titleNorm], phrases);
  const aliasPhraseLength = longestPhraseMatch(aliasTexts.map(normalizeTokensText).concat(termTexts.map(normalizeTokensText)), phrases);
  const matchPhraseLength = longestPhraseMatch([matchNorm], phrases);

  let highMatched = 0;
  let summaryMatched = 0;
  let tokenScore = 0;
  for (const token of q.tokens) {
    if (hasToken(titleTokens, token)) { highMatched++; tokenScore += 10; }
    else if (hasToken(aliasTermTokens, token)) { highMatched++; tokenScore += 9; }
    else if (hasToken(pageTermTokens, token)) { highMatched++; tokenScore += 7; }
    else if (hasToken(matchTokens, token)) { summaryMatched++; tokenScore += 4; }
  }
  const total = q.tokens.length;
  const allHigh = total > 0 && highMatched === total;
  const coverageHigh = total > 0 ? highMatched / total : 0;

  if (!exactTitleRaw && !exactTitleCore && !exactAliasTerm && titlePhraseLength === 0 && aliasPhraseLength === 0 && highMatched === 0 && summaryMatched === 0 && matchPhraseLength === 0) {
    return null;
  }

  let score = 0;
  if (exactTitleRaw) score += 230;
  else if (exactTitleCore) score += 200;
  else if (exactAliasTerm) score += 190;
  else if (titlePhraseLength > 0) score += 70 + Math.min(titlePhraseLength, 30) * 2;
  else if (aliasPhraseLength > 0) score += 60 + Math.min(aliasPhraseLength, 30) * 2;

  if (allHigh) score += 45;
  else if (coverageHigh >= 0.75) score += 28;
  else if (coverageHigh >= 0.5) score += 14;
  score += tokenScore;

  if (matchPhraseLength >= 5) score += 25;
  // Definition questions prefer the glossary's short, exact term.
  if (q.definition && entry.kind === 'dictionary' && (exactTitleRaw || exactTitleCore || titlePhraseLength > 0)) score += 25;
  if (modal && entry.modal === modal) score += 6;
  if (entry.kind === 'formula' && /[A-Z_]{4,}/.test(entry.title)) score += 2;
  if (entry.kind === 'formula' && titleNorm === q.rawNorm) score += 30;

  const strong = exactTitleRaw || exactTitleCore || exactAliasTerm || titlePhraseLength > 0 || aliasPhraseLength > 0
    || allHigh || (highMatched >= 2 && coverageHigh >= 0.66)
    || (matchPhraseLength >= 5);

  return { score, strong };
}

/** Ambiguity margin: strong candidates within this many points of the top ask first. */
const AMBIGUITY_MARGIN = 15;

export interface HelpRankResult {
  /** Ranked hits (capped by limit). */
  hits: HelpSearchHit[];
  /** True when the top hit is a confident title/alias/term/coverage match. */
  confident: boolean;
  /** True when 2–3 confident hits are close enough that Violet should ask. */
  ambiguous: boolean;
  /** Strong candidates for a clarification (top + close runners-up, max 3). */
  candidates: HelpSearchHit[];
}

/** Structured search: rank hits and decide confidence/ambiguity together. */
export function rankHelp(query: string, options: HelpSearchOptions = {}): HelpRankResult {
  const prepared = prepareQuery(query);
  if (!prepared) return { hits: [], confident: false, ambiguous: false, candidates: [] };
  if (options.definition !== undefined) prepared.definition = options.definition;
  const limit = Math.max(1, Math.min(options.limit ?? 5, options.scopeModal ? 30 : 10));
  const kinds = new Set<HelpIndexKind>(options.kinds ?? DEFAULT_KINDS);
  const entries = (options.scopeModal
    ? buildHelpIndex().filter(entry => helpEntryVisibleInModal(entry, options.scopeModal!))
    : buildHelpIndex()
  ).filter(entry => kinds.has(entry.kind)
    && (!options.ids || options.ids.includes(entry.id))
    && !(options.kinds === undefined && entry.modal === 'App'));

  const scored: (HelpSearchHit & { strong: boolean })[] = [];
  for (const entry of entries) {
    const result = scoreEntry(entry, prepared, options.modal);
    if (result && result.score > 0) scored.push({ ...entry, score: result.score, strong: result.strong });
  }
  scored.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  const hits: HelpSearchHit[] = scored.slice(0, limit).map(({ strong: _strong, ...hit }) => hit);
  const top = scored[0];
  if (!top || !top.strong) return { hits, confident: false, ambiguous: false, candidates: [] };
  const close = scored.filter((hit, i) => i === 0 || (hit.strong && hit.score >= top.score - AMBIGUITY_MARGIN));
  // The same label in two places (dictionary + Help row) is one answer, not a choice.
  const seenTitles = new Set<string>();
  const deduped = close.filter(hit => {
    const key = normalizeTokensText(hit.title);
    if (seenTitles.has(key)) return false;
    seenTitles.add(key);
    return true;
  });
  // Disambiguation stays in one layer: wiki questions offer wiki articles
  // (not unrelated Help rows sharing a word), definitions offer glossary terms.
  const relevant = top.kind === 'wiki' ? deduped.filter(hit => hit.kind === 'wiki')
    : top.kind === 'dictionary' ? deduped.filter(hit => hit.kind === 'dictionary')
      : deduped;
  const candidates = relevant.slice(0, 3);
  const ambiguous = candidates.length > 1;
  return { hits, confident: true, ambiguous, candidates: candidates.map(({ strong: _strong, ...hit }) => hit) };
}

/** Search Help cards, Dictionary terms, Formula Book and wiki entries. */
export function searchHelp(query: string, options: HelpSearchOptions = {}): HelpSearchHit[] {
  return rankHelp(query, options).hits;
}
