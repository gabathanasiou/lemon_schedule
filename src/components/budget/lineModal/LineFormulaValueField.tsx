import React from 'react';
import { Sigma } from 'lucide-react';
import type { BudgetUnit } from '../../../types';
import type { FormulaBookEntry } from '../../../lib/budget/formulaBook';
import type { FormulaPreview } from '../../../lib/budget/formulaEntry';
import type { FormulaLineRefsContext } from '../../../lib/budget/formulaLinePicker';
import { FormulaField } from '../FormulaField';

/** One General value field: the numeric control at rest, switching in place to
 *  the shared FormulaField for a stored formula or after `=` / Σ. */
export function LineFormulaValueField({
  field, formulaValue, onCommitFormula, editable, addLabel, ariaLabel, placeholder,
  entries, lineRefs, units, preview, numeric, clearValidation, result = null, className = '',
}: {
  field: 'qty' | 'rate' | 'x';
  formulaValue: string;
  onCommitFormula: (value: string) => void;
  editable: boolean;
  addLabel: string;
  ariaLabel: string;
  placeholder: string;
  entries: FormulaBookEntry[];
  lineRefs: FormulaLineRefsContext;
  units?: readonly BudgetUnit[];
  preview: (draft: string) => FormulaPreview | null;
  numeric: React.ReactNode;
  clearValidation?: () => void;
  /** Canonical computed value/error for the stored formula, shown beside it. */
  result?: { text: string; error?: boolean } | null;
  className?: string;
}) {
  const stored = formulaValue.trim();
  const [adding, setAdding] = React.useState(false);
  const [focusedInside, setFocusedInside] = React.useState(false);
  const active = stored !== '' || adding;
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const latestStoredRef = React.useRef(stored);
  latestStoredRef.current = stored;
  const cancelAddingRef = React.useRef(false);
  const focusTargetRef = React.useRef<'formula' | 'numeric' | null>(null);

  React.useEffect(() => {
    if (stored) setAdding(false);
  }, [stored]);

  React.useEffect(() => {
    const target = focusTargetRef.current;
    if (!target) return;
    focusTargetRef.current = null;
    requestAnimationFrame(() => {
      const root = wrapperRef.current;
      if (!root || !root.isConnected) return;
      const el = target === 'formula'
        ? root.querySelector<HTMLElement>('[data-formula-field] input, [data-formula-field] textarea')
        : root.querySelector<HTMLElement>('input');
      if (!el) return;
      el.focus();
      if (target === 'numeric' && el instanceof HTMLInputElement) el.select();
    });
  }, [active]);

  const openFormula = () => {
    if (!editable) return;
    clearValidation?.();
    focusTargetRef.current = 'formula';
    setAdding(true);
  };

  const onKeyDownCapture = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (active || !editable) return;
    if (event.key !== '=' || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (!target || target.tagName !== 'INPUT' || (target as HTMLInputElement).disabled) return;
    event.preventDefault();
    event.stopPropagation();
    openFormula();
  };

  const onFocusCapture = () => {
    setFocusedInside(true);
  };

  const onBlurCapture = (event: React.FocusEvent<HTMLDivElement>) => {
    const root = event.currentTarget;
    const next = event.relatedTarget as Node | null;
    if (!next || !root.contains(next)) setFocusedInside(false);
    if (!adding || stored) return;
    requestAnimationFrame(() => {
      if (!root.isConnected) return;
      const doc = root.ownerDocument;
      const activeEl = doc.activeElement as HTMLElement | null;
      if (activeEl && root.contains(activeEl)) return;
      const rootDialog = root.closest('[role="dialog"]');
      const activeDialog = activeEl?.closest?.('[role="dialog"]') ?? null;
      // Keep the entry alive while the shared formula book owns focus.
      if (activeDialog && activeDialog !== rootDialog) return;
      if (!latestStoredRef.current) setAdding(false);
    });
  };

  // Escape while adding a fresh formula cancels the entry and returns to the
  // plain number without closing the line modal. The listener attaches only
  // while that entry is focused, after FormulaField's own suggestions listener
  // has registered, so an open suggestion panel still dismisses first.
  React.useEffect(() => {
    if (!adding || stored || !focusedInside) return;
    const doc = typeof document !== 'undefined' ? document : null;
    const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    if (!win) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelAddingRef.current = true;
      focusTargetRef.current = 'numeric';
      setAdding(false);
      requestAnimationFrame(() => { cancelAddingRef.current = false; });
    };
    win.addEventListener('keydown', onKey, { capture: true });
    return () => win.removeEventListener('keydown', onKey, { capture: true });
  }, [adding, stored, focusedInside]);

  const handleCommit = (value: string) => {
    if (cancelAddingRef.current) return;
    onCommitFormula(value.trim());
  };

  return (
    <div
      ref={wrapperRef}
      data-budget-formula-cell={field}
      data-budget-formula-active={active ? 'true' : 'false'}
      className="flex min-w-0 items-start gap-1"
      onKeyDownCapture={onKeyDownCapture}
      onFocusCapture={onFocusCapture}
      onBlurCapture={onBlurCapture}
    >
      {active ? (
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 [&_[data-formula-book]]:z-10">
          <div className="min-w-0 flex-1 basis-48">
            <FormulaField
              value={formulaValue}
              onCommit={handleCommit}
              entries={entries}
              readOnly={!editable}
              ariaLabel={ariaLabel}
              placeholder={placeholder}
              lineRefs={lineRefs}
              units={units}
              preview={preview}
            />
          </div>
          {stored && result && (
            <span
              data-budget-formula-value={field}
              title={result.error ? `${ariaLabel} error` : `${ariaLabel} result`}
              className={`ml-auto max-w-full shrink-0 truncate text-right text-[11px] tabular-nums ${result.error ? 'text-rose-600' : 'text-[color:var(--ui-text-muted)]'}`}
            >
              {result.text}
            </span>
          )}
        </div>
      ) : (
        <>
          <div className="min-w-0 flex-1">{numeric}</div>
          <button
            type="button"
            aria-label={addLabel}
            title="Use a formula (=)"
            disabled={!editable}
            data-budget-formula-toggle={field}
            onClick={openFormula}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] transition-colors hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
          >
            <Sigma className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
