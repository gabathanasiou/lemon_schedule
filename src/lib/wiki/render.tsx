/**
 * Wiki article view — reuses the Help & Shortcuts card/row primitives so a
 * future wiki browser and the Help modals share one visual vocabulary.
 * No wiki screen is wired yet (RM-541 is content-only).
 */
import React from 'react';
import { HelpCard, HelpRow } from '../../components/help/HelpShell';
import { wikiArticleCards } from './registry';
import type { WikiArticle } from './types';

export function WikiArticleView({ article }: { article: WikiArticle }) {
  return (
    <article data-wiki-article={article.id} className="space-y-3">
      <header className="space-y-1">
        <h2 className="text-base font-semibold text-[color:var(--ui-text-strong)]">{article.title}</h2>
        <p className="text-sm text-[color:var(--ui-text-muted)]">{article.answer}</p>
      </header>
      {wikiArticleCards(article).map(card => (
        <HelpCard key={card.title} title={card.title}>
          {card.rows.map((row, i) => (
            <HelpRow key={`${row.label}-${i}`} keys={row.label} action={row.text} />
          ))}
        </HelpCard>
      ))}
    </article>
  );
}
