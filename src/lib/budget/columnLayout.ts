import type { GlideColumnSpec } from '@gabriel/ui-kit';

/**
 * Roadmap 407 — ONE column layout + responsive priority model for the Budget
 * and Cost Report sheets. Lower `priority` = more essential (the kit's
 * `GlideColumnSpec.priority` hint); `CORE_PRIORITY_MAX` columns (disclosure,
 * Account/Description, Qty/Unit/Rate, Total; Budget/Actual/EFC/Variance) stay
 * visible at every width. Higher-priority columns are optional and drop off
 * from the least essential end as space tightens — before any text or width
 * below the readable compact minimum.
 *
 * The same definitions feed the 402 View menu column specs (groups, identity,
 * locked, priority, descriptions) and the grids' responsive selector, so the
 * two never drift. `compactWidth` is only a fallback for the core columns when
 * even they do not fit; saved user widths always win and disable compacting.
 */
export interface BudgetColumnLayout {
  key: string;
  label: string;
  /** Designed (preferred) width — grown by fill when the sheet fits. */
  width: number;
  /** Tightest readable width for core columns when space is very tight. */
  compactWidth: number;
  /** 0-1 = core (never hidden by width); 2+ = optional, hidden highest first. */
  priority: number;
  align?: 'left' | 'center' | 'right';
  role?: 'calculated';
  group: string;
  identity?: boolean;
  locked?: boolean;
  description?: string;
  /** Friendly 402 View-menu/Manage Columns label when the visible header is
   *  intentionally blank (e.g. the locked disclosure lane). Falls back to
   *  `label` then `key` in `glideColumnSpecsFromLayout`. */
  managerLabel?: string;
}

/** Columns with priority <= this are core and never hidden by responsive width. */
export const CORE_PRIORITY_MAX = 1;

export const BUDGET_COLUMN_LAYOUT: readonly BudgetColumnLayout[] = [
  {
    key: 'disclosure', label: '', managerLabel: 'Row disclosure', width: 22, compactWidth: 22, priority: 0,
    locked: true, group: 'Sheet', description: 'Expand or collapse a category or account band',
  },
  {
    key: 'item', label: 'Account / Description', width: 274, compactWidth: 180, priority: 0,
    identity: true, group: 'Sheet',
    description: 'Account or line description — click the info lane for row details',
  },
  {
    key: 'qty', label: 'Qty', width: 76, compactWidth: 68, priority: 1, align: 'center', group: 'Rate & quantity',
    description: 'Effective quantity — link or pin opens Schedule, Σ opens Formulas. Editing a linked quantity pins it.',
  },
  {
    key: 'unit', label: 'Unit', width: 68, compactWidth: 52, priority: 1, align: 'center', group: 'Rate & quantity',
    description: 'Unit of measure for the quantity (Day, Week, Hour, Flat, Allow…)',
  },
  {
    key: 'rate', label: 'Rate', width: 88, compactWidth: 74, priority: 1, align: 'right', group: 'Rate & quantity',
    description: 'Rate per unit in the line currency',
  },
  {
    key: 'x', label: 'Mult', width: 62, compactWidth: 62, priority: 3, align: 'center', group: 'Rate & quantity',
    description: 'Multiplier applied to Qty × Rate',
  },
  {
    key: 'cur', label: 'Currency', width: 72, compactWidth: 72, priority: 2, align: 'center', group: 'Rate & quantity',
    description: 'Line currency — Rate and line Total use it; band totals convert to the base currency',
  },
  {
    key: 'fringes', label: 'Fringes', width: 118, compactWidth: 118, priority: 4, group: 'Adjustments',
    description: 'Fringes applied to this line (or the band fringe total)',
  },
  {
    key: 'groups', label: 'Groups', width: 96, compactWidth: 96, priority: 5, group: 'Adjustments',
    description: 'Groups the line belongs to (fringe and report grouping)',
  },
  {
    key: 'total', label: 'Total', width: 102, compactWidth: 88, priority: 0, align: 'right', role: 'calculated', group: 'Totals',
    description: 'Calculated — line total in the line currency; band totals are in the base currency',
  },
];

export const COST_COLUMN_LAYOUT: readonly BudgetColumnLayout[] = [
  {
    key: 'disclosure', label: '', managerLabel: 'Row disclosure', width: 22, compactWidth: 22, priority: 0,
    locked: true, group: 'Sheet', description: 'Expand or collapse a category or account band',
  },
  {
    key: 'item', label: 'Account / Description', width: 300, compactWidth: 200, priority: 0,
    identity: true, group: 'Sheet',
    description: 'Category, account or line — line judgment fields (ETC, Reason) edit in place',
  },
  {
    key: 'budget', label: 'Budget', width: 92, compactWidth: 78, priority: 1, align: 'right', role: 'calculated', group: 'Cost',
    description: 'Approved budget for the row (includes contingency & markups)',
  },
  {
    key: 'actual', label: 'Actual', width: 92, compactWidth: 78, priority: 1, align: 'right', role: 'calculated', group: 'Cost',
    description: 'Spent in the selected period (or up to the as-of date when period is All time)',
  },
  {
    key: 'committed', label: 'Committed', width: 92, compactWidth: 78, priority: 2, align: 'right', role: 'calculated', group: 'Cost',
    description: 'Committed expenses plus open purchase order balances',
  },
  {
    key: 'etc', label: 'ETC', width: 92, compactWidth: 78, priority: 3, align: 'right', group: 'Forecast',
    description: 'ETC — estimate to complete: remaining cost; editable on lines (blank = automatic)',
  },
  {
    key: 'efc', label: 'EFC', width: 92, compactWidth: 78, priority: 1, align: 'right', role: 'calculated', group: 'Forecast',
    description: 'EFC — estimate at completion = Actual (as of) + Committed + ETC',
  },
  {
    key: 'variance', label: 'Variance', width: 124, compactWidth: 110, priority: 1, align: 'right', role: 'calculated', group: 'Forecast',
    description: 'Variance = Budget − EFC; positive = under, negative = over, zero = On budget',
  },
  {
    key: 'percent', label: '% Used', width: 64, compactWidth: 64, priority: 4, align: 'right', role: 'calculated', group: 'Forecast',
    description: '% Used = (Actual as of date + Committed) ÷ Budget',
  },
  {
    key: 'reason', label: 'Reason', width: 180, compactWidth: 180, priority: 5, group: 'Forecast',
    description: 'Why this line has an ETC override instead of the automatic remainder',
  },
];

const sumWidths = (layout: readonly BudgetColumnLayout[]) => layout.reduce((s, c) => s + c.width, 0);

/** Designed width of the whole sheet at default widths (used for rail auto-collapse). */
export const BUDGET_SHEET_WIDTH = sumWidths(BUDGET_COLUMN_LAYOUT);
export const COST_SHEET_WIDTH = sumWidths(COST_COLUMN_LAYOUT);

/** 402 View menu specs — every available field, with group/identity/priority. */
export function glideColumnSpecsFromLayout(layout: readonly BudgetColumnLayout[]): GlideColumnSpec[] {
  return layout.map(column => ({
    key: column.key,
    label: column.managerLabel ?? (column.label || column.key),
    group: column.group,
    identity: column.identity,
    locked: column.locked,
    defaultWidth: column.width,
    priority: column.priority,
    defaultVisible: true,
    description: column.description,
  }));
}

/** Renderer-shaped column definition (structurally compatible with
 *  `InlineGlideColumn`) from the canonical layout. `width` overrides the
 *  designed width after responsive selection; `label` stays the visible header
 *  (blank for the disclosure lane) while 402 specs use `managerLabel`. */
export interface BudgetColumnDef {
  key: string;
  label: string;
  width: number;
  align?: 'left' | 'center' | 'right';
  role?: 'calculated';
  group: string;
  identity?: boolean;
  locked?: boolean;
  description?: string;
}

export function budgetColumnDef(column: BudgetColumnLayout, width = column.width): BudgetColumnDef {
  return {
    key: column.key,
    label: column.label,
    width,
    align: column.align,
    role: column.role,
    group: column.group,
    identity: column.identity,
    locked: column.locked,
    description: column.description,
  };
}

/** ALL canonical columns for whole-table copy (403 `copyAllColumns`): before
 *  responsive hiding, in canonical order, including optional width-hidden
 *  columns. Synthetic lanes (info/actions) are never in a layout, and the
 *  locked `disclosure` lane is filtered by tableCopy's synthetic-key guard. */
export function fullCopyColumnsFromLayout(layout: readonly BudgetColumnLayout[]): BudgetColumnDef[] {
  return layout.map(column => budgetColumnDef(column));
}
