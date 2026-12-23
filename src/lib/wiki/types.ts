/**
 * Wiki / how-to content model (RM-541).
 *
 * Articles are short task recipes for users. They render through the SAME
 * HelpCard / HelpRow primitives as the Help & Shortcuts modals and are indexed
 * by the ONE helpSearch index (opt-in `kinds: ['wiki']` for now — not wired
 * into the live help UI or Violet yet).
 *
 * Writing rules (validated in wiki.test.ts; see docs/WIKI.md):
 * - Answer first, one sentence, no trailing full stop.
 * - 1–6 steps, ≤2 gotchas, ≤120 chars per line.
 * - Terms reference the ONE glossary in dictionaryData.ts; never redefine a
 *   term here. Add missing terms to the glossary first.
 * - Canonical `sources` point at the docs/code that prove the facts.
 */
import type { AppTabId } from '../appNav';

export type WikiAreaId = 'schedule' | 'calendar-production' | 'breakdown' | 'budget' | 'design-reports' | 'collab-app';

export interface WikiArea {
  id: WikiAreaId;
  title: string;
}

export interface WikiRow {
  label: string;
  text: string;
}

export interface WikiSection {
  title: string;
  rows: WikiRow[];
}

export interface WikiDestination {
  tab: AppTabId;
  sub?: string;
  mode?: string;
}

export interface WikiArticle {
  /** Stable kebab-case slug, unique across the wiki. */
  id: string;
  area: WikiAreaId;
  /** The user's question, sentence case, e.g. "How do I start collaborating?" */
  title: string;
  /** Extra search phrasings users might type (max 6, short). */
  aliases?: string[];
  /** The direct answer — one sentence, ≤140 chars, no trailing full stop. */
  answer: string;
  /** Short ordered steps/bullets (1–6, each ≤120 chars). */
  steps: string[];
  /** Optional control reference cards (≤2 sections, ≤6 rows total). */
  sections?: WikiSection[];
  /** Optional warnings (≤2, each ≤120 chars). */
  gotchas?: string[];
  /** Exact glossary terms this article relies on (1–4, must exist in GLOSSARY). */
  terms: string[];
  /** Where the user can do it in the app. */
  destination?: WikiDestination;
  /** Repository-relative canonical docs/code proving the facts (1–3 existing paths). */
  sources: string[];
}
