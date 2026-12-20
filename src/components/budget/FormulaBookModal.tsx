import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, Check, Copy, CornerDownLeft } from 'lucide-react';
import { inputCls, parseSearchTags } from '@gabriel/ui-kit';
import Modal from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import { SettingSelect } from './SettingSelect';
import { clipboardWrite } from '../../lib/utils';
import { isImeConfirm } from '../../lib/keys';
import type { FormulaBookEntry, FormulaBookKind } from '../../lib/budget/formulaBook';
import { formatFormulaNumber } from '../../lib/budget/formulaEntry';

type BookCategory = 'all' | 'functions' | 'globals' | 'schedule' | 'units' | 'references' | 'errors';
type ItemCategory = Exclude<BookCategory, 'all'>;

interface BookItem {
  id: string;
  category: ItemCategory;
  /** Monospace identifier shown in the list (`ROUND(…)`, `CREW`). */
  title: string;
  /** Right-aligned at-a-glance value or short hint in the list. */
  summary: string;
  summaryTone?: 'normal' | 'warning' | 'error';
  /** Small uppercase label above the details title. */
  overline: string;
  detail: string;
  example?: string;
  /** Evaluated value / error / missing-date line in details. */
  result?: { text: string; tone: 'normal' | 'warning' | 'error' };
  entry?: FormulaBookEntry;
  action: 'insert' | 'reference-line' | 'copy' | 'none';
  copyText?: string;
  keywords?: string;
}

const CATEGORY_ORDER: ItemCategory[] = ['functions', 'globals', 'schedule', 'units', 'references', 'errors'];
const CATEGORY_LABEL: Record<BookCategory, string> = {
  all: 'All',
  functions: 'Functions',
  globals: 'Globals',
  schedule: 'Schedule',
  units: 'Units',
  references: 'References',
  errors: 'Errors',
};
const CATEGORY_OPTIONS: { v: BookCategory; l: string }[] = [
  { v: 'all', l: 'All' },
  ...CATEGORY_ORDER.map(id => ({ v: id as BookCategory, l: CATEGORY_LABEL[id] })),
];

const FORMULA_ERROR_FIXES: Record<string, string> = {
  '#REF!': 'Choose an existing line and property, or correct the symbol name.',
  '#CYCLE!': 'Formulas refer back to each other. Remove one reference from the loop.',
  '#DIV/0!': 'Change the number you’re dividing by. It can’t be zero.',
  '#VALUE!': 'Check brackets, commas, numbers and function argument counts. Qty and Mult must be 0 or more; Rate must be a valid amount.',
};

function formulaErrorFix(code: string | undefined): string | undefined {
  return code ? FORMULA_ERROR_FIXES[code] : undefined;
}

interface GuideRow {
  id: string;
  key: string;
  detail: string;
  example?: string;
  keywords?: string;
  referenceAction?: boolean;
}

const REFERENCE_GUIDE_ROWS: GuideRow[] = [
  {
    id: 'equals',
    key: '=',
    detail: 'Start a formula in Qty, Rate or Multiplier.',
    example: '=SHOOT_DAYS * 2',
    keywords: 'equals start formula begin expression',
  },
  {
    id: 'operators',
    key: '+ - * / ( )',
    detail: 'Use parentheses to group calculations and commas between arguments.',
    example: '=(SHOOT_DAYS + 2) * 1.5',
    keywords: 'operators arithmetic add subtract multiply divide brackets parentheses comma unary minus negative',
  },
  {
    id: 'reference-line',
    key: 'Reference another line',
    detail: 'Type @, choose a line, then select a property. Line formulas only.',
    example: '=@Camera hire.Rate * 2',
    keywords: 'reference another line @ =@ picker line property .Qty .Rate .Mult .Total',
    referenceAction: true,
  },
  {
    id: 'property-qty',
    key: '.Qty',
    detail: 'charged quantity',
    keywords: '@ @line.Qty @.Qty qty quantity charged',
  },
  {
    id: 'property-rate',
    key: '.Rate',
    detail: 'rate in the line’s currency',
    keywords: '@ @line.Rate @.Rate rate price currency',
  },
  {
    id: 'property-mult',
    key: '.Mult',
    detail: 'multiplier',
    keywords: '@ @line.Mult @.Mult mult multiplier x',
  },
  {
    id: 'property-total',
    key: '.Total',
    detail: 'line amount before fringes and currency conversion',
    keywords: '@ @line.Total @.Total total line amount before fringes fx currency conversion',
  },
  {
    id: 'grid-at',
    key: '@ in a Qty cell · =@ in a formula',
    detail: 'In a Qty cell, @ links a schedule source. In a formula field, =@ references another line.',
    keywords: '@ =@ qty grid cell schedule source link formula difference',
  },
];

const LIVE_SCHEDULE_KEYWORDS = 'LINK_QTY link_qty link qty live schedule quantity unavailable source pin formula charged';

function unitHoursSummary(entry: FormulaBookEntry): string {
  const match = /^(\d+(?:\.\d+)?)\s*h per/i.exec(entry.detail);
  if (match) return `${match[1]}h`;
  if (entry.error) return entry.error;
  return 'Unit';
}

function formatResult(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return formatFormulaNumber(value);
}

function categoryOfKind(kind: FormulaBookKind): ItemCategory {
  switch (kind) {
    case 'function': return 'functions';
    case 'project': return 'globals';
    case 'system': return 'schedule';
    case 'unit': return 'units';
    default: return 'references';
  }
}

const OVERLINE: Record<ItemCategory, string> = {
  functions: 'Functions',
  globals: 'Globals',
  schedule: 'Schedule',
  units: 'Units',
  references: 'References',
  errors: 'Errors',
};

function buildBookItems(entries: FormulaBookEntry[], query: string, hasLinkQtyEntry: boolean, onReferenceLine?: () => void): BookItem[] {
  const items: BookItem[] = [];
  for (const entry of entries) {
    const category = categoryOfKind(entry.kind);
    if (entry.kind === 'function') {
      items.push({
        id: `function:${entry.key}`,
        category,
        title: `${entry.key}(…)`,
        summary: entry.detail,
        overline: OVERLINE[category],
        detail: entry.detail,
        example: entry.example,
        entry,
        action: 'insert',
        copyText: entry.insert,
      });
      continue;
    }
    if (entry.kind === 'system' || entry.kind === 'project') {
      const err = entry.error ? formulaErrorFix(entry.error) : undefined;
      const result = entry.error
        ? { text: `Error ${entry.error}${err ? ` — ${err}` : ''}`, tone: 'error' as const }
        : entry.missing
          ? { text: 'Dates not set — value is 0', tone: 'warning' as const }
          : { text: `= ${formatResult(entry.value)}`, tone: 'normal' as const };
      items.push({
        id: `${entry.kind}:${entry.key}`,
        category,
        title: entry.key,
        summary: entry.error ? entry.error : entry.missing ? 'Dates not set' : formatResult(entry.value),
        summaryTone: entry.error ? 'error' : entry.missing ? 'warning' : 'normal',
        overline: OVERLINE[category],
        detail: entry.detail.replace(/\s*Error #\w+!\.?$/, '').replace(/\s*Calendar dates are not set; value is 0\.?$/, ''),
        result,
        entry,
        action: 'insert',
        copyText: entry.insert,
      });
      continue;
    }
    if (entry.kind === 'unit') {
      const result = entry.error
        ? { text: `Error ${entry.error}`, tone: 'error' as const }
        : undefined;
      items.push({
        id: `unit:${entry.label}`,
        category,
        title: entry.label,
        summary: entry.error ? entry.error : unitHoursSummary(entry),
        summaryTone: entry.error ? 'error' : 'normal',
        overline: OVERLINE[category],
        detail: entry.detail,
        example: entry.example,
        result,
        entry,
        action: entry.unitType === 'time' && entry.unitHoursValid === true ? 'insert' : 'none',
        copyText: entry.insert,
      });
      continue;
    }
    // Context (LINK_QTY) and any line entries are line/formula references.
    const label = entry.kind === 'context' ? 'LINK_QTY' : entry.key;
    items.push({
      id: `${entry.kind}:${entry.key}`,
      category: 'references',
      title: label,
      summary: entry.kind === 'context'
        ? (entry.value !== undefined ? formatResult(entry.value) : 'Live')
        : (entry.kind === 'line' ? (entry.account || 'Line') : 'Reference'),
      overline: OVERLINE.references,
      detail: entry.kind === 'context'
        ? `${entry.detail} Different from the charged @line.Qty.`
        : entry.detail,
      result: entry.error ? { text: `Error ${entry.error}`, tone: 'error' as const } : undefined,
      entry,
      action: entry.kind === 'context' ? 'insert' : (onReferenceLine ? 'reference-line' : 'copy'),
      copyText: entry.insert,
    });
  }

  for (const row of REFERENCE_GUIDE_ROWS) {
    items.push({
      id: `reference:${row.id}`,
      category: 'references',
      title: row.key,
      summary: '',
      overline: OVERLINE.references,
      detail: row.detail,
      example: row.example,
      action: row.referenceAction ? 'reference-line' : 'copy',
      copyText: row.id === 'reference-line' ? '@' : row.id === 'grid-at' ? '@' : row.key,
      keywords: row.keywords,
    });
  }
  if (!hasLinkQtyEntry) {
    items.push({
      id: 'reference:live-schedule',
      category: 'references',
      title: 'Live schedule quantity',
      summary: 'Unavailable',
      summaryTone: 'warning',
      overline: OVERLINE.references,
      detail: onReferenceLine
        ? 'Link this line to the schedule to use its live count.'
        : 'Live schedule quantity is available only in linked line formulas.',
      action: 'copy',
      keywords: LIVE_SCHEDULE_KEYWORDS,
    });
  }
  for (const [code, detail] of Object.entries(FORMULA_ERROR_FIXES)) {
    items.push({
      id: `error:${code}`,
      category: 'errors',
      title: code,
      summary: '',
      overline: OVERLINE.errors,
      detail,
      action: 'none',
      keywords: `error errors fix ${code} ${detail}`,
    });
  }

  const tags = parseSearchTags(query).map(tag => tag.toLowerCase());
  if (tags.length === 0) return items;
  const phrase = tags.join(' ').trim();
  const scored: Array<{ item: BookItem; score: number; order: number }> = [];
  items.forEach((item, order) => {
    const haystack = [
      item.title, item.summary, item.detail, item.example || '', item.keywords || '', item.overline,
      item.entry?.insert || '', item.entry?.lineId || '', item.entry?.account || '',
      typeof item.entry?.qty === 'number' ? String(item.entry.qty) : '',
    ].join(' ').toLowerCase();
    if (!tags.every(tag => haystack.includes(tag))) return;
    const title = item.title.toLowerCase();
    const bare = title.replace(/\(…\)$/, '');
    const score = bare === phrase || title === phrase
      ? 0
      : bare.startsWith(phrase) || title.startsWith(phrase)
        ? 1
        : title.includes(phrase)
          ? 2
          : (item.keywords || '').toLowerCase().includes(phrase)
            ? 3
            : 4;
    scored.push({ item, score, order });
  });
  scored.sort((a, b) => a.score - b.score || a.order - b.order);
  return scored.map(entry => entry.item);
}

/** The searchable formula reference (roadmap 346/440) — ONE modal shared by
 *  every `FormulaField`; the field keeps its caret/insert logic and supplies
 *  the entries. A fast three-pane browser: categories, scan-friendly results
 *  and one details pane (no card stack). Extracted so the Modals Studio can
 *  preview it without opening a budget sheet. */
export function FormulaBookModal({
  open, onClose, entries, readOnly, onInsert, showInsert = true, onReferenceLine, initialQuery = '',
}: {
  open: boolean;
  onClose: () => void;
  entries: FormulaBookEntry[];
  readOnly?: boolean;
  /** Return `false` to keep the book open when insertion was not possible. */
  onInsert: (entry: FormulaBookEntry) => boolean | void;
  /** Reference-only hosts (Library → Globals) swap Insert for Copy syntax. */
  showInsert?: boolean;
  /** Line fields only: insert `@` at the caret and open the line picker. */
  onReferenceLine?: () => void;
  /** Preselect a reference entry from global Help search. */
  initialQuery?: string;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<BookCategory>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const copiedTimer = useRef<number | null>(null);
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const hasLinkQtyEntry = useMemo(
    () => entries.some(entry => entry.kind === 'context' && entry.key.toUpperCase() === 'LINK_QTY'),
    [entries],
  );
  const canReferenceLine = Boolean(onReferenceLine) && showInsert;

  const searched = useMemo(
    () => buildBookItems(entries, query, hasLinkQtyEntry, onReferenceLine),
    [entries, query, hasLinkQtyEntry, onReferenceLine],
  );
  const counts = useMemo(() => {
    const map: Record<BookCategory, number> = { all: searched.length, functions: 0, globals: 0, schedule: 0, units: 0, references: 0, errors: 0 };
    for (const item of searched) map[item.category] += 1;
    return map;
  }, [searched]);
  const visible = useMemo(
    () => (category === 'all' ? searched : searched.filter(item => item.category === category)),
    [searched, category],
  );
  const selected = useMemo(
    () => visible.find(item => item.id === selectedId) ?? visible[0] ?? null,
    [visible, selectedId],
  );
  const selectedIndex = selected ? visible.findIndex(item => item.id === selected.id) : -1;
  const rowDomId = (index: number) => `${uid}-row-${index}`;

  useEffect(() => {
    if (open) {
      setQuery(initialQuery);
      setCategory('all');
      setSelectedId(null);
      setCopiedId(null);
    }
  }, [open, initialQuery]);

  useEffect(() => {
    if (!selectedId && visible.length > 0) setSelectedId(visible[0].id);
    else if (selectedId && visible.length > 0 && !visible.some(item => item.id === selectedId)) {
      setSelectedId(visible[0].id);
    }
  }, [visible, selectedId]);

  useEffect(() => {
    if (selectedIndex < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-formula-book-index="${selectedIndex}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex, category, query]);

  useEffect(() => () => {
    if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
  }, []);

  const focusInput = () => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
  };

  const moveSelection = (delta: number) => {
    if (visible.length === 0) return;
    const current = selectedIndex >= 0 ? selectedIndex : 0;
    const next = Math.max(0, Math.min(visible.length - 1, current + delta));
    setSelectedId(visible[next].id);
  };

  const primaryAction = (item: BookItem | null) => {
    if (!item) return null;
    if (showInsert) {
      if (item.action === 'insert' && item.entry) {
        return { kind: 'insert' as const, label: 'Insert', icon: <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" /> };
      }
      if (item.action === 'reference-line' && canReferenceLine) {
        return { kind: 'reference' as const, label: 'Insert @', icon: <CornerDownLeft className="w-3.5 h-3.5" aria-hidden="true" /> };
      }
      return null;
    }
    if (item.copyText) {
      return {
        kind: 'copy' as const,
        label: copiedId === item.id ? 'Copied' : 'Copy syntax',
        icon: copiedId === item.id ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />,
      };
    }
    return null;
  };

  const selectItem = (item: BookItem) => {
    setSelectedId(item.id);
    focusInput();
  };

  const runAction = (item: BookItem | null, action = primaryAction(item)) => {
    if (!item || !action) return;
    if (action.kind === 'insert') {
      if (readOnly) return;
      const inserted = onInsert(item.entry as FormulaBookEntry);
      if (inserted === false) return;
      onClose();
      return;
    }
    if (action.kind === 'reference') {
      if (readOnly) return;
      onReferenceLine?.();
      onClose();
      return;
    }
    if (action.kind === 'copy' && item.copyText) {
      void clipboardWrite(item.copyText);
      setCopiedId(item.id);
      if (copiedTimer.current) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopiedId(null), 1500);
    }
  };

  const onRootKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeConfirm(event)) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(1);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(-1);
      return;
    }
    if (event.key === 'Home' && event.target === inputRef.current) {
      event.preventDefault();
      if (visible.length > 0) setSelectedId(visible[0].id);
      return;
    }
    if (event.key === 'End' && event.target === inputRef.current) {
      event.preventDefault();
      if (visible.length > 0) setSelectedId(visible[visible.length - 1].id);
      return;
    }
    if (event.key === 'Enter') {
      const target = event.target as HTMLElement;
      if (target.tagName === 'BUTTON') return;
      event.preventDefault();
      runAction(selected);
    }
  };

  const action = primaryAction(selected);
  const summaryToneClass = (tone: BookItem['summaryTone']) =>
    tone === 'error'
      ? 'text-rose-500'
      : tone === 'warning'
        ? 'text-amber-600'
        : 'text-[color:var(--ui-text-faint)]';
  const itemResult = selected?.result;

  const detailsPane = selected ? (
    <div className="flex min-h-0 flex-col overflow-y-auto scrollbar-custom border-t border-[color:var(--ui-border)] p-4 md:w-[260px] md:shrink-0 md:border-l md:border-t-0" data-formula-book-details>
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">
        {selected.overline}
      </div>
      <h3 className="mt-1 break-words font-mono text-[13px] font-semibold leading-snug text-[color:var(--ui-text-strong)]">
        {selected.title}
      </h3>
      {itemResult && (
        <p
          className={`mt-1 break-words text-[11.5px] leading-snug tabular-nums ${
            itemResult.tone === 'error'
              ? 'text-rose-500'
              : itemResult.tone === 'warning'
                ? 'text-amber-600'
                : 'text-[color:var(--ui-text-strong)]'
          }`}
          data-formula-book-result
        >
          {itemResult.text}
        </p>
      )}
      <p className="mt-2 break-words text-[12px] leading-relaxed text-[color:var(--ui-text-muted)]">
        {selected.detail}
      </p>
      {selected.example && (
        <div className="mt-3 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-2.5 py-2" data-formula-book-example>
          <div className="text-[9.5px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Example</div>
          <code className="mt-1 block whitespace-pre-wrap break-words font-mono text-[11.5px] leading-snug text-[color:var(--ui-text-strong)]">
            {selected.example}
          </code>
        </div>
      )}
      {selected.category === 'references' && selected.entry?.kind === 'context' && (
        <p className="mt-2 text-[11px] leading-snug text-[color:var(--ui-text-faint)]">
          Live schedule quantity differs from the charged @line.Qty.
        </p>
      )}
    </div>
  ) : (
    <div className="flex min-h-0 flex-col items-center justify-center overflow-y-auto border-t border-[color:var(--ui-border)] p-4 text-center md:w-[260px] md:shrink-0 md:border-l md:border-t-0" data-formula-book-details>
      <p className="text-[11.5px] text-[color:var(--ui-text-faint)]">Select an entry to see details.</p>
    </div>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Formula book"
      icon={<BookOpen className="w-3.5 h-3.5" />}
      width="max-w-[860px]"
      footer={(
        <div className="flex w-full items-center gap-2" data-formula-book-footer>
          <div className="hidden min-w-0 flex-1 items-center gap-3 text-[10.5px] text-[color:var(--ui-text-faint)] sm:flex">
            <span><kbd className="font-sans">↑↓</kbd> Select</span>
            <span><kbd className="font-sans">↵</kbd> {showInsert ? 'Insert' : 'Copy'}</span>
            <span><kbd className="font-sans">Esc</kbd> Close</span>
          </div>
          <div className="ml-auto flex items-center gap-2">
            {action && (
              <ModalFooterButton
                variant="hero"
                onClick={() => runAction(selected, action)}
                disabled={showInsert && readOnly && action.kind !== 'copy'}
                data-formula-book-action={action.kind}
              >
                {action.icon} {action.label}
              </ModalFooterButton>
            )}
          </div>
        </div>
      )}
    >
      <div
        className="flex h-[min(560px,72dvh)] min-h-0 flex-col outline-none"
        data-formula-book
        onKeyDown={onRootKeyDown}
      >
        <div className="shrink-0 border-b border-[color:var(--ui-border)] px-4 py-3">
          <input
            ref={inputRef}
            className={`${inputCls('md')} w-full`}
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setCategory('all');
              setSelectedId(null);
              setCopiedId(null);
            }}
            placeholder="Search functions, symbols and references…"
            aria-label="Search the formula book"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${uid}-listbox`}
            aria-autocomplete="list"
            aria-activedescendant={selectedIndex >= 0 ? rowDomId(selectedIndex) : undefined}
            autoFocus
            spellCheck={false}
          />
          <div className="mt-2 md:hidden">
            <SettingSelect<BookCategory>
              value={category}
              options={CATEGORY_OPTIONS.map(option => ({ v: option.v, l: `${option.l} (${counts[option.v]})` }))}
              onChange={setCategory}
              ariaLabel="Formula book category"
            />
          </div>
        </div>
        <div className="sr-only" role="status" aria-live="polite" data-formula-book-count>
          {visible.length} {visible.length === 1 ? 'result' : 'results'}{query.trim() ? ` for ${query.trim()}` : ''}
        </div>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <nav
            className="hidden w-[150px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-[color:var(--ui-border)] p-2 md:flex"
            aria-label="Formula book categories"
            data-formula-book-categories
          >
            {CATEGORY_OPTIONS.map(option => {
              const active = category === option.v;
              return (
                <button
                  key={option.v}
                  type="button"
                  onClick={() => setCategory(option.v)}
                  aria-pressed={active}
                  className={`flex h-8 shrink-0 items-center justify-between gap-2 rounded-md px-2.5 text-left text-[11.5px] ${
                    active
                      ? 'bg-[var(--ui-item-hover-bg)] font-medium text-[color:var(--ui-text-strong)]'
                      : 'text-[color:var(--ui-text-muted)] hover:bg-[var(--ui-item-hover-bg)] hover:text-[color:var(--ui-text-strong)]'
                  }`}
                >
                  <span className="truncate">{option.l}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-[color:var(--ui-text-faint)]">{counts[option.v]}</span>
                </button>
              );
            })}
          </nav>
          <div
            ref={listRef}
            className="min-h-0 flex-1 overflow-y-auto scrollbar-custom p-1.5"
            id={`${uid}-listbox`}
            role="listbox"
            aria-label="Formula book results"
            data-formula-book-results
          >
            {visible.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 px-3 py-8 text-center" data-formula-book-empty>
                <p className="text-[12px] leading-relaxed text-[color:var(--ui-text-faint)]">
                  {query.trim()
                    ? `No matches for “${query.trim()}”. Try a symbol, @, a line property or a function.`
                    : 'No entries in this category.'}
                </p>
                {query.trim() && (
                  <button
                    type="button"
                    onClick={() => { setQuery(''); setCategory('all'); setCopiedId(null); focusInput(); }}
                    className="rounded-md border border-[color:var(--ui-border)] px-2.5 py-1 text-[11px] font-medium text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ui-accent-focus)]"
                  >
                    Clear search
                  </button>
                )}
              </div>
            ) : visible.map((item, index) => {
              const isSelected = selected?.id === item.id;
              return (
                <div
                  key={item.id}
                  id={rowDomId(index)}
                  role="option"
                  aria-selected={isSelected}
                  data-formula-book-row={item.id}
                  data-formula-book-index={index}
                  onClick={() => selectItem(item)}
                  onDoubleClick={() => runAction(item)}
                  className={`flex h-[34px] cursor-default select-none items-center gap-2 rounded-md px-2.5 ${
                    isSelected ? 'bg-[var(--ui-item-hover-bg)]' : 'hover:bg-[var(--ui-item-hover-bg)]'
                  }`}
                >
                  <span
                    className="min-w-0 flex-1 truncate font-mono text-[12px] text-[color:var(--ui-text-strong)]"
                    title={item.title}
                  >
                    {item.title}
                  </span>
                  {item.summary && (
                    <span
                      className={`max-w-[46%] shrink-0 truncate text-[11px] tabular-nums ${summaryToneClass(item.summaryTone)}`}
                      title={item.summary}
                    >
                      {item.summary}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {detailsPane}
        </div>
      </div>
    </Modal>
  );
}
