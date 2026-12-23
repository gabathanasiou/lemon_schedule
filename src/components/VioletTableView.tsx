import { useEffect, useId, useRef } from 'react';
import { inputCls } from '@gabriel/ui-kit';
import { registerInFlightEdits } from '../lib/inFlightEdits';
import type { CardAction, DraftEdit, VioletTable } from '../lib/violet/cards';
import { columnLinkTarget, tableCategoryHint, VioletLinkValue } from './violet/cardLinks';

type RosterEntry = { name: string; role?: string };

/** Split a comma list cell at top level (roles may contain commas) and peel a
 *  trailing "(role)" off each person. Tiny, display-only — no data changes. */
function splitRoster(value: string): RosterEntry[] {
  const items: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    if (ch === ',' && depth === 0) {
      items.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) items.push(current.trim());
  return items.filter(Boolean).map(item => {
    const match = item.match(/^(.*?)\s*\(([^()]*)\)$/);
    if (!match || !match[1].trim()) return { name: match?.[2].trim() || item };
    return { name: match[1].trim(), role: match[2].trim() || undefined };
  });
}

export function CardButton({ action, run, send }: {
  action: CardAction; run: (id: string) => void; send: (text: string) => void;
}) {
  return <span className="violet-chip-wrap">
    <button type="button" className="violet-chip" disabled={!!action.disabledReason}
      onClick={() => action.prompt ? send(action.prompt) : run(action.id)}>{action.label}</button>
    {action.disabledReason && <small>{action.disabledReason}</small>}
  </span>;
}

/** Pager controls behave like texting "previous" / "next" follow-ups. */
function PagerButton({ action, direction, send }: {
  action: CardAction; direction: 'previous' | 'next'; send: (text: string) => void;
}) {
  return <button type="button" className="violet-chip" disabled={!!action.disabledReason}
    onClick={() => send(direction)}>{action.label}</button>;
}

export default function VioletTableView({ table, active, run, send, edit }: {
  table: VioletTable;
  active: boolean;
  run: (id: string) => void;
  send: (text: string) => void;
  edit?: (edits: DraftEdit[]) => void;
}) {
  const errorPrefix = useId();
  const dirtyRef = useRef<Set<string>>(new Set());
  useEffect(() => registerInFlightEdits(() => dirtyRef.current.size > 0), []);
  useEffect(() => { if (!active) dirtyRef.current.clear(); }, [active]);
  const { rows, columns, offset, total, previous, next } = table;
  const roster = !columns.some(c => c.editor) && !rows.some(r => r.action) && columns.length === 2
    && rows.some(r => splitRoster(r.cells[columns[1].key] || '').length >= 3);
  if (!rows.length) return <p className="violet-basis">{table.empty}</p>;
  if (roster) {
    return <div className="violet-roster">
      {rows.map(row => {
        const group = row.cells[columns[0].key] || '';
        const value = row.cells[columns[1].key] || '';
        const quiet = !value || /^none\b/i.test(value);
        const castGroup = /^cast\b/i.test(group);
        const crewGroup = /^crew\b/i.test(group);
        return <section key={row.id} className="violet-roster-group">
          <div className="violet-roster-title">{group}</div>
          <ul className={`violet-roster-list${quiet ? ' is-quiet' : ''}`}>
            {splitRoster(value).map((entry, i) => {
              const crewAsk = crewGroup && entry.role ? `Who is the ${entry.role}?` : null;
              return <li key={i}>
                {crewAsk ? (
                  <button type="button" className="violet-link violet-roster-entry" onClick={() => send(crewAsk)}>
                    <span className="violet-roster-name">{entry.name}</span>
                    <span className="violet-roster-role">{entry.role}</span>
                  </button>
                ) : <>
                  <span className="violet-roster-name">
                    {castGroup ? <VioletLinkValue value={entry.name} kind="cast" send={send} /> : entry.name}
                  </span>
                  {entry.role && !crewGroup && <span className="violet-roster-role">{entry.role}</span>}
                </>}
              </li>;
            })}
          </ul>
        </section>;
      })}
      {active && (previous || next) && <div className="violet-table-nav">
        {previous ? <PagerButton action={previous} direction="previous" send={send} /> : <span />}
        {next && <PagerButton action={next} direction="next" send={send} />}
      </div>}
    </div>;
  }
  const writable = new Set(columns.filter(c => active && edit && c.editor).map(c => c.key));
  const categoryCol = columns.find(c => c.key.toLowerCase() === 'category' || c.label.toLowerCase() === 'category');
  const categoryHint = tableCategoryHint(columns);
  const errorId = (rowId: string, key: string) =>
    `${errorPrefix}-${rowId}-${key}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  return <div className="violet-table">
    <div className="violet-table-meta"><span>{offset + 1}–{offset + rows.length} of {total}</span></div>
    <ul className="violet-rows">
      {rows.map(row => {
        const rowCategory = (categoryCol ? row.cells[categoryCol.key] : categoryHint) || undefined;
        return <li key={row.id} className="violet-row">
        <dl className="violet-table-row">
          {columns.map((c, i) => {
            const cellValue = row.cells[c.key] || '—';
            const link = columnLinkTarget(c, cellValue, { rowCategory, row: row.cells, columns });
            return <div key={c.key} className="violet-table-cell"
              style={{ flex: `${Math.max(60, c.width ?? 120)} 1 0%` }}>
              <dt>{c.label}</dt>
              <dd style={i === 0 ? row.strip : undefined}>
                {writable.has(c.key) ? (() => {
                  const cellKey = `${row.id}:${c.key}`;
                  return <input key={row.cells[c.key]} className={`${inputCls('sm')} violet-table-input`}
                    aria-label={`${row.cells[columns[0].key]} · ${c.label}`} aria-invalid={!!row.errors?.[c.key]}
                    aria-describedby={row.errors?.[c.key] ? errorId(row.id, c.key) : undefined}
                    defaultValue={row.cells[c.key]}
                    onChange={e => {
                      if (e.target.value !== row.cells[c.key]) dirtyRef.current.add(cellKey);
                      else dirtyRef.current.delete(cellKey);
                    }}
                    onKeyDown={e => {
                      if (!e.nativeEvent.isComposing && (e.key === 'Escape' || e.key === 'Enter')) {
                        e.stopPropagation();
                        if (e.key === 'Escape') {
                          dirtyRef.current.delete(cellKey);
                          e.currentTarget.value = row.cells[c.key] ?? '';
                        }
                        e.currentTarget.blur();
                      }
                    }}
                    onBlur={e => {
                      dirtyRef.current.delete(cellKey);
                      if (e.target.value !== row.cells[c.key]) edit?.([{ rowId: row.id, key: c.key, value: e.target.value }]);
                    }} />;
                })() : <VioletLinkValue value={cellValue} kind={link?.kind ?? null} link={link ?? undefined} send={send} />}
              </dd>
            </div>;
          })}
        </dl>
        {active && row.action && <CardButton action={row.action} run={run} send={send} />}
        {Object.entries(row.errors ?? {}).map(([key, error]) =>
          <p key={key} className="violet-error">
            {row.cells[columns[0].key]} · {error}
          </p>)}
        </li>;
      })}
    </ul>
    {active && (previous || next) && <div className="violet-table-nav">
      {previous ? <PagerButton action={previous} direction="previous" send={send} /> : <span />}
      {next && <PagerButton action={next} direction="next" send={send} />}
    </div>}
  </div>;
}
