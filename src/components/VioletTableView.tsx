import { useEffect, useId, useRef, useState } from 'react';
import { inputCls, useKitTheme } from '@gabriel/ui-kit';
import { createDayTimesTheme } from '../lib/glideTheme';
import { textCell } from '../lib/glideCells';
import { registerInFlightEdits } from '../lib/inFlightEdits';
import type { CardAction, DraftEdit, VioletTable } from '../lib/violet/cards';
import { InlineGlideTable } from './InlineGlideTable';

export function CardButton({ action, run }: { action: CardAction; run: (id: string) => void }) {
  return <span>
    <button type="button" className="violet-chip" disabled={!!action.disabledReason}
      onClick={() => run(action.id)}>{action.label}</button>
    {action.disabledReason && <small className="block">{action.disabledReason}</small>}
  </span>;
}

export default function VioletTableView({ table, active, run, edit }: {
  table: VioletTable;
  active: boolean;
  run: (id: string) => void;
  edit?: (edits: DraftEdit[]) => void;
}) {
  const [grid, setGrid] = useState(false);
  const mode = useKitTheme()?.mode ?? 'light';
  const errorPrefix = useId();
  const dirtyRef = useRef<Set<string>>(new Set());
  useEffect(() => registerInFlightEdits(() => dirtyRef.current.size > 0), []);
  useEffect(() => { if (!active) dirtyRef.current.clear(); }, [active]);
  const { rows, columns, offset, total, previous, next } = table;
  if (!rows.length) return <p>{table.empty}</p>;
  const writable = new Set(columns.filter(c => active && edit && c.editor).map(c => c.key));
  const showGrid = active && grid;
  const errorId = (rowId: string, key: string) =>
    `${errorPrefix}-${rowId}-${key}`.replace(/[^a-zA-Z0-9_-]/g, '-');
  return <div className="space-y-2">
    <div className="flex items-center justify-between gap-2">
      <span className="tabular-nums">{offset + 1}–{offset + rows.length} of {total}</span>
      {active && <button className="violet-chip" type="button" onClick={() => setGrid(!grid)}>
        {grid ? 'List view' : 'Table view'}
      </button>}
    </div>
    {showGrid && <InlineGlideTable columns={columns} rows={rows.map(row => row.cells)}
      createTheme={size => createDayTimesTheme(size, mode)}
      columnSizing="fill" editableKeys={writable} readOnly={!writable.size}
      editors={Object.fromEntries(columns.flatMap(c => c.editor ? [[c.key, { kind: c.editor }]] : []))}
      getCellContent={(col, row) => textCell(row[col.key] ?? '', { readonly: !writable.has(col.key), align: col.align })}
      onEditingChange={editing => {
        if (editing) dirtyRef.current.add('grid');
        else dirtyRef.current.delete('grid');
      }}
      onCommit={changes => {
        if (!edit || changes.some(c => !rows[c.row] || !writable.has(c.colKey))) return;
        edit(changes.map(c => ({ rowId: rows[c.row].id, key: c.colKey, value: c.value })));
      }} />}
    <ul className="divide-y divide-[color:var(--ui-border)]">
      {rows.map(row => <li key={row.id} className="violet-row violet-beat">
        {!showGrid && <dl className="flex flex-1 flex-wrap gap-x-4 gap-y-1 items-start">
          {columns.map((c, i) => <div key={c.key} className="min-w-0 text-left"
            style={{ flex: `${Math.max(60, c.width ?? 120)} 1 0%` }}>
            <dt className="truncate text-[11px] text-[color:var(--ui-text-muted)]">{c.label}</dt>
            <dd className="tabular-nums font-medium break-words" style={i === 0 ? row.strip : undefined}>
              {writable.has(c.key) ? (() => {
                const cellKey = `${row.id}:${c.key}`;
                return <input key={row.cells[c.key]} className={`${inputCls('sm')} w-28 max-w-full`}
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
                  }} onBlur={e => {
                    dirtyRef.current.delete(cellKey);
                    if (e.target.value !== row.cells[c.key]) edit?.([{ rowId: row.id, key: c.key, value: e.target.value }]);
                  }} />;
              })() : row.cells[c.key] || '—'}
            </dd>
          </div>)}
        </dl>}
        {active && row.action && <CardButton action={row.action} run={run} />}
        {Object.entries(row.errors ?? {}).map(([key, error]) =>
          <p key={key} id={errorId(row.id, key)} className="w-full font-medium">
            {row.cells[columns[0].key]} · {error}
          </p>)}
      </li>)}
    </ul>
    {active && <div className="flex justify-between">
      {previous && <CardButton action={previous} run={run} />}
      {next && <div className="ml-auto"><CardButton action={next} run={run} /></div>}
    </div>}
  </div>;
}
