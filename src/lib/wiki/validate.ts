import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { GLOSSARY } from '../../components/help/dictionaryData';
import { isAppTabId } from '../appNav';
import { WIKI_AREAS } from './areas';
import type { WikiArticle } from './types';

const MAX_TITLE = 70;

/** All glossary term names (case-insensitive lookup). */
export function glossaryTermSet(): Set<string> {
  const names = new Set<string>();
  for (const group of Object.values(GLOSSARY)) {
    for (const term of group.terms) names.add(term.term.toLowerCase());
  }
  return names;
}

function words(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** Returns every rule violation for one article (empty array = valid). */
export function validateWikiArticle(article: WikiArticle, glossary = glossaryTermSet()): string[] {
  const at = `${article.area}/${article.id || '(missing id)'}`;
  const errors: string[] = [];
  const checkLine = (label: string, text: string, max: number) => {
    if (!text || !text.trim()) errors.push(`${at}: ${label} is empty`);
    else if (text.length > max) errors.push(`${at}: ${label} is ${text.length} chars (max ${max}): "${text.slice(0, 50)}…"`);
    if (text.trim().endsWith('.')) errors.push(`${at}: ${label} must not end with a full stop: "${text}"`);
  };

  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article.id || '')) errors.push(`${at}: id must be kebab-case`);
  if (!WIKI_AREAS.some(area => area.id === article.area)) errors.push(`${at}: unknown area ${article.area}`);
  if (!article.title?.trim()) errors.push(`${at}: title is empty`);
  else if (article.title.length > MAX_TITLE) errors.push(`${at}: title is ${article.title.length} chars (max ${MAX_TITLE})`);
  if (article.title && !article.title.trim().endsWith('?')) errors.push(`${at}: title should be a question ending in ?`);
  checkLine('answer', article.answer || '', 140);
  if (article.aliases) {
    if (article.aliases.length > 6) errors.push(`${at}: max 6 aliases`);
    for (const alias of article.aliases) {
      if (!alias.trim()) errors.push(`${at}: empty alias`);
      if (alias.length > 40) errors.push(`${at}: alias too long (max 40): "${alias}"`);
    }
  }
  if (!Array.isArray(article.steps) || article.steps.length < 1 || article.steps.length > 6) {
    errors.push(`${at}: steps must have 1–6 items`);
  }
  for (const [i, step] of (article.steps ?? []).entries()) checkLine(`step ${i + 1}`, step, 120);

  const sections = article.sections ?? [];
  if (sections.length > 2) errors.push(`${at}: max 2 sections`);
  let rowCount = 0;
  for (const section of sections) {
    if (!section.title?.trim() || section.title.length > 24) errors.push(`${at}: section title must be 1–24 chars`);
    if (!section.rows?.length) errors.push(`${at}: section "${section.title}" has no rows`);
    for (const row of section.rows ?? []) {
      rowCount++;
      if (!row.label?.trim() || row.label.length > 24) errors.push(`${at}: row label must be 1–24 chars ("${row.label}")`);
      checkLine(`section "${section.title}" row "${row.label}"`, row.text || '', 120);
    }
  }
  if (rowCount > 6) errors.push(`${at}: max 6 section rows total`);

  const gotchas = article.gotchas ?? [];
  if (gotchas.length > 2) errors.push(`${at}: max 2 gotchas`);
  for (const [i, gotcha] of gotchas.entries()) checkLine(`gotcha ${i + 1}`, gotcha, 120);

  if (!Array.isArray(article.terms) || article.terms.length < 1 || article.terms.length > 4) {
    errors.push(`${at}: terms must list 1–4 glossary terms`);
  }
  for (const term of article.terms ?? []) {
    if (!glossary.has(term.toLowerCase())) errors.push(`${at}: term not in GLOSSARY: "${term}"`);
  }

  if (article.destination && !isAppTabId(article.destination.tab)) {
    errors.push(`${at}: invalid destination tab "${article.destination.tab}"`);
  }

  if (!Array.isArray(article.sources) || article.sources.length < 1 || article.sources.length > 3) {
    errors.push(`${at}: sources must list 1–3 canonical repo paths`);
  }
  for (const source of article.sources ?? []) {
    if (!existsSync(join(process.cwd(), source))) errors.push(`${at}: source path does not exist: "${source}"`);
  }

  const totalWords =
    words(article.answer || '') +
    (article.steps ?? []).reduce((n, s) => n + words(s), 0) +
    sections.reduce((n, s) => n + s.rows.reduce((m, r) => m + words(r.text), 0), 0) +
    gotchas.reduce((n, g) => n + words(g), 0);
  if (totalWords > 160) errors.push(`${at}: ${totalWords} words (max 160 — move detail to the dictionary or cut it)`);

  return errors;
}
