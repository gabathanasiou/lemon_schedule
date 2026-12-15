import React from 'react';
import { NumberInput, inputCls } from '@gabriel/ui-kit';
import { CommitInput } from '../CommitInput';
import { isMoneyParseError, parseMoneyInput } from '../../lib/budget/format';
import { isBudgetMultiplierParseError, parseBudgetMultiplierInputResult } from '../../lib/budget/budgetNumber';
import { isBudgetQtyParseError, parseBudgetQtyInputResult } from '../../lib/budget/lineQty';
import { isImeConfirm } from '../../lib/keys';
import { useEscapeCapture } from '../../lib/dropdown';

/** Shared modal field row: fixed label column + flexible control. */
export function BudgetField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2 min-w-0">
      <span className="w-24 shrink-0 text-xs text-[color:var(--ui-text-muted)]">{label}</span>
      <div className="flex-1 min-w-0">{children}</div>
    </label>
  );
}

/** Modal text input on the kit's tokenized field (never a raw white box). */
export function BudgetInput({ value, onCommit, readOnly, placeholder, autoFocus, onEscape }: {
  value: string;
  onCommit: (v: string) => void;
  readOnly?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  onEscape?: () => void;
}) {
  return (
    <CommitInput
      value={value}
      onCommit={onCommit}
      readOnly={readOnly}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onEscape={onEscape}
      className={`${inputCls('md')} w-full`}
    />
  );
}

/**
 * Budget numeric fields — thin adapters over the kit `NumberInput`, the ONE
 * numeric primitive (`docs/BUDGETING-SURFACES.md` §10). Money crosses the
 * boundary as integer cents; these only format/parse.
 */

export function NumberField({
  value, onCommit, readOnly, min = -1_000_000_000, max = 1_000_000_000, step = 1, ariaLabel, placeholder,
}: {
  value: number;
  onCommit: (value: number) => void;
  readOnly?: boolean;
  min?: number;
  max?: number;
  step?: number;
  ariaLabel?: string;
  placeholder?: string;
}) {
  return (
    <NumberInput
      value={value}
      min={min}
      max={max}
      fallback={0}
      step={step}
      onCommit={onCommit}
      readOnly={readOnly}
      ariaLabel={ariaLabel}
      placeholder={placeholder}
    />
  );
}

/** Format integer cents as an editable plain decimal string without float
 *  drift (whole = exact integer division; fraction = exact remainder). */
function centsToInput(cents: number): string {
  const n = Number.isFinite(cents) ? Math.round(cents) : 0;
  const abs = Math.abs(n);
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${n < 0 ? '-' : ''}${whole}.${frac}`;
}

/**
 * Modal money field — the ONE validated money input (roadmap 396). Accepts
 * decimal/grouping conventions and currency symbols via `parseMoneyInput`;
 * invalid/blank input keeps the prior amount and shows an inline error.
 * Commits integer cents on blur/Enter; Escape reverts.
 */
export function MoneyField({
  cents, onCommit, readOnly, symbol, ariaLabel, onValidationChange, validationError,
}: {
  cents: number;
  onCommit: (cents: number) => void;
  readOnly?: boolean;
  symbol?: string;
  ariaLabel?: string;
  /** Reports the inline validation error (or null) so a host such as the
   *  tabbed ExpenseModal can surface it while the field's panel is inactive. */
  onValidationChange?: (error: string | null) => void;
  /** Parent-held error (controlled when defined) so a remounted tab still
   *  shows the rejection message after keeping the prior amount. */
  validationError?: string | null;
}) {
  const priorCents = Number.isFinite(cents) ? Math.round(cents) : 0;
  const [draft, setDraft] = React.useState(() => centsToInput(priorCents));
  const [active, setActive] = React.useState(false);
  const [localError, setLocalErrorState] = React.useState<string | null>(null);
  const error = validationError !== undefined ? validationError : localError;
  const errorRef = React.useRef<string | null>(error);
  errorRef.current = error;
  const cancelRef = React.useRef(false);
  const validationRef = React.useRef(onValidationChange);
  validationRef.current = onValidationChange;

  const setError = React.useCallback((next: string | null) => {
    if (errorRef.current === next) return;
    errorRef.current = next;
    setLocalErrorState(next);
    validationRef.current?.(next);
  }, []);

  const commit = () => {
    setActive(false);
    const parsed = parseMoneyInput(draft);
    if (isMoneyParseError(parsed)) {
      setError(parsed.error);
      setDraft(centsToInput(priorCents));
      return;
    }
    if (parsed.blank) {
      setError('Enter an amount — use 0 for zero.');
      setDraft(centsToInput(priorCents));
      return;
    }
    setError(null);
    setDraft(centsToInput(parsed.cents));
    if (parsed.cents !== priorCents) onCommit(parsed.cents);
  };

  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 min-w-0">
        {symbol && <span className="text-xs text-[color:var(--ui-text-faint)] shrink-0">{symbol}</span>}
        <input
          type="text"
          role="spinbutton"
          inputMode="decimal"
          autoComplete="off"
          aria-label={ariaLabel}
          aria-valuenow={priorCents / 100}
          aria-invalid={error ? true : undefined}
          disabled={readOnly}
          value={active ? draft : centsToInput(priorCents)}
          className={`${inputCls('md')} w-full min-w-0`}
          onFocus={e => {
            setDraft(centsToInput(priorCents));
            setActive(true);
            e.currentTarget.select();
          }}
          onChange={e => {
            setDraft(e.target.value);
            setActive(true);
            if (error) setError(null);
          }}
          onBlur={() => {
            if (cancelRef.current) {
              cancelRef.current = false;
              setActive(false);
              setDraft(centsToInput(priorCents));
              return;
            }
            commit();
          }}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              e.preventDefault();
              cancelRef.current = true;
              setError(null);
              setDraft(centsToInput(priorCents));
              e.currentTarget.blur();
              return;
            }
            if (e.key === 'Enter' && !isImeConfirm(e)) {
              e.currentTarget.blur();
              return;
            }
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              const parsed = parseMoneyInput(draft);
              const base = parsed.ok && !parsed.blank ? parsed.cents : priorCents;
              const next = base + (e.key === 'ArrowUp' ? 100 : -100);
              if (!Number.isSafeInteger(next)) return;
              setError(null);
              setDraft(centsToInput(next));
              if (next !== priorCents) onCommit(next);
            }
          }}
        />
      </div>
      {error && <p role="alert" className="text-[10px] text-rose-600 mt-1">{error}</p>}
    </div>
  );
}

function multiplierToInput(value: number): string {
  return String(Number.isFinite(value) && value >= 0 ? value : 1);
}

/**
 * Modal multiplier field — the ONE validated X input (roadmap 396/416). Uses
 * the same strict parser as the grid: blank/malformed/negative input keeps the
 * prior multiplier and shows an inline error instead of falling back to 0.
 */
export function MultiplierField({
  value, onCommit, readOnly, ariaLabel, onValidationChange, validationError,
}: {
  value: number;
  onCommit: (value: number) => void;
  readOnly?: boolean;
  ariaLabel?: string;
  /** Reports the inline validation error (or null) so the tabbed line dialog
   *  can surface it while the field's General panel is inactive. */
  onValidationChange?: (error: string | null) => void;
  /** Parent-held error (controlled when defined) so remounting the General
   *  tab still shows the rejection message after keeping the prior value. */
  validationError?: string | null;
}) {
  const priorValue = Number.isFinite(value) ? value : 1;
  const [draft, setDraft] = React.useState(() => multiplierToInput(priorValue));
  const [active, setActive] = React.useState(false);
  const [localError, setLocalErrorState] = React.useState<string | null>(null);
  const error = validationError !== undefined ? validationError : localError;
  const errorRef = React.useRef<string | null>(error);
  errorRef.current = error;
  const cancelRef = React.useRef(false);
  const validationRef = React.useRef(onValidationChange);
  validationRef.current = onValidationChange;

  const setError = React.useCallback((next: string | null) => {
    if (errorRef.current === next) return;
    errorRef.current = next;
    setLocalErrorState(next);
    validationRef.current?.(next);
  }, []);

  const commit = () => {
    setActive(false);
    const parsed = parseBudgetMultiplierInputResult(draft);
    if (isBudgetMultiplierParseError(parsed)) {
      setError(parsed.error);
      setDraft(multiplierToInput(priorValue));
      return;
    }
    setError(null);
    setDraft(multiplierToInput(parsed.multiplier));
    if (parsed.multiplier !== priorValue) onCommit(parsed.multiplier);
  };

  return (
    <div className="min-w-0">
      <input
        type="text"
        role="spinbutton"
        inputMode="decimal"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-valuenow={priorValue}
        aria-invalid={error ? true : undefined}
        disabled={readOnly}
        value={active ? draft : multiplierToInput(priorValue)}
        className={`${inputCls('md')} w-full min-w-0`}
        onFocus={e => {
          setDraft(multiplierToInput(priorValue));
          setActive(true);
          e.currentTarget.select();
        }}
        onChange={e => {
          setDraft(e.target.value);
          setActive(true);
          if (error) setError(null);
        }}
        onBlur={() => {
          if (cancelRef.current) {
            cancelRef.current = false;
            setActive(false);
            setDraft(multiplierToInput(priorValue));
            return;
          }
          commit();
        }}
        onKeyDown={e => {
          if (e.key === 'Escape') {
            e.preventDefault();
            cancelRef.current = true;
            setError(null);
            setDraft(multiplierToInput(priorValue));
            e.currentTarget.blur();
            return;
          }
          if (e.key === 'Enter' && !isImeConfirm(e)) {
            e.currentTarget.blur();
            return;
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const parsed = parseBudgetMultiplierInputResult(draft);
            const base = parsed.ok ? parsed.multiplier : priorValue;
            const next = Math.max(0, base + (e.key === 'ArrowUp' ? 1 : -1));
            if (!Number.isFinite(next)) return;
            setError(null);
            setDraft(multiplierToInput(next));
            if (next !== priorValue) onCommit(next);
          }
        }}
      />
      {error && <p role="alert" className="text-[10px] text-rose-600 mt-1">{error}</p>}
    </div>
  );
}

function qtyToInput(value: number): string {
  return String(Number.isFinite(value) && value >= 0 ? value : 0);
}

/**
 * Modal quantity field — the ONE validated Qty input (roadmap 421). Uses the
 * same strict parser as the sheet (`parseBudgetQtyInputResult`): blank or
 * malformed input keeps the prior effective quantity and shows an inline
 * error; a typed negative is saved as 0 with an explicit notice (never a
 * silent clamp). Escape cancels, Enter/blur commits. Read-only keeps the
 * input focusable/inspectable (`readOnly`, never a disabled box).
 */
export function QtyField({
  value, onCommit, readOnly, ariaLabel, placeholder, onValidationChange, validationError,
}: {
  value: number;
  onCommit: (value: number) => void;
  readOnly?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  /** Reports the inline validation error (or null) so the tabbed line dialog
   *  can surface it while the General panel is inactive. */
  onValidationChange?: (error: string | null) => void;
  /** Parent-held error (controlled when defined) so a remounted tab still
   *  shows the rejection after keeping the prior value. */
  validationError?: string | null;
}) {
  const priorValue = Number.isFinite(value) && value >= 0 ? value : 0;
  const feedbackId = React.useId();
  const [draft, setDraft] = React.useState(() => qtyToInput(priorValue));
  const [active, setActive] = React.useState(false);
  const [localError, setLocalErrorState] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const error = validationError !== undefined ? validationError : localError;
  const errorRef = React.useRef<string | null>(error);
  errorRef.current = error;
  const cancelRef = React.useRef(false);
  const validationRef = React.useRef(onValidationChange);
  validationRef.current = onValidationChange;

  const setError = React.useCallback((next: string | null) => {
    if (errorRef.current === next) return;
    errorRef.current = next;
    setLocalErrorState(next);
    validationRef.current?.(next);
  }, []);

  // Escape while the field is being edited cancels ONLY this edit: the window
  // capture interceptor runs before Radix's document-capture dismiss handler,
  // so the enclosing line dialog stays open (same contract as FormulaField).
  useEscapeCapture(active && !readOnly, () => {
    cancelRef.current = true;
    setError(null);
    setNotice(null);
    setActive(false);
    setDraft(qtyToInput(priorValue));
    // The input ref is not needed: blurring the active element triggers onBlur,
    // whose cancelRef branch re-sets the draft to the committed value.
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });

  const commit = () => {
    setActive(false);
    if (readOnly) return;
    const parsed = parseBudgetQtyInputResult(draft);
    if (isBudgetQtyParseError(parsed)) {
      setError(parsed.error);
      setNotice(null);
      setDraft(qtyToInput(priorValue));
      return;
    }
    setError(null);
    setNotice(parsed.clampedNegative ? 'Quantity cannot be negative — saved as 0.' : null);
    setDraft(qtyToInput(parsed.qty));
    if (parsed.qty !== priorValue) onCommit(parsed.qty);
  };

  return (
    <div className="min-w-0">
      <input
        type="text"
        role="spinbutton"
        inputMode="decimal"
        autoComplete="off"
        aria-label={ariaLabel}
        aria-valuenow={priorValue}
        aria-valuemin={0}
        aria-invalid={error ? true : undefined}
        aria-readonly={readOnly || undefined}
        aria-describedby={error || notice ? feedbackId : undefined}
        readOnly={readOnly}
        placeholder={placeholder}
        value={active ? draft : qtyToInput(priorValue)}
        className={`${inputCls('md')} w-full min-w-0${readOnly ? ' opacity-60' : ''}`}
        onFocus={e => {
          if (readOnly) return;
          setDraft(qtyToInput(priorValue));
          setActive(true);
          e.currentTarget.select();
        }}
        onChange={e => {
          setDraft(e.target.value);
          setActive(true);
          if (error) setError(null);
          if (notice) setNotice(null);
        }}
        onBlur={() => {
          if (cancelRef.current) {
            cancelRef.current = false;
            setActive(false);
            setDraft(qtyToInput(priorValue));
            return;
          }
          commit();
        }}
        onKeyDown={e => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            cancelRef.current = true;
            setError(null);
            setNotice(null);
            setDraft(qtyToInput(priorValue));
            e.currentTarget.blur();
            return;
          }
          if (e.key === 'Enter' && !isImeConfirm(e)) {
            e.currentTarget.blur();
            return;
          }
          if (readOnly) return;
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const parsed = parseBudgetQtyInputResult(draft);
            const base = parsed.ok ? parsed.qty : priorValue;
            const next = Math.max(0, base + (e.key === 'ArrowUp' ? 1 : -1));
            if (!Number.isFinite(next)) return;
            setError(null);
            setNotice(null);
            setDraft(qtyToInput(next));
            if (next !== priorValue) onCommit(next);
          }
        }}
      />
      {error && (
        <p id={feedbackId} role="alert" className="text-[10px] text-rose-600 mt-1">{error}</p>
      )}
      {notice && !error && (
        <p id={feedbackId} role="status" className="text-[10px] text-amber-700 mt-1">{notice}</p>
      )}
    </div>
  );
}

/** Shared inline error strip for rejected grid money edits (never silent). */
export function BudgetErrorBanner({ message, onDismiss }: {
  message: string | null | undefined;
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div role="alert" className="flex items-start gap-2 border-b border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-700 shrink-0">
      <span className="min-w-0 flex-1">{message}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss error"
          className="shrink-0 rounded px-1 text-rose-500 hover:bg-rose-100 hover:text-rose-700"
        >
          ✕
        </button>
      )}
    </div>
  );
}

export function PercentField({
  value, onCommit, readOnly, ariaLabel,
}: {
  value: number;
  onCommit: (value: number) => void;
  readOnly?: boolean;
  ariaLabel?: string;
}) {
  return (
    <div className="flex items-center gap-1 min-w-0">
      <NumberField
        value={value}
        step={0.5}
        min={0}
        max={100}
        readOnly={readOnly}
        ariaLabel={ariaLabel}
        onCommit={onCommit}
      />
      <span className="text-xs text-[color:var(--ui-text-faint)] shrink-0">%</span>
    </div>
  );
}
