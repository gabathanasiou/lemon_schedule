import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, ChevronDown, CornerDownLeft } from 'lucide-react';
import { inputCls, parseSearchTags } from '@gabriel/ui-kit';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Button from '../Button';
import { formulaBookKindLabel, searchFormulaBook, type FormulaBookEntry } from '../../lib/budget/formulaBook';

const BOOK_KINDS = ['system', 'project', 'context', 'line', 'function'] as const;
const ROW_CLASS = 'flex items-start gap-2 rounded-md border border-[color:var(--ui-border)] px-2 py-1.5';
const HEADING_CLASS = 'text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]';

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

const ERROR_GUIDE_ROWS: GuideRow[] = Object.entries(FORMULA_ERROR_FIXES).map(([code, detail]) => ({
  id: `error-${code}`,
  key: code,
  detail,
  keywords: `error errors fix ${code} ${detail}`,
}));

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

/** The searchable formula reference (roadmap 346/440) — ONE modal shared by
 *  every `FormulaField`; the field keeps its caret/insert logic and supplies
 *  the entries. Extracted so the Modals Studio can preview it without opening
 *  a budget sheet. */
export function FormulaBookModal({
  open, onClose, entries, readOnly, onInsert, showInsert = true, onReferenceLine,
}: {
  open: boolean;
  onClose: () => void;
  entries: FormulaBookEntry[];
  readOnly?: boolean;
  onInsert: (entry: FormulaBookEntry) => void;
  /** Reference-only hosts (Library → Globals) hide the insert action. */
  showInsert?: boolean;
  /** Line fields only: insert `@` at the caret and open the line picker. */
  onReferenceLine?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [guideOpen, setGuideOpen] = useState(false);
  const guideRowsId = React.useId();
  const bookEntries = useMemo(() => searchFormulaBook(entries, query), [entries, query]);
  const tags = useMemo(() => parseSearchTags(query), [query]);
  const hasLinkQtyEntry = useMemo(
    () => entries.some(entry => entry.kind === 'context' && entry.key.toUpperCase() === 'LINK_QTY'),
    [entries],
  );
  const canReferenceLine = Boolean(onReferenceLine) && showInsert;

  useEffect(() => {
    if (open) {
      setQuery('');
      setGuideOpen(false);
    }
  }, [open]);

  const guideRows = useMemo<GuideRow[]>(() => {
    const rows: GuideRow[] = [...REFERENCE_GUIDE_ROWS];
    if (!hasLinkQtyEntry) {
      rows.push({
        id: 'live-schedule',
        key: 'Live schedule quantity',
        detail: onReferenceLine
          ? 'Link this line to the schedule to use its live count.'
          : 'Live schedule quantity is available only in linked line formulas.',
        keywords: LIVE_SCHEDULE_KEYWORDS,
      });
    }
    rows.push(...ERROR_GUIDE_ROWS);
    if (tags.length === 0) return rows;
    return rows.filter(row => {
      const haystack = [row.key, row.detail, row.example || '', row.keywords || ''].join(' ').toLowerCase();
      return tags.every(tag => haystack.includes(tag));
    });
  }, [hasLinkQtyEntry, onReferenceLine, tags]);

  useEffect(() => {
    if (tags.length === 0) setGuideOpen(false);
    else if (guideRows.length > 0) setGuideOpen(true);
  }, [tags, guideRows.length]);

  const guideVisible = guideRows.length > 0 && guideOpen;
  const hasResults = bookEntries.length > 0 || guideRows.length > 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Formula book"
      icon={<BookOpen className="w-3.5 h-3.5" />}
      width="max-w-lg"
      footer={<ModalFooter><ModalFooterButton onClick={onClose}>Done</ModalFooterButton></ModalFooter>}
    >
      <div className="p-5 space-y-3">
        <input
          className={`${inputCls('md')} w-full`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search functions, references and symbols…"
          aria-label="Search the formula book"
          autoFocus
        />
        {guideRows.length > 0 && (
          <section className="space-y-1" data-formula-book-guide>
            <button
              type="button"
              onClick={() => setGuideOpen(prev => !prev)}
              aria-expanded={guideVisible}
              aria-controls={guideRowsId}
              className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1.5 text-left hover:bg-[var(--ui-item-hover-bg)]"
            >
              <span className={HEADING_CLASS}>Reference guide</span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 text-[color:var(--ui-text-faint)] transition-transform ${guideVisible ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {guideVisible && (
              <div id={guideRowsId} className="space-y-1">
                {guideRows.map(row => (
                  <div key={row.id} className={ROW_CLASS} data-formula-book-guide-row={row.id}>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-sans font-semibold text-[color:var(--ui-text-strong)] break-words">{row.key}</p>
                      <p className="text-[10px] text-[color:var(--ui-text-muted)] break-words">{row.detail}</p>
                      {row.example && <p className="text-[10px] font-sans text-[color:var(--ui-text-faint)] mt-0.5 break-words">{row.example}</p>}
                    </div>
                    {row.referenceAction && canReferenceLine && (
                      <Button
                        variant="subtle"
                        onClick={() => { if (!readOnly) { onReferenceLine?.(); onClose(); } }}
                        disabled={readOnly}
                        title="Insert @ and choose a line"
                      >
                        <CornerDownLeft className="w-3.5 h-3.5" /> Insert @
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
        {BOOK_KINDS.map(kind => {
          const rows = bookEntries.filter(entry => entry.kind === kind);
          if (rows.length === 0) return null;
          return (
            <section key={kind} className="space-y-1">
              <h3 className={HEADING_CLASS}>{formulaBookKindLabel(kind)}</h3>
              {rows.map(entry => {
                const errorFix = formulaErrorFix(entry.error);
                const detail = entry.kind === 'context'
                  ? `${entry.detail} Different from the charged @line.Qty.`
                  : entry.detail;
                return (
                  <div key={`${entry.kind}:${entry.key}`} className={ROW_CLASS}>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-sans font-semibold text-[color:var(--ui-text-strong)] break-words">
                        {entry.key}{entry.kind === 'function' ? '(…)' : ''}
                        {entry.value !== undefined && <span className="ml-2 font-sans text-[10px] font-normal text-[color:var(--ui-text-faint)]">= {entry.value}</span>}
                        {entry.error && (
                          <span className="ml-2 font-sans text-[10px] font-normal text-rose-600">
                            error {entry.error}{errorFix ? ` — ${errorFix}` : ''}
                          </span>
                        )}
                        {entry.missing && !entry.error && <span className="ml-2 font-sans text-[10px] font-normal text-amber-700">dates not set</span>}
                      </p>
                      <p className="text-[10px] text-[color:var(--ui-text-muted)] break-words">{detail}</p>
                      {entry.example && <p className="text-[10px] font-sans text-[color:var(--ui-text-faint)] mt-0.5 break-words">{entry.example}</p>}
                    </div>
                    {showInsert && (
                      <Button variant="subtle" onClick={() => { onInsert(entry); onClose(); }} disabled={readOnly} title={`Insert ${entry.key}`}>
                        <CornerDownLeft className="w-3.5 h-3.5" /> Insert
                      </Button>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}
        {!hasResults && (
          <p className="text-xs text-[color:var(--ui-text-faint)]">
            {query.trim()
              ? `No matches for “${query.trim()}”. Try a symbol, @, a line property or a function.`
              : 'No symbols, functions or references available.'}
          </p>
        )}
      </div>
    </Modal>
  );
}
