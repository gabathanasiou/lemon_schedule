import type { BudgetLine } from '../../types';
import type { BudgetQtyMode, BudgetQtyState } from './lineQty';

/**
 * Pure read-model helpers for the budget line dialog tabs (roadmap 408).
 * Errors and active overrides must stay visible while another tab is active,
 * so the tab badges and the persistent summary chips are derived here from the
 * canonical line + computed errors — never from field-local UI state.
 */

export type LineDialogTab = 'general' | 'schedule' | 'adjustments' | 'formulas';

export type LineBadgeTone = 'error' | 'warn' | 'info';

export interface LineTabBadge {
  tone: LineBadgeTone;
  /** Visible label when no count is shown; the description noun when `count` is. */
  label: string;
  /** Rendered as the visible number; `label` then carries the accessible noun. */
  count?: number;
}

export interface LineSummaryChip {
  id: 'qty' | 'formulas' | 'rate-override' | 'cap' | 'fx' | 'adjustments';
  tone: LineBadgeTone;
  label: string;
}

export type LineFieldKey = 'qty' | 'rate' | 'multiplier';

/** A field-local validation rejection (e.g. malformed X input that kept the
 *  prior value). Held by the modal so it survives tab switches and remounts. */
export interface LineFieldError {
  field: LineFieldKey;
  message: string;
}

export interface LineDialogBadgeInput {
  line: BudgetLine;
  /** Canonical `computed.errors` from `computeBudget`. */
  errors: string[];
  qtyState: BudgetQtyState | null;
  selectedFringeCount?: number;
  selectedGroupCount?: number;
  /** Transient field validation errors (rejected input, prior value kept). */
  fieldErrors?: LineFieldError[];
}

const LINE_FIELD_LABELS: Record<LineFieldKey, string> = {
  qty: 'Qty',
  rate: 'Rate',
  multiplier: 'Multiplier',
};

/** Human message for a rejected field input, suitable for the persistent
 *  line context header (visible on every tab). */
export function formatLineFieldError(error: LineFieldError): string {
  const message = error.message.trim().endsWith('.') ? error.message.trim() : `${error.message.trim()}.`;
  return `${LINE_FIELD_LABELS[error.field]}: ${message} The previous value was kept.`;
}

/** Every error the line dialog must surface: computed errors plus field-level
 *  validation rejections. */
export function deriveLineDialogErrors(input: Pick<LineDialogBadgeInput, 'errors' | 'fieldErrors'>): string[] {
  return [
    ...input.errors,
    ...(input.fieldErrors || []).map(formatLineFieldError),
  ];
}

export const LINE_DIALOG_TAB_ORDER: readonly LineDialogTab[] = [
  'general',
  'schedule',
  'adjustments',
  'formulas',
];

export type ActiveFormulaField = 'Qty' | 'Rate' | 'X';

/** Which formula overrides are stored on the line (active or errored). */
export function activeFormulaFields(line: BudgetLine): ActiveFormulaField[] {
  const fields: ActiveFormulaField[] = [];
  if (line.qtyFormula) fields.push('Qty');
  if (line.rateFormula) fields.push('Rate');
  if (line.multiplierFormula) fields.push('X');
  return fields;
}

/** Route one `computed.errors` message to the tab that owns its fix. */
export function classifyLineErrorTab(message: string): LineDialogTab {
  if (/^(Qty|Rate|X)\s/.test(message)) return 'formulas';
  if (/^Missing FX rate\b/i.test(message)) return 'general';
  if (/^Linked\b/.test(message) || /^Crew role .* no longer exists$/i.test(message)) return 'schedule';
  return 'general';
}

export function lineQtyModeLabel(mode: BudgetQtyMode): string {
  switch (mode) {
    case 'formula': return 'Formula';
    case 'linked': return 'Linked';
    case 'pinned': return 'Pinned';
    default: return 'Manual';
  }
}

function adjustmentCount(input: LineDialogBadgeInput): number {
  const fringes = input.selectedFringeCount ?? input.line.fringes?.length ?? 0;
  const groups = input.selectedGroupCount ?? input.line.groups?.length ?? 0;
  return fringes + groups;
}

function qtyModeOf(input: LineDialogBadgeInput): BudgetQtyMode {
  if (input.qtyState) return input.qtyState.mode;
  if (input.line.qtyFormula) return 'formula';
  if (!input.line.source) return 'manual';
  return input.line.qtyOverride != null ? 'pinned' : 'linked';
}

/** Tab badges: error counts per owning tab plus active-override markers. */
export function deriveLineDialogBadges(input: LineDialogBadgeInput): Record<LineDialogTab, LineTabBadge[]> {
  const badges: Record<LineDialogTab, LineTabBadge[]> = {
    general: [],
    schedule: [],
    adjustments: [],
    formulas: [],
  };
  const errorCounts: Record<LineDialogTab, number> = {
    general: 0,
    schedule: 0,
    adjustments: 0,
    formulas: 0,
  };
  for (const message of input.errors) {
    errorCounts[classifyLineErrorTab(message)] += 1;
  }
  // Field-local rejections (invalid Rate/X input) live on the General tab.
  errorCounts.general += input.fieldErrors?.length ?? 0;
  for (const tab of LINE_DIALOG_TAB_ORDER) {
    const count = errorCounts[tab];
    if (count > 0) {
      badges[tab].push({
        tone: 'error',
        count,
        label: count === 1 ? 'error' : 'errors',
      });
    }
  }

  if (input.line.rateOverride != null && !input.line.rateFormula) {
    badges.general.push({ tone: 'info', label: 'Rate override' });
  }

  const mode = qtyModeOf(input);
  if (mode === 'pinned') {
    badges.schedule.push({ tone: 'info', label: 'Pinned' });
  } else if (mode === 'linked') {
    badges.schedule.push({ tone: 'info', label: 'Linked' });
  } else if (mode === 'formula' && input.line.source) {
    badges.schedule.push({ tone: 'warn', label: 'Formula wins' });
  }

  const adjustments = adjustmentCount(input);
  if (adjustments > 0) {
    badges.adjustments.push({
      tone: 'info',
      count: adjustments,
      label: adjustments === 1 ? 'adjustment active' : 'adjustments active',
    });
  }

  const formulas = activeFormulaFields(input.line);
  if (errorCounts.formulas === 0 && formulas.length > 0) {
    badges.formulas.push({
      tone: 'info',
      count: formulas.length,
      label: formulas.length === 1 ? 'active formula' : 'active formulas',
    });
  }
  return badges;
}

/** Persistent context-header chips: effective Qty mode + active overrides. */
export function deriveLineSummaryChips(input: LineDialogBadgeInput): LineSummaryChip[] {
  const chips: LineSummaryChip[] = [];
  const mode = qtyModeOf(input);
  const qty = input.qtyState?.qty ?? input.line.qty;
  chips.push({
    id: 'qty',
    tone: mode === 'formula' ? 'warn' : 'info',
    label: `Qty ${qty} · ${lineQtyModeLabel(mode)}`,
  });

  const formulas = activeFormulaFields(input.line);
  if (formulas.length > 0) {
    chips.push({
      id: 'formulas',
      tone: 'warn',
      label: `Formula: ${formulas.join(' + ')}`,
    });
  }

  if (input.line.rateOverride != null && !input.line.rateFormula) {
    chips.push({ id: 'rate-override', tone: 'info', label: 'Rate override' });
  }

  if (input.line.capCents != null) {
    chips.push({ id: 'cap', tone: 'info', label: 'Cap active' });
  }
  if (input.line.fxRate != null && input.line.fxRate > 0) {
    chips.push({ id: 'fx', tone: 'info', label: 'FX override' });
  }

  const adjustments = adjustmentCount(input);
  if (adjustments > 0) {
    chips.push({ id: 'adjustments', tone: 'info', label: `Adjustments: ${adjustments}` });
  }
  return chips;
}
