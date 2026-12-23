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
import { WIKI_ARTICLES, wikiArticleBody, wikiAreaTitle, wikiArticleKeywords } from './wiki/registry';

export type HelpIndexKind = 'help' | 'dictionary' | 'formula' | 'wiki';

/** Kinds returned by default (the live Help/Help-search/Violet behaviour).
 *  Wiki entries join the same index but stay opt-in until wired (RM-541). */
const DEFAULT_KINDS: HelpIndexKind[] = ['help', 'dictionary', 'formula'];

export interface HelpIndexEntry {
  id: string;
  kind: HelpIndexKind;
  title: string;
  body: string;
  shortcut?: string;
  /** Extra search-only phrasings (wiki aliases/terms) not shown in results. */
  keywords?: string;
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
      modal: 'Budget',
      tab: 'Formula Book',
      source: `Budget Help › Formula Book › ${entry.kind}`,
      destination: { tab: 'budget', sub: 'budget' },
    });
  }
  // Wiki how-tos share this ONE index (opt-in via kinds: ['wiki'] until wired).
  for (const article of WIKI_ARTICLES) {
    entries.push({
      id: `wiki:${article.id}`,
      kind: 'wiki',
      title: article.title,
      body: wikiArticleBody(article),
      keywords: wikiArticleKeywords(article),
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

function wordsOf(text: string): string[] {
  return normalizeText(text).toLowerCase().replace(/[’]/g, "'").split(/[\s,.;:!?()[\]{}]+/).filter(Boolean);
}

function scoreEntry(entry: HelpIndexEntry, phrase: string, terms: string[], modal?: string): number {
  const title = entry.title.toLowerCase().replace(/[’]/g, "'");
  const body = entry.body.toLowerCase().replace(/[’]/g, "'");
  const keywords = (entry.keywords || '').toLowerCase().replace(/[’]/g, "'");
  let score = 0;
  if (title === phrase) score += 120;
  if (title.includes(phrase)) score += 55 + Math.min(phrase.length, 20);
  if (body.includes(phrase)) score += 25;
  if (keywords.includes(phrase)) score += 20;
  let matched = 0;
  for (const term of terms) {
    if (title.split(/[\s/—×-]+/).includes(term)) score += 14;
    else if (title.startsWith(term)) score += 11;
    else if (title.includes(term)) score += 8;
    else if (new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(body)) score += 4;
    else if (new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(keywords)) score += 6;
    else if (wordsOf(body).some(word => word.startsWith(term) && term.length >= 3)) score += 2;
    else continue;
    matched++;
  }
  if (terms.length > 1 && matched === terms.length) score += 10;
  if (terms.length > 0 && matched === 0) return 0;
  if (modal && entry.modal === modal) score += 6;
  if (entry.kind === 'formula' && /[A-Z_]{4,}/.test(entry.title)) score += 2;
  return score;
}

/** Search Help cards, Dictionary terms and Formula Book entries. */
export function searchHelp(query: string, options: HelpSearchOptions = {}): HelpSearchHit[] {
  const phrase = normalizeText(query).toLowerCase().replace(/[’]/g, "'").replace(/^what\s+(?:is|does)\s+|\s+mean\??$/g, '').replace(/\?$/, '').trim();
  if (!phrase) return [];
  const terms = wordsOf(phrase).filter(t => t.length >= 2);
  if (terms.length === 0) return [];
  const limit = Math.max(1, Math.min(options.limit ?? 5, options.scopeModal ? 30 : 10));
  const kinds = new Set<HelpIndexKind>(options.kinds ?? DEFAULT_KINDS);
  const entries = (options.scopeModal
    ? buildHelpIndex().filter(entry => helpEntryVisibleInModal(entry, options.scopeModal!))
    : buildHelpIndex()
  ).filter(entry => kinds.has(entry.kind) && !(options.kinds === undefined && entry.modal === 'App'));
  const hits: HelpSearchHit[] = [];
  for (const entry of entries) {
    let score = scoreEntry(entry, phrase, terms, options.modal);
    // Formula identifiers are exact technical terms: when someone asks for
    // one by name, the Formula Book entry should lead the glossary copy.
    if (score > 0 && entry.kind === 'formula' && phrase === entry.title.toLowerCase()) score += 15;
    if (score > 0) hits.push({ ...entry, score });
  }
  hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  return hits.slice(0, limit);
}
