import type { Budget, BudgetLine, Project } from '../../types';
import { activeBudgetVersion, migrateBudget } from './model';
import { computeBudget, flatBudgetLines } from './calc';
import { formatMoney } from './format';
import { MAX_SAFE_MULTIPLIER, isBudgetMultiplierParseError, validateBudgetMultiplierValue } from './budgetNumber';
import type { CostReportModel } from './costReport';

/**
 * Budget CSV/JSON export + JSON import (`docs/BUDGETING-SURFACES.md` §8).
 * CSV is the human/Excel format; JSON is the lossless round-trip (the whole
 * budget, library included). No XLSX dependency in v1.
 */

function csvCell(value: string | number | undefined): string {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const CSV_HEADER = [
  'Category #', 'Category', 'Account #', 'Account', 'Description',
  'Qty', 'Unit', 'Rate', 'X', 'Currency', 'Fringes', 'Total (local)', 'Total (base)', 'Notes',
];

/** The active version as a flat CSV — one row per line; totals in cents. */
export function exportBudgetCsv(project: Project): string {
  const model = computeBudget(project);
  const rows: string[] = [CSV_HEADER.join(',')];
  if (model) {
    for (const line of flatBudgetLines(model)) {
      // Excluded lines contribute €0 to the estimate; keep CSV rows
      // reconcilable with the category/total rows.
      if (!line.included) continue;
      const unit = (model.budget.units || []).find(u => u.id === line.line.unit);
      rows.push([
        line.category.number,
        line.category.name,
        line.account.number,
        line.account.name,
        line.line.description,
        line.qty,
        unit?.name || line.line.unit,
        (line.rateCents / 100).toFixed(2),
        line.multiplier,
        line.currency,
        line.fringes.map(f => f.name).join('; '),
        (line.localTotalCents / 100).toFixed(2),
        (line.totalCents / 100).toFixed(2),
        line.line.notes || '',
      ].map(csvCell).join(','));
    }
    rows.push('');
    rows.push([csvCell('Category'), csvCell('Name'), csvCell('Fringes'), csvCell('Total (base)')].join(','));
    for (const cat of model.categories) {
      rows.push([csvCell(cat.category.number), csvCell(cat.category.name), csvCell(cat.fringeCents / 100), csvCell(cat.totalCents / 100)].join(','));
    }
    // Signed ordinary adjustments (markups, charges, discounts/credits) and
    // the resulting total always appear when they change money, so category
    // rows reconcile with the exported total. Estimated incentive budgets
    // retain the gross / estimated incentives / net block.
    const hasIncentives = model.markups.some(row => row.incentive);
    const ordinaryRows = model.markups.filter(row => !row.incentive && row.cents !== 0);
    if (ordinaryRows.length > 0) {
      rows.push('');
      for (const row of ordinaryRows) {
        rows.push([
          csvCell(row.markup.name),
          csvCell(((row.sign * row.cents) / 100).toFixed(2)),
        ].join(','));
      }
      if (!hasIncentives) {
        rows.push([csvCell('Grand total'), csvCell((model.totals.grandTotalCents / 100).toFixed(2))].join(','));
      }
    }
    if (hasIncentives) {
      if (ordinaryRows.length === 0) rows.push('');
      rows.push([csvCell('Gross after ordinary adjustments'), csvCell((model.totals.grossTotalCents / 100).toFixed(2))].join(','));
      rows.push([csvCell('Estimated incentives'), csvCell((model.totals.estimatedIncentiveCents / 100).toFixed(2))].join(','));
      rows.push([csvCell('Net estimate'), csvCell((model.totals.netTotalCents / 100).toFixed(2))].join(','));
    }
    if (model.totalsIncomplete) {
      const count = Math.max(1, Math.floor(model.formulaErrorCount || 0));
      rows.push('');
      rows.push(csvCell(`Notice: Incomplete totals - ${count} line${count === 1 ? '' : 's'} with formula errors; fix flagged formulas`));
    }
  }
  return rows.join('\n');
}

/** Lossless JSON: the full budget (shared chart/library + every version). */
export function exportBudgetJson(project: Project): string {
  if (!project.budget) return '{}';
  return JSON.stringify({ format: 'lemon-budget', version: 1, budget: project.budget }, null, 2);
}

export type BudgetJsonParseResult =
  | { ok: true; budget: Budget }
  | { ok: false; error: string };

export function isBudgetJsonParseError(
  result: BudgetJsonParseResult,
): result is { ok: false; error: string } {
  return !result.ok;
}

function describeImportedValue(raw: unknown): string {
  if (raw === undefined) return 'missing';
  if (raw === null) return 'null';
  if (typeof raw === 'string') return `"${raw}"`;
  return String(raw);
}

/** Reject imported files whose line multipliers would corrupt totals (roadmap
 *  396): every persisted version (and trash) goes through the same strict
 *  parser as typed input. Returns the first named failure or null when valid. */
function validateImportedBudgetMultipliers(budget: Budget): string | null {
  const versions: { label: string; lines: unknown[] }[] = [];
  for (const version of budget.versions || []) {
    versions.push({
      label: version?.name || 'untitled version',
      lines: Array.isArray(version?.lines) ? version.lines : [],
    });
  }
  for (const item of budget.versionTrash || []) {
    const version = item?.version;
    if (!version) continue;
    versions.push({
      label: `${version.name || 'untitled version'} (trash)`,
      lines: Array.isArray(version.lines) ? version.lines : [],
    });
  }
  for (const { label, lines } of versions) {
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index] as Partial<BudgetLine> | null;
      const lineLabel = line && typeof line === 'object'
        ? (line.description || line.id || `line ${index + 1}`)
        : `line ${index + 1}`;
      const rawMultiplier = line && typeof line === 'object' ? line.multiplier : undefined;
      const result = validateBudgetMultiplierValue(rawMultiplier);
      if (isBudgetMultiplierParseError(result)) {
        return `The budget file has an invalid multiplier ${describeImportedValue(rawMultiplier)} for line "${lineLabel}" in version "${label}": ${result.error}`;
      }
      if (line && typeof line === 'object') line.multiplier = result.multiplier;
      const original = line && typeof line === 'object' ? line.original : undefined;
      if (original && typeof original === 'object' && 'multiplier' in original) {
        const originalResult = validateBudgetMultiplierValue((original as { multiplier?: unknown }).multiplier);
        if (isBudgetMultiplierParseError(originalResult)) {
          return `The budget file has an invalid original multiplier ${describeImportedValue((original as { multiplier?: unknown }).multiplier)} for line "${lineLabel}" in version "${label}": ${originalResult.error}`;
        }
        (original as { multiplier: number }).multiplier = originalResult.multiplier;
      }
      const fxRate = line && typeof line === 'object' ? line.fxRate : undefined;
      if (fxRate !== undefined && (typeof fxRate !== 'number' || !Number.isFinite(fxRate) || fxRate < 0 || fxRate > MAX_SAFE_MULTIPLIER)) {
        return `The budget file has an invalid FX rate ${describeImportedValue(fxRate)} for line "${lineLabel}" in version "${label}": Enter a non-negative FX rate of 1,000,000 or less.`;
      }
    }
  }
  return null;
}

/** Parse the JSON export back to a Budget with a named error on an invalid
 *  shape or unsafe multiplier; the load migration fills missing library arrays. */
export function parseBudgetJsonResult(text: string): BudgetJsonParseResult {
  try {
    const parsed = JSON.parse(text) as { budget?: Budget } | Budget;
    const budget = (parsed as { budget?: Budget }).budget || (parsed as Budget);
    if (!budget || !Array.isArray(budget.versions) || budget.versions.length === 0) {
      return { ok: false, error: 'The file is not a Lemon budget export (JSON).' };
    }
    const multiplierError = validateImportedBudgetMultipliers(budget);
    if (multiplierError) return { ok: false, error: multiplierError };
    const project = { budget } as Project;
    migrateBudget(project);
    if (!project.budget) return { ok: false, error: 'The file is not a Lemon budget export (JSON).' };
    return { ok: true, budget: project.budget };
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
}

/** Backward-compatible wrapper: returns null when the file is invalid (use
 *  `parseBudgetJsonResult` to show the named validation error). */
export function parseBudgetJson(text: string): Budget | null {
  const result = parseBudgetJsonResult(text);
  return result.ok ? result.budget : null;
}

export function downloadFile(text: string, filename: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Filename-safe base from the project title. */
export function budgetFilename(project: Project, ext: string): string {
  const base = (project.title || 'Budget').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
  const version = activeBudgetVersion(project.budget);
  return `${base}-${version?.name || 'budget'}.${ext}`;
}

/** Display helper for the export menu labels. */
export function budgetLineLabel(line: BudgetLine): string {
  return line.description || 'New Line';
}

// ---- cost report CSV (roadmap 334 phase 2) ----------------------------------

const COST_CSV_HEADER = [
  'Row', 'Category', 'Account', 'Description', 'Budget', 'Actual', 'Actual (as of)',
  'Committed', 'ETC', 'EFC', 'Variance', '% Used', 'Reason',
];

const centsText = (cents: number) => (cents / 100).toFixed(2);

/** Flat cost report CSV — one row per category/account/line/Unallocated, then
 *  the grand totals. Money in display units (cents/100) for Excel. A trailing
 *  `# Scope: …` metadata line records the as-of date and applied period so a
 *  downloaded period-scoped file is self-describing (kept after the data rows
 *  so header/first-row consumers are unaffected). */
export function exportCostReportCsv(model: CostReportModel, periodText?: string): string {
  const rows: string[] = [COST_CSV_HEADER.join(',')];
  const line = (kind: string, category: string, account: string, description: string, row: {
    budgetCents: number; actualCents: number; actualAsOfCents: number;
    committedCents: number; etcCents: number; efcCents: number;
    varianceCents: number; percentUsed: number; etcReason?: string;
  }) => rows.push([
    kind, category, account, description,
    centsText(row.budgetCents), centsText(row.actualCents), centsText(row.actualAsOfCents),
    centsText(row.committedCents), centsText(row.etcCents), centsText(row.efcCents),
    centsText(row.varianceCents), row.percentUsed.toFixed(1), row.etcReason || '',
  ].map(csvCell).join(','));

  for (const cat of model.categories) {
    line('Category', `${cat.number} ${cat.name}`.trim(), '', cat.name, cat.row);
    for (const account of cat.accounts) {
      const accountLabel = `${account.number} ${account.name}`.trim();
      line('Account', `${cat.number} ${cat.name}`.trim(), accountLabel, account.name, account.row);
      for (const row of account.lines) line('Line', `${cat.number} ${cat.name}`.trim(), accountLabel, row.name, row);
      if (account.unallocated) line('Unallocated', `${cat.number} ${cat.name}`.trim(), accountLabel, 'Unallocated', account.unallocated);
    }
  }
  if (model.unallocated) line('Unallocated', '', '', 'Unallocated (project)', model.unallocated);
  line('Total', '', '', 'Grand total', {
    budgetCents: model.totals.budgetCents,
    actualCents: model.totals.actualCents,
    actualAsOfCents: model.totals.actualAsOfCents,
    committedCents: model.totals.committedCents,
    etcCents: model.totals.etcCents,
    efcCents: model.totals.efcCents,
    varianceCents: model.totals.varianceCents,
    percentUsed: model.totals.percentUsed,
  });
  const periodScope = model.periodApplied
    ? `${periodText || 'Selected period'}${model.from || model.to ? ` (${model.from || '…'} → ${model.to || '…'})` : ''}`
    : (periodText || 'All time');
  rows.push(csvCell('# Spend basis: Gross budget (actuals compare with gross; estimated incentives are excluded from Budget/EFC/variance)'));
  if (model.totals.estimatedIncentiveCents !== 0) {
    rows.push(csvCell(`# Estimated incentives (below gross): ${centsText(model.totals.estimatedIncentiveCents)}`));
  }
  // Keep the scope row last for existing consumers/tests.
  rows.push(csvCell(`# Scope: As of ${model.asOf} · Period: ${periodScope} · EFC/variance/% used stay as of ${model.asOf}`));
  return rows.join('\n');
}

/** Filename-safe base for the cost report export. The date stamp is the
 *  report's SELECTED as-of date (not the download date) when supplied; falls
 *  back to today only for callers without a report scope. */
export function costReportFilename(project: Project, ext = 'csv', asOf?: string): string {
  const base = (project.title || 'Cost-Report').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-');
  const stamp = asOf && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? asOf : modelDateStamp();
  return `${base}-cost-report-as-of-${stamp}.${ext}`;
}

function modelDateStamp(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatLineMoney(cents: number, model: NonNullable<ReturnType<typeof computeBudget>>): string {
  return formatMoney(cents, model.settings);
}
