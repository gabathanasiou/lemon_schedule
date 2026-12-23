import { useId, useState } from 'react';
import { ArrowRight, Check, ChevronRight, TriangleAlert } from 'lucide-react';
import type { VioletReply } from '../lib/violet';
import type { DraftEdit } from '../lib/violet/cards';
import type { VioletCard } from '../lib/violet/cards';
import { CAT_ICONS, getCustomIcon } from '../lib/categories';
import Button from './Button';
import VioletPortrait from './VioletPortrait';
import VioletTableView, { CardButton } from './VioletTableView';
import { dayNumberFrom, factLinkTarget, titleLinkTarget, VioletLinkedNote, VioletLinkValue } from './violet/cardLinks';
import { wordRevealDelay } from './violet/chatTiming';
import './violet.css';

interface Controls {
  active: boolean;
  run: (id: string) => void;
  send: (text: string) => void;
  edit?: (edits: DraftEdit[]) => void;
}

function Lines({ lines, marker }: { lines: string[]; marker?: 'number' | 'bullet' }) {
  return <ol className={`violet-lines${marker ? ` violet-lines--${marker}` : ''}`}>
    {lines.map((line, i) => <li key={i}>{line}</li>)}
  </ol>;
}

/** Prose that arrives word by word; whitespace stays plain so wrapping, copy and
 *  selection behave exactly like the original text. */
function WordText({ text }: { text: string }) {
  const parts = text.split(/(\s+)/).filter(Boolean);
  const count = parts.filter(part => /\S/.test(part)).length;
  let word = 0;
  return <>{parts.map((part, i) => {
    if (!/\S/.test(part)) return part;
    const delay = wordRevealDelay(word++, count);
    return <span className="violet-word" key={i} style={{ animationDelay: `${delay}ms` }}>{part}</span>;
  })}</>;
}

function Fold({ title, lines }: { title: string; lines: string[] }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const numbered = /^steps?$/i.test(title.trim());
  return <div className={`violet-fold${open ? ' is-open' : ''}`}>
    <button type="button" className="violet-fold-toggle" aria-expanded={open} aria-controls={panelId}
      onClick={() => setOpen(value => !value)}>
      <ChevronRight className="violet-fold-chev" size={13} aria-hidden />
      <span className="violet-fold-label">{title}</span>
      <span className="violet-count">{lines.length}</span>
    </button>
    <div id={panelId} className="violet-fold-panel" aria-hidden={!open}>
      <div className="violet-fold-clip">
        <div className="violet-fold-body"><Lines lines={lines} marker={numbered ? 'number' : 'bullet'} /></div>
      </div>
    </div>
  </div>;
}

function CardFoot({ card, active, run, send }: { card: VioletCard } & Pick<Controls, 'active' | 'run' | 'send'>) {
  return <>
    {!!card.notes?.length && <ul className="violet-notes">{card.notes.map((note, i) =>
      <li key={i}><VioletLinkedNote text={note} send={send} /></li>)}</ul>}
    {card.basis && <p className="violet-basis">{card.basis}</p>}
    {card.warnings?.map((warning, i) => <p className="violet-warning" key={i}>
      <TriangleAlert size={15} aria-label="Warning" />{warning}
    </p>)}
    {active && !!card.actions?.length && <div className="violet-actions">
      {card.actions.map(a => <CardButton action={a} key={a.id} run={run} send={send} />)}
    </div>}
  </>;
}

function Card({ card, ...controls }: Controls & { card: VioletCard }) {
  const CardIcon = card.icon ? (CAT_ICONS[card.icon] || getCustomIcon(card.icon)) : null;
  const recordCategory = card.kind === 'record'
    ? card.facts.find(f => f.id.toLowerCase() === 'category' || f.label.toLowerCase() === 'category')?.value
    : undefined;
  const dayFact = card.kind === 'record'
    ? card.facts.find(f => f.id.toLowerCase() === 'day' || f.id.toLowerCase() === 'shootday'
      || f.label.toLowerCase() === 'day' || f.label.toLowerCase() === 'shoot day')
    : undefined;
  const cardDay = dayNumberFrom(card.title) || (dayFact ? dayNumberFrom(dayFact.value) : null) || undefined;
  const titleParts = card.title.split(' · ');
  const titleHead = titleParts[0];
  const titleRest = titleParts.length > 1 ? ` · ${titleParts.slice(1).join(' · ')}` : '';
  const titleTail = titleParts.length > 1 ? titleParts[1].trim() : '';
  const titleCategory = recordCategory && titleTail.toLowerCase() === recordCategory.toLowerCase()
    ? recordCategory
    : card.icon && titleTail.toLowerCase() === card.icon.toLowerCase() ? titleTail : undefined;
  const titleLink = titleLinkTarget(titleHead, card.icon, titleCategory);
  return <section aria-label={card.title} className="violet-card">
    <div className="violet-card-head">
      <div className="violet-card-title">
        {CardIcon && <CardIcon size={14} aria-hidden />}
        <h3>
          {titleLink
            ? <VioletLinkValue value={titleHead} kind={titleLink.kind} link={titleLink} send={controls.send} />
            : titleHead}{titleRest}
        </h3>
      </div>
      {card.kind === 'review' && <span className="violet-card-status">{card.status}</span>}
    </div>
    {card.kind === 'value' && <>
      <p className="violet-value">{card.display}</p>
      {!!card.steps?.length && <Fold title="Show working" lines={card.steps} />}
    </>}
    {card.kind === 'sequence' && <Lines lines={card.steps} />}
    {card.kind === 'record' && <dl className="violet-facts">{card.facts.map(f => {
      const link = factLinkTarget(f, { category: recordCategory, day: cardDay });
      return <div className="violet-row" key={f.id}>
        <dt>{f.label}</dt>
        <dd><VioletLinkValue value={f.value} kind={link?.kind ?? null} link={link ?? undefined} send={controls.send} /></dd>
      </div>;
    })}</dl>}
    {card.kind === 'checklist' && <ul className="violet-checklist">{card.items.map(item =>
      <li key={item.id}>
        {item.ok ? <Check size={15} aria-label="Passed" /> : <TriangleAlert size={15} aria-label="Warning" />}
        <div>{item.label}{item.detail && <p>{item.detail}</p>}</div>
      </li>)}</ul>}
    {card.kind === 'review' && <dl className="violet-facts">{card.changes.map(f =>
      <div className="violet-row violet-change" key={f.id}>
        <dt>{f.label}</dt>
        <dd>
          <span className="sr-only">From</span><span className="violet-before">{f.before}</span>
          <ArrowRight size={13} aria-hidden />
          <span className="sr-only">To</span><strong>{f.value}</strong>
        </dd>
      </div>)}</dl>}
    {'table' in card && card.table && <VioletTableView table={card.table} {...controls} />}
    <CardFoot card={card} active={controls.active} run={controls.run} send={controls.send} />
  </section>;
}

export default function VioletAnswer({ reply, ...controls }: Controls & {
  reply: VioletReply;
}) {
  const { card, text, details, sections, actions, source, choices, examples, kind, proposalId } = reply;
  const { active, run, send } = controls;
  const valueHeadline = card?.kind === 'value' && card.display === text;
  const folds = valueHeadline
    ? (card.steps?.length ? [{ title: 'Show working', lines: card.steps }] : [])
    : !card
      ? [
          ...(details?.length ? [{ title: 'Show working', lines: details }] : []),
          ...(sections ?? []),
        ]
      : [];
  return <article className="violet-answer">
    <div className="violet-answer__top">
      <VioletPortrait size={24} />
      {valueHeadline ? (
        <div className="violet-bubble violet-bubble--value">
          <span className="violet-kicker">{card.title}</span>
          <strong className="violet-value">{card.display}</strong>
        </div>
      ) : (
        <div className="violet-bubble">
          {kind === 'preview' && !card && <p className="violet-kicker">Preview · No changes yet</p>}
          <WordText text={text} />
        </div>
      )}
    </div>
    {card && !valueHeadline && <Card card={card} {...controls} />}
    {!!folds.length && <div className="violet-folds">
      {folds.map((fold, i) => <Fold key={`${fold.title}-${i}`} title={fold.title} lines={fold.lines} />)}
    </div>}
    {valueHeadline && card && <CardFoot card={card} active={active} run={run} send={send} />}
    {active && !!actions?.length && <div className="violet-actions">
      {actions.map(a => <CardButton action={a} key={a.id} run={run} send={send} />)}
    </div>}
    {source && <p className="violet-source">Source: {source}</p>}
    {active && !!proposalId && !card?.actions?.length && <div className="violet-actions">
      <Button type="button" variant="primary" className="violet-cta" onClick={() => send('yes')}>Apply change</Button>
      <Button type="button" variant="outline" onClick={() => send('no')}>Cancel</Button>
    </div>}
    {active && !!choices?.length && <div className="violet-actions">
      {choices.map(c => <CardButton action={c} key={c.id} run={run} send={send} />)}
    </div>}
    {active && !!examples?.length && <div className="violet-examples">
      {examples.map(s => <button type="button" key={s} className="violet-chip" onClick={() => send(s)}>{s}</button>)}
    </div>}
  </article>;
}
