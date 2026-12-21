/** Budget dependency/formula/staleness explanations for Violet (RM-501).
 * Pure read models over computeBudget / schedule diff / price review. */
import type { BudgetVersion, Project } from '../../types';
import { computeBudget, flatBudgetLines, excludedDependencyLineNames, type BudgetModel, type ComputedBudgetLine } from '../budget/calc';
import { computeScheduleBudgetDiff } from '../budget/diff';
import { formulaLineRefDetails } from '../budget/formula';
import { activeBudgetVersion } from '../budget/model';
import { computeBudgetReviewStatus } from '../budget/priceReview';
import { formatMoneyExact } from './calculate';
import { resolveBudgetLine } from './budgetQuery';

export interface FormulaRefView {
  lineId: string;
  label: string;
  property: string;
  missing: boolean;
}

export interface LineFormulaView {
  property: 'Qty' | 'Rate' | 'Mult';
  expr: string;
  refs: FormulaRefView[];
}

export interface DependentLineView {
  lineId: string;
  label: string;
  property: string;
  expr: string;
}

export interface LineDependencyView {
  ok: true;
  lineId: string;
  label: string;
  accountName?: string;
  categoryName?: string;
  versionName: string;
  formulas: LineFormulaView[];
  refs: FormulaRefView[];
  dependents: DependentLineView[];
  errors: string[];
  excludedDependencies: string[];
  computed: {
    qty: number;
    rateCents: number;
    multiplier: number;
    totalCents: number;
    currency: string;
    currencySymbol: string;
    included: boolean;
    linked: boolean;
    pinned: boolean;
    scheduleQty?: number;
    drift: boolean;
  };
  scheduleState?: { state: string; message?: string; currentQty: number; scheduleQty: number };
}

export function resolveBudgetVersion(project: Project, raw: string): { ok: true; version: BudgetVersion } | { ok: false; message: string; details?: string[] } {
  if (!project.budget) return { ok: false, message: 'This project has no budget yet.' };
  const versions = project.budget.versions || [];
  const text = String(raw || '').trim().replace(/^["“]|["”]$/g, '').toLowerCase();
  if (!text) return { ok: false, message: 'Name a budget version.' };
  const exact = versions.filter(version => version.name.toLowerCase() === text || version.id.toLowerCase() === text);
  const pool = exact.length ? exact : versions.filter(version => version.name.toLowerCase().includes(text));
  if (pool.length === 1) return { ok: true, version: pool[0] };
  const details = [`Available: ${versions.map(version => version.name).join('; ') || 'none'}`];
  if (pool.length > 1) return { ok: false, message: `More than one budget version matches “${raw.trim()}”.`, details };
  return { ok: false, message: `No budget version matches “${raw.trim()}”.`, details };
}

function lineLabel(model: BudgetModel, lineId: string): string {
  const found = model.version.lines.find(line => line.id === lineId)
    || flatBudgetLines(model).map(computed => computed.line).find(line => line.id === lineId);
  return found?.description?.trim() || lineId;
}

function formulaViews(model: BudgetModel, line: ComputedBudgetLine['line']): LineFormulaView[] {
  const entries: LineFormulaView[] = [];
  const add = (property: LineFormulaView['property'], expr: string | undefined) => {
    if (!expr) return;
    const refs = formulaLineRefDetails(expr).map(ref => {
      const known = model.version.lines.some(item => item.id === ref.lineId);
      return {
        lineId: ref.lineId,
        label: lineLabel(model, ref.lineId),
        property: ref.property || ref.rawProperty,
        missing: !known,
      };
    });
    entries.push({ property, expr, refs });
  };
  add('Qty', line.qtyFormula);
  add('Rate', line.rateFormula);
  add('Mult', line.multiplierFormula);
  return entries;
}

export function explainLineDependencies(project: Project, query: string): LineDependencyView | { ok: false; message: string; details?: string[] } {
  const lookup = resolveBudgetLine(project, query);
  if ('message' in lookup) return lookup;
  const model = computeBudget(project);
  if (!model) return { ok: false, message: 'This project has no budget version to read.' };
  const { line, account, category, label } = lookup.resolved;
  const computed = flatBudgetLines(model).find(item => item.line.id === line.id);
  if (!computed) return { ok: false, message: `“${label}” is not computed in the active budget version.` };
  const formulas = formulaViews(model, line);
  const refs = formulas.flatMap(formula => formula.refs);
  const dependents: DependentLineView[] = [];
  for (const candidate of flatBudgetLines(model)) {
    for (const formula of formulaViews(model, candidate.line)) {
      const hits = formula.refs.filter(ref => ref.lineId === line.id);
      for (const hit of hits) {
        dependents.push({
          lineId: candidate.line.id,
          label: candidate.line.description?.trim() || 'Untitled line',
          property: `${formula.property}.${hit.property}`,
          expr: formula.expr,
        });
      }
    }
  }
  const diff = computeScheduleBudgetDiff(project, model.version.id, { model });
  const diffRow = diff?.rows.find(row => row.lineId === line.id && row.state !== 'keep');
  return {
    ok: true,
    lineId: line.id,
    label,
    ...(account?.name ? { accountName: account.name } : {}),
    ...(category?.name ? { categoryName: category.name } : {}),
    versionName: model.version.name,
    formulas,
    refs,
    dependents,
    errors: [...computed.errors],
    excludedDependencies: excludedDependencyLineNames(model, computed),
    computed: {
      qty: computed.qty,
      rateCents: computed.rateCents,
      multiplier: computed.multiplier,
      totalCents: computed.totalCents,
      currency: computed.currency,
      currencySymbol: computed.currencySymbol,
      included: computed.included,
      linked: computed.linked,
      pinned: computed.pinned,
      ...(computed.scheduleQty != null ? { scheduleQty: computed.scheduleQty } : {}),
      drift: computed.scheduleQty != null && computed.qty !== computed.scheduleQty,
    },
    ...(diffRow ? {
      scheduleState: {
        state: diffRow.state,
        ...(diffRow.message ? { message: diffRow.message } : {}),
        currentQty: diffRow.currentQty,
        scheduleQty: diffRow.scheduleQty,
      },
    } : {}),
  };
}

export interface FormulaIssueRow {
  id: string;
  kind: 'Line error' | 'Global error' | 'Excluded dependency' | 'Missing price';
  label: string;
  detail: string;
}

export interface BudgetIssueReport {
  ok: true;
  versionName: string;
  totalsIncomplete: boolean;
  formulaErrorCount: number;
  rows: FormulaIssueRow[];
  notes: string[];
  settings: BudgetModel['settings'];
}

export function budgetFormulaIssues(project: Project, scope?: string): BudgetIssueReport | { ok: false; message: string } {
  if (!project.budget) return { ok: false, message: 'This project has no budget yet.' };
  const model = computeBudget(project);
  if (!model) return { ok: false, message: 'This project has no budget version to read.' };
  const rows: FormulaIssueRow[] = [];
  for (const [key, message] of Object.entries(model.globalErrors || {})) {
    rows.push({ id: `global:${key}`, kind: 'Global error', label: key, detail: message });
  }
  for (const error of model.errors || []) {
    const line = error.lineId ? model.version.lines.find(item => item.id === error.lineId) : undefined;
    rows.push({
      id: `error:${error.lineId || error.accountId || error.categoryId || rows.length}:${error.message}`,
      kind: 'Line error',
      label: line?.description?.trim() || error.lineId || error.accountId || error.categoryId || 'Budget',
      detail: error.message,
    });
  }
  for (const computed of flatBudgetLines(model)) {
    for (const message of computed.errors || []) {
      const id = `line:${computed.line.id}:${message}`;
      if (rows.some(row => row.id === id)) continue;
      rows.push({
        id,
        kind: 'Line error',
        label: computed.line.description?.trim() || 'Untitled line',
        detail: message,
      });
    }
    for (const excludedName of excludedDependencyLineNames(model, computed)) {
      rows.push({
        id: `excluded:${computed.line.id}:${excludedName}`,
        kind: 'Excluded dependency',
        label: computed.line.description?.trim() || 'Untitled line',
        detail: `Reads effective values from excluded line “${excludedName}”.`,
      });
    }
  }
  const review = computeBudgetReviewStatus(project, model.version.id, { model });
  for (const price of review?.reviews || []) {
    if (price.kind !== 'invalid') continue;
    rows.push({
      id: `price:${price.lineId}`,
      kind: 'Missing price',
      label: price.description || 'Untitled line',
      detail: price.message || 'The price cannot be relied on (formula error or missing FX rate).',
    });
  }
  const notes: string[] = [];
  if (model.totalsIncomplete) notes.push(`Totals are incomplete: ${model.formulaErrorCount} line${model.formulaErrorCount === 1 ? '' : 's'} carry formula errors.`);
  if (model.excludedReferenceDependencies?.length) notes.push(`${model.excludedReferenceDependencies.length} included formula${model.excludedReferenceDependencies.length === 1 ? '' : 's'} read excluded lines.`);
  if (review?.pricing.reviewCount) notes.push(review.pricing.label);
  const scoped = scope === 'globals' || /global/i.test(String(scope || ''))
    ? rows.filter(row => row.kind === 'Global error')
    : scope === 'lines' || /line/i.test(String(scope || ''))
      ? rows.filter(row => row.kind !== 'Global error')
      : rows;
  return {
    ok: true,
    versionName: model.version.name,
    totalsIncomplete: model.totalsIncomplete,
    formulaErrorCount: model.formulaErrorCount,
    rows: scoped,
    notes,
    settings: model.settings,
  };
}

export interface StaleQuantityRow {
  id: string;
  lineId?: string;
  label: string;
  state: string;
  kind: 'Existing' | 'Potential';
  currentQty: number;
  scheduleQty: number;
  deltaLabel: string;
  message?: string;
}

export function staleQuantityReport(project: Project): { ok: true; versionName: string; rows: StaleQuantityRow[]; existingCount: number; potentialCount: number; pricingLabel: string; note: string } | { ok: false; message: string } {
  if (!project.budget) return { ok: false, message: 'This project has no budget yet.' };
  const version = activeBudgetVersion(project.budget);
  if (!version) return { ok: false, message: 'This project has no budget version to read.' };
  const model = computeBudget(project, { versionId: version.id });
  if (!model) return { ok: false, message: 'This project has no budget version to read.' };
  const diff = computeScheduleBudgetDiff(project, version.id, { model });
  if (!diff) return { ok: false, message: 'The budget version could not be compared with the schedule.' };
  const rows = diff.rows
    .filter(row => row.state !== 'keep')
    .map(row => {
      const delta = row.scheduleQty - row.currentQty;
      return {
        id: row.id,
        ...(row.lineId ? { lineId: row.lineId } : {}),
        label: row.label || 'Untitled line',
        state: row.state,
        kind: row.id.startsWith('add:') || !row.lineId ? 'Potential' as const : 'Existing' as const,
        currentQty: row.currentQty,
        scheduleQty: row.scheduleQty,
        deltaLabel: delta === 0 ? 'No change' : `${delta > 0 ? '+' : ''}${delta}`,
        ...(row.message ? { message: row.message } : {}),
      };
    });
  const existingCount = rows.filter(row => row.kind === 'Existing').length;
  const potentialCount = rows.filter(row => row.kind === 'Potential').length;
  const review = computeBudgetReviewStatus(project, version.id, { model, diff });
  return {
    ok: true,
    versionName: version.name,
    rows,
    existingCount,
    potentialCount,
    pricingLabel: review?.pricing.label || '',
    note: review?.schedule.upToDate
      ? 'Budget quantities match the active schedule.'
      : `${review?.schedule.staleLinkCount || existingCount} linked line${(review?.schedule.staleLinkCount || existingCount) === 1 ? '' : 's'} need review against the active schedule.`,
  };
}

export interface BudgetVersionCompareRow {
  lineId: string;
  label: string;
  state: 'changed' | 'only-a' | 'only-b';
  aCents: number | null;
  bCents: number | null;
  deltaCents: number | null;
  aDisplay: string;
  bDisplay: string;
  deltaDisplay: string;
}

export interface BudgetVersionComparison {
  a: { id: string; name: string; netCents: number; grossCents: number; currency: string; currencySymbol: string; lineCount: number; incomplete: boolean };
  b: BudgetVersionComparison['a'];
  sameCurrency: boolean;
  rows: BudgetVersionCompareRow[];
  unchanged: number;
  note: string;
}

export function compareBudgetVersions(project: Project, rawA: string, rawB: string): BudgetVersionComparison | { ok: false; message: string; details?: string[] } {
  const a = resolveBudgetVersion(project, rawA);
  if ('message' in a) return a;
  const b = resolveBudgetVersion(project, rawB);
  if ('message' in b) return b;
  if (a.version.id === b.version.id) return { ok: false, message: 'Choose two different budget versions to compare.' };
  const modelA = computeBudget(project, { versionId: a.version.id });
  const modelB = computeBudget(project, { versionId: b.version.id });
  if (!modelA || !modelB) return { ok: false, message: 'Could not compute one of those budget versions.' };
  const linesA = new Map(flatBudgetLines(modelA).map(line => [line.line.id, line]));
  const linesB = new Map(flatBudgetLines(modelB).map(line => [line.line.id, line]));
  const ids = new Set([...linesA.keys(), ...linesB.keys()]);
  const fmt = (cents: number, model: BudgetModel) => formatMoneyExact(cents, model.settings);
  const sameCurrency = modelA.settings.currency === modelB.settings.currency;
  const rows: BudgetVersionCompareRow[] = [];
  let unchanged = 0;
  for (const id of ids) {
    const left = linesA.get(id);
    const right = linesB.get(id);
    const label = (left || right)!.line.description?.trim() || 'Untitled line';
    if (left && right && sameCurrency && left.baseCents === right.baseCents) {
      unchanged += 1;
      continue;
    }
    if (left && right) {
      const delta = sameCurrency ? right.baseCents - left.baseCents : null;
      rows.push({
        lineId: id, label, state: 'changed',
        aCents: left.baseCents, bCents: right.baseCents, deltaCents: delta,
        aDisplay: fmt(left.baseCents, modelA), bDisplay: fmt(right.baseCents, modelB),
        deltaDisplay: delta == null ? '—' : `${delta > 0 ? '+' : ''}${fmt(delta, modelB)}`,
      });
    } else if (left) {
      rows.push({
        lineId: id, label, state: 'only-a',
        aCents: left.baseCents, bCents: null, deltaCents: null,
        aDisplay: fmt(left.baseCents, modelA), bDisplay: '—', deltaDisplay: '—',
      });
    } else if (right) {
      rows.push({
        lineId: id, label, state: 'only-b',
        aCents: null, bCents: right.baseCents, deltaCents: null,
        aDisplay: '—', bDisplay: fmt(right.baseCents, modelB), deltaDisplay: '—',
      });
    }
  }
  rows.sort((x, y) => Math.abs(y.deltaCents ?? y.bCents ?? y.aCents ?? 0) - Math.abs(x.deltaCents ?? x.bCents ?? x.aCents ?? 0) || x.label.localeCompare(y.label));
  return {
    a: {
      id: a.version.id, name: a.version.name, netCents: modelA.totals.netTotalCents, grossCents: modelA.totals.grossTotalCents,
      currency: modelA.settings.currency, currencySymbol: modelA.settings.currencySymbol || '', lineCount: linesA.size, incomplete: modelA.totalsIncomplete,
    },
    b: {
      id: b.version.id, name: b.version.name, netCents: modelB.totals.netTotalCents, grossCents: modelB.totals.grossTotalCents,
      currency: modelB.settings.currency, currencySymbol: modelB.settings.currencySymbol || '', lineCount: linesB.size, incomplete: modelB.totalsIncomplete,
    },
    sameCurrency,
    rows,
    unchanged,
    note: sameCurrency
      ? `Matched ${ids.size} line id${ids.size === 1 ? '' : 's'} by stable id; ${unchanged} unchanged.`
      : `Versions use different currencies (${modelA.settings.currency} vs ${modelB.settings.currency}); line amounts are shown in each version's own currency and are not directly comparable.`,
  };
}
