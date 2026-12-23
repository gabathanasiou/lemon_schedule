import { ArrowRight, Check, TriangleAlert } from 'lucide-react';
import type { VioletReply } from '../lib/violet';
import type { DraftEdit } from '../lib/violet/cards';
import type { VioletCard } from '../lib/violet/cards';
import { CAT_ICONS, getCustomIcon } from '../lib/categories';
import Button from './Button';
import VioletPortrait from './VioletPortrait';
import VioletTableView, { CardButton } from './VioletTableView';
import './violet.css';

interface Controls {
  active: boolean;
  run: (id: string) => void;
  edit?: (edits: DraftEdit[]) => void;
}

function Lines({ lines }: { lines: string[] }) {
  return <ol className="space-y-1">{lines.map((line, i) =>
    <li className="violet-beat" key={i}>{line}</li>)}</ol>;
}

function Card({ card, ...controls }: Controls & { card: VioletCard }) {
  const CardIcon = card.icon ? (CAT_ICONS[card.icon] || getCustomIcon(card.icon)) : null;
  return <section aria-label={card.title} className="violet-card space-y-2 text-xs leading-5">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
      <div className="flex min-w-0 items-center gap-1.5">
        {CardIcon && <CardIcon className="w-4 h-4 shrink-0" aria-hidden />}
        <h3 className="font-semibold text-sm">{card.title}</h3>
      </div>
      {card.kind === 'review' && <span>{card.status}</span>}
    </div>
    {card.kind === 'value' && <>
      <p className="text-2xl font-semibold tabular-nums tracking-tight">{card.display}</p>
      {!!card.steps?.length && <details><summary>Show working</summary><Lines lines={card.steps} /></details>}
    </>}
    {card.kind === 'sequence' && <Lines lines={card.steps} />}
    {card.kind === 'record' && <dl>{card.facts.map(f =>
      <div className="violet-row violet-beat" key={f.id}>
        <dt>{f.label}</dt><dd className="font-medium tabular-nums">{f.value}</dd>
      </div>)}</dl>}
    {card.kind === 'checklist' && <ul>{card.items.map(item =>
      <li className="flex gap-2 py-1" key={item.id}>
        {item.ok ? <Check size={16} aria-label="Passed" /> : <TriangleAlert size={16} aria-label="Warning" />}
        <div>{item.label}{item.detail && <p>{item.detail}</p>}</div>
      </li>)}</ul>}
    {card.kind === 'review' && <dl>{card.changes.map(f =>
      <div className="violet-row" key={f.id}><dt>{f.label}</dt>
        <dd className="flex flex-wrap gap-2 items-center tabular-nums">
          <span className="sr-only">From</span>{f.before}<ArrowRight size={14} aria-hidden />
          <span className="sr-only">To</span><strong>{f.value}</strong>
        </dd>
      </div>)}</dl>}
    {'table' in card && card.table && <VioletTableView table={card.table} {...controls} />}
    {!!card.notes?.length && <ul className="space-y-1">{card.notes.map((note, i) =>
      <li key={i}>{note}</li>)}</ul>}
    {card.basis && <p>{card.basis}</p>}
    {card.warnings?.map((warning, i) => <p className="flex gap-2 font-medium" key={i}>
      <TriangleAlert className="shrink-0" size={16} aria-label="Warning" />{warning}
    </p>)}
    {controls.active && !!card.actions?.length && <div className="flex flex-wrap gap-2">
      {card.actions.map(a => <CardButton action={a} key={a.id} run={controls.run} />)}
    </div>}
  </section>;
}

export default function VioletAnswer({ reply, send, ...controls }: Controls & {
  reply: VioletReply;
  send: (text: string) => void;
}) {
  const { card, text, details, sections, actions, source, choices, examples, kind, proposalId } = reply;
  const { active, run } = controls;
  const cardShowsValue = card?.kind === 'value' && card.display === text;
  return <article className="violet-answer space-y-2" data-motion={active && kind === 'answer' ? 'on' : 'off'}
    onClick={e => { e.currentTarget.dataset.motion = 'off'; }}
    onFocusCapture={e => { e.currentTarget.dataset.motion = 'off'; }}>
    <div className="flex items-start gap-2">
      <VioletPortrait size={24} />
      {!cardShowsValue && <div className="min-w-0 pt-0.5 text-sm leading-5 whitespace-pre-wrap">
        {kind === 'preview' && !card && <p className="text-xs font-semibold">Preview · No changes yet</p>}
        {text}
      </div>}
    </div>
    {card && <Card card={card} {...controls} />}
    {!card && !!details?.length && <div className="violet-card text-xs leading-5"><Lines lines={details} /></div>}
    {!card && !!sections?.length && <div className="space-y-1">
      {sections.map(section => (
        <details className="violet-card text-xs leading-5" key={section.title}>
          <summary>{section.title} ({section.lines.length})</summary>
          <Lines lines={section.lines} />
        </details>
      ))}
    </div>}
    {source && <details className="text-xs text-[color:var(--ui-text-muted)]">
      <summary>Source</summary>{source}
    </details>}
    {active && !!proposalId && !card?.actions?.length && <div className="flex gap-2">
      <Button type="button" variant="primary" onClick={() => send('yes')}>Apply change</Button>
      <Button type="button" variant="outline" onClick={() => send('no')}>Cancel</Button>
    </div>}
    {active && !!choices?.length && <div className="flex flex-wrap gap-2">
      {choices.map(c => <CardButton action={c} key={c.id} run={run} />)}
    </div>}
    {active && !!actions?.length && <div className="flex flex-wrap gap-2">
      {actions.map(a => <CardButton action={a} key={a.id} run={run} />)}
    </div>}
    {active && !!examples?.length && <div className="flex flex-wrap gap-2">
      {examples.map(s => <button type="button" key={s} className="violet-chip" onClick={() => send(s)}>{s}</button>)}
    </div>}
  </article>;
}
