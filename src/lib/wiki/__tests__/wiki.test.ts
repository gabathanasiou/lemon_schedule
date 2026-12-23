import { describe, expect, it } from 'vitest';
import { WIKI_AREAS } from '../areas';
import { WIKI_ARTICLES, getWikiArticle, wikiArticleCards } from '../registry';
import { validateWikiArticle } from '../validate';
import { buildHelpIndex, resetHelpIndexForTests, searchHelp } from '../../helpSearch';

describe('wiki content', () => {
  it('has unique ids and titles', () => {
    const ids = WIKI_ARTICLES.map(a => a.id);
    const titles = WIKI_ARTICLES.map(a => a.title.toLowerCase());
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);
  });

  it('has a curated set of articles in every area', () => {
    expect(WIKI_ARTICLES.length).toBeGreaterThanOrEqual(38);
    expect(WIKI_ARTICLES.length).toBeLessThanOrEqual(60);
    for (const area of WIKI_AREAS) {
      const count = WIKI_ARTICLES.filter(a => a.area === area.id).length;
      expect(count, `${area.title} needs at least 4 articles`).toBeGreaterThanOrEqual(4);
    }
  });

  it('follows the copy, term and source rules', () => {
    for (const article of WIKI_ARTICLES) {
      expect(validateWikiArticle(article), article.id).toEqual([]);
    }
  });

  it('models every article as Help cards and resolves by id', () => {
    for (const article of WIKI_ARTICLES) {
      expect(getWikiArticle(article.id)).toBe(article);
      expect(wikiArticleCards(article).length).toBeGreaterThan(0);
    }
  });
});

describe('wiki in the shared help index', () => {
  it('keeps wiki entries opt-in for live Help search and Violet', () => {
    resetHelpIndexForTests();
    const sample = WIKI_ARTICLES[0];
    expect(sample).toBeDefined();
    expect(searchHelp(sample.title, { limit: 10 }).some(hit => hit.kind === 'wiki')).toBe(false);
    expect(buildHelpIndex().some(entry => entry.kind === 'wiki')).toBe(true);
  });

  it('finds wiki articles when asked for kinds: wiki', () => {
    resetHelpIndexForTests();
    const sample = WIKI_ARTICLES[0];
    const hits = searchHelp(sample.title, { kinds: ['wiki'], limit: 10 });
    expect(hits[0]?.kind).toBe('wiki');
    expect(hits[0]?.id).toBe(`wiki:${sample.id}`);
    expect(hits[0]?.destination).toEqual(sample.destination);
  });

  it('matches aliases and keeps new App-glossary groups out of live Help search', () => {
    resetHelpIndexForTests();
    const collab = searchHelp('multiplayer', { kinds: ['wiki'], limit: 5 });
    expect(collab[0]?.kind).toBe('wiki');
    expect(collab[0]?.source).toBe('Wiki › Collaboration, Projects & App');
    const rule = searchHelp('colour rule', { kinds: ['wiki'], limit: 5 });
    expect(rule[0]?.title.toLowerCase()).toContain('color rule');
    // New glossary groups (modal 'App') are indexed but not returned by the
    // default live Help search until an App Help surface is wired.
    expect(searchHelp('Realtime room', { limit: 10 }).some(hit => hit.modal === 'App')).toBe(false);
    expect(searchHelp('Realtime room', { kinds: ['dictionary'], limit: 10 }).some(hit => hit.modal === 'App')).toBe(true);
  });
});
