import React from 'react';
import { BookOpen } from 'lucide-react';
import { RelativeEquationGhost } from '../RelativeEquation';
import type { FormulaBookEntry } from '../../lib/budget/formulaBook';
import { FormulaBookModal } from './FormulaBookModal';

/** Presentational leading chrome for `FormulaField`'s kit `FormulaInput`
 *  leading slot: inline math-mode toggle / `=` prefix, relative equation ghost,
 *  absolute-math arrow and the host-owned formula-book button. Rendered as a
 *  fragment so these become flex siblings of the kit field core. */

export function FormulaFieldBookButton({
  inline, inlineWrap, readOnly, ariaLabel, onOpen,
}: {
  inline: boolean;
  inlineWrap?: boolean;
  readOnly?: boolean;
  ariaLabel?: string;
  onOpen(): void;
}) {
  return (
    <button
      type="button"
      disabled={readOnly}
      style={{
        ...(inline
          ? (inlineWrap ? { top: 0 } : { top: '50%', transform: 'translateY(-50%)' })
          : {}),
        zIndex: 2,
      }}
      className={inline
        ? 'absolute right-1 flex items-center justify-center rounded p-1 min-w-[20px] min-h-[20px] text-[color:var(--gdg-text-medium,#71717a)] hover:text-[color:var(--gdg-text-dark,#18181b)] disabled:opacity-40 disabled:pointer-events-none'
        : 'absolute right-1.5 p-1 rounded text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)] disabled:opacity-40 disabled:pointer-events-none'}
      title="Formula book (F1)"
      aria-label={`Formula book${ariaLabel ? ` for ${ariaLabel}` : ''}`}
      aria-keyshortcuts="F1"
      data-formula-book
      onPointerDown={(e) => {
        if (readOnly) return;
        e.preventDefault();
        if (inline) e.stopPropagation();
      }}
      onMouseDown={(e) => {
        if (readOnly) return;
        e.preventDefault();
        if (inline) e.stopPropagation();
      }}
      onClick={(e) => {
        if (readOnly) return;
        if (inline) {
          e.preventDefault();
          e.stopPropagation();
        }
        onOpen();
      }}
    >
      <BookOpen className="w-3.5 h-3.5" />
    </button>
  );
}

export function FormulaFieldLeadingChrome({
  inline, inlineWrap, readOnly, ariaLabel, canToggleRelativeMode, relativeOperator,
  absoluteMathMode, relativeBaseLabel, relativeEquation, onOpenBook, onToggleRelative,
}: {
  inline: boolean;
  inlineWrap?: boolean;
  readOnly?: boolean;
  ariaLabel?: string;
  canToggleRelativeMode?: boolean;
  relativeOperator?: '+' | '-' | '*' | '/' | null;
  absoluteMathMode?: boolean;
  relativeBaseLabel?: string;
  relativeEquation?: { left: string; right: string; result: string } | null;
  onOpenBook(): void;
  onToggleRelative(): void;
}) {
  return (
    <>
      {inline && canToggleRelativeMode && !relativeOperator && (
        <button
          type="button"
          aria-label="Switch to math adjustment mode"
          title="Formula — click for math adjustment"
          className="shrink-0 select-none rounded px-0.5 text-[12px] leading-[16px] text-[color:var(--gdg-text-medium)] transition-all duration-150 ease-out active:scale-90"
          data-formula-mode-toggle
          onPointerDown={e => { e.preventDefault(); e.stopPropagation(); }}
          onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
          onClick={e => {
            e.preventDefault();
            e.stopPropagation();
            onToggleRelative();
          }}
        >
          =
        </button>
      )}
      {inline && !canToggleRelativeMode && !relativeOperator && !absoluteMathMode && (
        <span aria-hidden="true" className="shrink-0 select-none text-[12px] leading-[16px] text-[color:var(--gdg-text-medium)]">=</span>
      )}
      {relativeEquation && <RelativeEquationGhost kind="left">{relativeEquation.left}</RelativeEquationGhost>}
      {inline && absoluteMathMode && relativeBaseLabel && (
        <>
          <RelativeEquationGhost kind="left">{relativeBaseLabel}</RelativeEquationGhost>
          <span aria-hidden="true" className="shrink-0 select-none font-sans text-[12px] leading-[16px] text-[color:var(--gdg-text-medium,#71717a)]" data-formula-equation-arrow>→</span>
        </>
      )}
      <FormulaFieldBookButton
        inline={inline}
        inlineWrap={inlineWrap}
        readOnly={readOnly}
        ariaLabel={ariaLabel}
        onOpen={onOpenBook}
      />
    </>
  );
}

/** Shared formula-book modal layer: modal portals still bubble React events
 *  through this tree, so stop keyboard events before Glide's clip-region
 *  Enter/Escape handler while the book is open. */
export function FormulaFieldBookLayer({
  open, onClose, entries, readOnly, onInsert, onReferenceLine,
}: {
  open: boolean;
  onClose(): void;
  entries: FormulaBookEntry[];
  readOnly?: boolean;
  onInsert(entry: FormulaBookEntry): boolean | void;
  onReferenceLine?: () => void;
}) {
  return (
    <div
      className="contents"
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          if (open) onClose();
        }
      }}
    >
      <FormulaBookModal
        open={open}
        onClose={onClose}
        entries={entries}
        readOnly={readOnly}
        onInsert={onInsert}
        onReferenceLine={onReferenceLine}
      />
    </div>
  );
}
