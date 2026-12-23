import { WIKI_AREAS } from './areas';
import { SCHEDULE_WIKI } from './articles/schedule';
import { CALENDAR_PRODUCTION_WIKI } from './articles/calendar-production';
import { BREAKDOWN_WIKI } from './articles/breakdown';
import { BUDGET_WIKI } from './articles/budget';
import { DESIGN_REPORTS_WIKI } from './articles/design-reports';
import { COLLAB_APP_WIKI } from './articles/collab-app';
import type { WikiAreaId, WikiArticle, WikiRow } from './types';

/** Every wiki article, in area/display order. */
export const WIKI_ARTICLES: WikiArticle[] = [
  ...SCHEDULE_WIKI,
  ...CALENDAR_PRODUCTION_WIKI,
  ...BREAKDOWN_WIKI,
  ...BUDGET_WIKI,
  ...DESIGN_REPORTS_WIKI,
  ...COLLAB_APP_WIKI,
];

export function getWikiArticle(id: string): WikiArticle | undefined {
  return WIKI_ARTICLES.find(article => article.id === id);
}

export function wikiArticlesByArea(area: WikiAreaId): WikiArticle[] {
  return WIKI_ARTICLES.filter(article => article.area === area);
}

export function wikiAreaTitle(area: WikiAreaId): string {
  return WIKI_AREAS.find(a => a.id === area)?.title ?? area;
}

/** Cards rendered via HelpCard/HelpRow: Steps, optional control sections, Watch out. */
export function wikiArticleCards(article: WikiArticle): { title: string; rows: WikiRow[] }[] {
  const cards: { title: string; rows: WikiRow[] }[] = [];
  if (article.steps.length > 0) {
    cards.push({ title: 'Steps', rows: article.steps.map((text, i) => ({ label: `Step ${i + 1}`, text })) });
  }
  for (const section of article.sections ?? []) cards.push(section);
  if ((article.gotchas ?? []).length > 0) {
    cards.push({ title: 'Watch out', rows: (article.gotchas ?? []).map(text => ({ label: 'Gotcha', text })) });
  }
  return cards;
}

/** Plain searchable body (answer + steps + sections + gotchas; aliases separate as keywords). */
export function wikiArticleBody(article: WikiArticle): string {
  const parts: string[] = [article.answer, ...article.steps];
  for (const section of article.sections ?? []) {
    parts.push(section.title, ...section.rows.map(row => `${row.label} ${row.text}`));
  }
  parts.push(...(article.gotchas ?? []));
  return parts.join(' — ');
}

export function wikiArticleKeywords(article: WikiArticle): string {
  return [article.title, ...(article.aliases ?? []), ...article.terms].join(' ');
}
