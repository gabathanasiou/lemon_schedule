import React from 'react';
import { Globe2, Trash2 } from 'lucide-react';
import type { BudgetGlobal, BudgetUnit } from '../../types';
import type { BudgetGlobalUsageSummary } from '../../lib/budget/libraryReferences';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Button from '../Button';
import { BudgetInput } from './fields';
import { FormulaField } from './FormulaField';
import { buildFormulaBook, systemGlobalInfo } from '../../lib/budget/formulaBook';
import { evaluateGlobals, formulaErrorMessage } from '../../lib/budget/formula';
import {
  commitBudgetGlobalEdits, globalSymbolValidationError, isLibraryCommitError, isSystemBudgetGlobal,
} from '../../lib/budget/libraryInputs';
import { useBudgetFeedback } from './BudgetFeedback';
import {
  GLOBAL_VALUE_PLACEHOLDER, describeGlobalUsage, globalDisplayValue, previewGlobalFormulaDraft,
} from './BudgetLibrarySections';

/** One field commit from the global editor. `symbol` renames are routed to
 *  the safe cascade callback; `formula` is used when a deliberate clear of an
 *  existing expression restores the backing number. */
export type BudgetGlobalEdit = {
  colKey: 'symbol' | 'description' | 'value' | 'formula';
  value: string;
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex items-center gap-2">
      <span className="w-24 shrink-0 text-xs text-[color:var(--ui-text-muted)]">{label}</span>
      <div className="flex-1 min-w-0">{children}</div>
    </label>
  );
}

/**
 * Standalone globals detail editor (roadmap 346; the Library globals table is
 * inline-only and does not require this modal). One Value field accepts a
 * plain number or `=formula`; hosts can pass `onCommitEdit` for the safe
 * validated/rename-cascade commit, otherwise edits validate locally through the
 * shared registry/commit helpers. System/Schedule values stay read-only.
 */
export function BudgetGlobalModal({
  open, global, globals, systemValues, values, errors, systemMissingDates, usage, units,
  readOnly, onClose, onUpdate, onCommitEdit, onDelete,
}: {
  open: boolean;
  global?: BudgetGlobal;
  globals: BudgetGlobal[];
  /** Measured schedule values only (missing-date keys absent). */
  systemValues: Record<string, number>;
  /** Evaluated combined values (`model.globals`); fallback evaluates `globals`. */
  values?: Record<string, number>;
  /** Evaluated error codes (`model.globalErrors`). */
  errors?: Record<string, string>;
  systemMissingDates?: Record<string, boolean>;
  usage?: BudgetGlobalUsageSummary | null;
  /** Budget units for HOURS()/CONVERT() formulas. */
  units?: readonly BudgetUnit[];
  readOnly: boolean;
  onClose: () => void;
  /** Validated host commit (BudgetLibraryView). Returns a rejection message or null. */
  onCommitEdit?: (globalId: string, edit: BudgetGlobalEdit) => string | null;
  /** Fallback for isolated hosts (Modals Studio): validates locally, then updates. */
  onUpdate?: (updates: Partial<BudgetGlobal>) => void;
  /** Optional destructive action; inspector detail opens read-only usage and
   *  directs deletion to Library (omit to hide the Delete button). */
  onDelete?: () => void;
}) {
  const { show: showFeedback, clear: clearFeedback, region: feedbackRegion } = useBudgetFeedback();
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const feedbackAnchor = React.useMemo(() => ({
    resolve: () => {
      const rect = bodyRef.current?.getBoundingClientRect();
      return rect ? { left: rect.left + 8, top: rect.top + 8, width: Math.max(0, rect.width - 16), height: 0 } : null;
    },
  }), []);
  const evaluated = React.useMemo(() => {
    if (values || errors) return { values: values ?? {}, errors: errors ?? {}, messages: {} as Record<string, string> };
    return evaluateGlobals(globals, systemValues, units);
  }, [values, errors, globals, systemValues, units]);
  const isSystem = !!global && isSystemBudgetGlobal(global);
  const formulaEntries = React.useMemo(() => {
    if (!global) return [];
    return buildFormulaBook({
      system: systemValues,
      globals,
      values: evaluated.values,
      errors: evaluated.errors,
      excludeSymbol: isSystem ? undefined : global.symbol,
      systemMissingDates,
      units,
    });
  }, [global, globals, systemValues, evaluated.values, evaluated.errors, systemMissingDates, isSystem, units]);

  if (!global) return null;
  const display = globalDisplayValue(global, evaluated.values, evaluated.errors, systemMissingDates);
  const formula = String(global.formula ?? '').trim();
  const valueInput = isSystem
    ? display.text
    : formula
      ? `=${formula}`
      : String(global.value ?? 0);
  const preview = isSystem
    ? undefined
    : (draft: string) => previewGlobalFormulaDraft(draft, {
      global,
      globals,
      systemValues,
      systemMissingDates,
      units,
    });

  /** Isolated-host fallback: description/value/formula go through the shared
   *  validator; symbol renames validate against the same symbol registry. */
  const fallbackCommit = (edit: BudgetGlobalEdit): string | null => {
    if (edit.colKey === 'symbol') {
      const next = edit.value.trim().toUpperCase();
      const reason = globalSymbolValidationError(next);
      if (reason) return `Symbol “${edit.value}” rejected: ${reason}`;
      if (globals.some(g => g.id !== global.id && g.symbol.trim().toUpperCase() === next)) {
        return `Symbol “${next}” is already used by another global.`;
      }
      if ((units || []).some(unit => unit.name.trim().toUpperCase() === next)) {
        return `A unit already uses “${edit.value}”. Choose another name so formulas stay unambiguous.`;
      }
      if (next !== global.symbol) onUpdate?.({ symbol: next });
      return null;
    }
    const index = globals.findIndex(g => g.id === global.id);
    if (index < 0) return 'Global not found.';
    const result = commitBudgetGlobalEdits(globals, [{ row: index, colKey: edit.colKey, value: edit.value }], { units });
    if (isLibraryCommitError(result)) return result.error;
    const next = result.value[index];
    if (!next) return null;
    const updates: Partial<BudgetGlobal> = {};
    let changed = false;
    for (const key of ['description', 'value', 'formula'] as const) {
      if (next[key] !== global[key]) {
        (updates as Record<string, unknown>)[key] = next[key];
        changed = true;
      }
    }
    if (changed) onUpdate?.(updates);
    return null;
  };

  const commitEdit = (colKey: BudgetGlobalEdit['colKey'], raw: string): void => {
    if (readOnly || isSystem) return;
    let edit: BudgetGlobalEdit = { colKey, value: raw };
    if (colKey === 'value') {
      const trimmed = raw.trim();
      // Clearing an existing expression restores the backing number (it does
      // not zero the value); a plain blank value still means 0 elsewhere.
      if (!trimmed && formula) edit = { colKey: 'formula', value: '' };
    }
    const error = onCommitEdit ? onCommitEdit(global.id, edit) : fallbackCommit(edit);
    if (error) showFeedback(error, { anchor: feedbackAnchor });
    else clearFeedback();
  };

  const systemInfo = isSystem ? systemGlobalInfo(global.symbol.trim().toUpperCase()) : null;
  const usageText = isSystem ? null : describeGlobalUsage(usage);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Global — ${global.symbol}`}
      icon={<Globe2 className="w-3.5 h-3.5" />}
      width="max-w-md"
      footer={
        <ModalFooter>
          {!isSystem && onDelete && (
            <Button variant="subtle" className="text-red-600 mr-auto" onClick={onDelete} disabled={readOnly}>
              <Trash2 className="w-3.5 h-3.5" /> Delete
            </Button>
          )}
          <ModalFooterButton onClick={onClose}>Done</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div ref={bodyRef} className="px-5 py-4 space-y-3" data-budget-global-editor>
        {feedbackRegion}
        <div key={global.id} className="space-y-3">
          <Field label="Symbol">
            <BudgetInput
              value={global.symbol}
              onCommit={v => commitEdit('symbol', v)}
              readOnly={readOnly || isSystem}
              placeholder="MY_RATE"
            />
          </Field>
          <Field label="Description">
            <BudgetInput
              value={global.description || ''}
              onCommit={v => commitEdit('description', v)}
              readOnly={readOnly || isSystem}
            />
          </Field>
          <Field label="Value">
            <div className="space-y-1">
              <FormulaField
                value={valueInput}
                onCommit={v => commitEdit('value', v)}
                entries={formulaEntries}
                readOnly={readOnly || isSystem}
                ariaLabel={`Value for ${global.symbol}`}
                placeholder={GLOBAL_VALUE_PLACEHOLDER}
                preserveEntryPrefix
                units={units}
                preview={preview}
              />
              {display.error ? (
                <p
                  className="text-[10px] leading-snug text-[color:var(--ui-danger-text)]"
                  data-global-evaluated
                  data-global-error={display.error}
                >
                  Error {display.error} — {formulaErrorMessage(display.error)}
                </p>
              ) : display.missingDates ? (
                <p className="text-[10px] leading-snug text-[color:var(--ui-warning-text)]" data-global-evaluated data-global-missing>
                  Dates not set — set calendar dates to measure this value.
                </p>
              ) : (
                <p className="text-[10px] leading-snug text-[color:var(--ui-text-muted)]" data-global-evaluated>
                  {isSystem
                    ? `Calculated value: ${display.text} · read-only, live from the schedule and calendar.`
                    : `Evaluated value: ${display.text}`}
                </p>
              )}
            </div>
          </Field>
          {isSystem ? (
            <p className="text-[10px] leading-snug text-[color:var(--ui-text-faint)]">
              {systemInfo?.detail} Schedule values are read-only and cannot be edited.
            </p>
          ) : (
            <p className="text-[10px] leading-snug text-[color:var(--ui-text-faint)]">
              Enter a number or =formula; a plain number replaces and clears any formula. Project globals are shared by every budget version.
            </p>
          )}
          {!isSystem && usage && (
            <p className="text-[10px] leading-snug text-[color:var(--ui-text-faint)]" data-global-usage>
              {usageText ?? 'Not used by any budget formula yet.'}
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
