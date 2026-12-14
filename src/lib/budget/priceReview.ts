import type { MoneyCents, Project } from '../../types';
import { computeBudget, flatBudgetLines, type BudgetModel, type ComputedBudgetLine } from './calc';
import { computeScheduleBudgetDiff, type ScheduleBudgetDiff } from './diff';
import { activeBudgetVersion } from './model';
import type { ScheduleQuantities } from './scheduleSync';

/**
 * Shared review read model (roadmap 411) — schedule freshness and pricing
 * completeness are separate concerns:
 *
 * - **Schedule freshness**: do the quantity snapshots on linked lines match
 *   the schedule, and are there schedule sources still missing a line? The
 *   links themselves stay live in `computeBudget`; the review diff only
 *   refreshes stored snapshots and explicit additions/removals.
 * - **Pricing completeness**: which rates need a person to look at them?
 *   A stored zero is ambiguous (it may be intentional/free or unpriced), so it
 *   is reported as a "zero rate to review" — never as missing or an error.
 *   Formula-derived zeros, formula errors and missing FX rates are
 *   distinguishable from that ambiguous stored zero.
 *
 * Pure and read-only: computing this status never dispatches or writes.
 * No new persisted flags — every classification comes from existing fields
 * (`rateCents`, `rateOverride`, `rateFormula`, currency/FX and computed
 * formula/FX errors).
 */

export const RATE_REVIEW_FILTER_TAG = '#rate-review';

export type PriceReviewKind = 'priced' | 'zero' | 'formula-zero' | 'invalid' | 'explicit-zero';
export type RateSource = 'formula' | 'override' | 'stored';

export interface LinePriceReview {
  lineId: string;
  description: string;
  categoryId: string;
  categoryName: string;
  accountId: string;
  accountName: string;
  kind: PriceReviewKind;
  /** True only for the rows the rate-review filter and count include. */
  needsReview: boolean;
  rateSource: RateSource;
  /** Effective rate in the line's currency (from `computeBudget`). */
  rateCents: MoneyCents;
  /** Plain, evidence-based explanation (empty for priced lines). */
  message: string;
  linked: boolean;
  pinned: boolean;
}

export interface PricingReviewSummary {
  totalLines: number;
  /** zero + formula-zero + invalid — the actionable pricing count. */
  reviewCount: number;
  /** Ambiguous stored zero (may be intentional free or unpriced). */
  zeroCount: number;
  /** Computed from a rate formula whose result is zero. */
  formulaZeroCount: number;
  /** Formula error or missing FX rate (the price cannot be relied on). */
  invalidCount: number;
  /** Explicit `rateOverride: 0` — evidence of an intentional zero, not counted. */
  explicitZeroCount: number;
  pricedCount: number;
  /** Line ids in the exact order the sheet filter shows them. */
  needsReviewLineIds: string[];
  /** Plain status label, e.g. `54 zero rates to review` or `Prices complete`. */
  label: string;
}

export interface ScheduleFreshnessSummary {
  /** False for a manual/blank budget with no schedule links and nothing to add
   *  — the toolbar then shows no freshness noise. */
  relevant: boolean;
  /** Every line carrying a schedule source (following + pinned/formula). */
  linkedCount: number;
  /** Live-following lines whose stored snapshot matches the schedule. */
  freshLinkCount: number;
  /** Linked lines needing an update, removal or broken-link check. */
  staleLinkCount: number;
  /** Pinned or qty-formula source lines (deliberate, never auto-written). */
  pinnedLinkCount: number;
  additions: number;
  updates: number;
  removes: number;
  checks: number;
  keeps: number;
  changeCount: number;
  totalRows: number;
  /** True when there are no applicable changes and no checks to resolve. */
  upToDate: boolean;
  /** `''` when not relevant; else e.g. `Quantities up to date` / `N schedule changes`. */
  label: string;
}

export interface BudgetReviewStatus {
  versionId: string;
  versionName: string;
  schedule: ScheduleFreshnessSummary;
  pricing: PricingReviewSummary;
  reviews: LinePriceReview[];
}

export interface BudgetReviewOptions {
  /** Reuse the surface's computed budget when it is the same version. */
  model?: BudgetModel;
  /** Reuse the surface's review diff (same version) instead of recomputing. */
  diff?: ScheduleBudgetDiff;
  quantities?: ScheduleQuantities;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return count === 1 ? singular : pluralForm;
}

function rateSourceOf(computed: ComputedBudgetLine): RateSource {
  const line = computed.line;
  if (line.rateFormula) return 'formula';
  if (line.rateOverride != null) return 'override';
  return 'stored';
}

function formulaErrorOf(errors: string[]): string | undefined {
  return errors.find(message => /^Rate #/.test(message))
    ?? errors.find(message => /^(Qty|X) #/.test(message));
}

function fxErrorOf(errors: string[]): string | undefined {
  return errors.find(message => /^Missing FX rate\b/.test(message));
}

/** Classify one computed line's price from existing fields and computed errors. */
export function classifyLinePrice(computed: ComputedBudgetLine): LinePriceReview {
  const line = computed.line;
  const rateSource = rateSourceOf(computed);
  const base = {
    lineId: line.id,
    description: line.description,
    categoryId: computed.category.id,
    categoryName: computed.category.name,
    accountId: computed.account.id,
    accountName: computed.account.name,
    rateSource,
    rateCents: computed.rateCents,
    linked: computed.linked,
    pinned: computed.pinned,
  };

  const formulaError = formulaErrorOf(computed.errors);
  if (formulaError) {
    return { ...base, kind: 'invalid', needsReview: true, message: formulaError };
  }
  const fxError = fxErrorOf(computed.errors);
  if (fxError) {
    return { ...base, kind: 'invalid', needsReview: true, message: fxError };
  }
  if (line.rateFormula) {
    if (computed.rateCents === 0) {
      return { ...base, kind: 'formula-zero', needsReview: true, message: 'Formula rate is zero' };
    }
    return { ...base, kind: 'priced', needsReview: false, message: '' };
  }
  if (line.rateOverride != null) {
    if (line.rateOverride === 0) {
      return { ...base, kind: 'explicit-zero', needsReview: false, message: 'Explicit zero rate' };
    }
    return { ...base, kind: 'priced', needsReview: false, message: '' };
  }
  if (computed.rateCents === 0) {
    return { ...base, kind: 'zero', needsReview: true, message: 'Zero rate to review' };
  }
  return { ...base, kind: 'priced', needsReview: false, message: '' };
}

export function pricingReviewLabel(
  summary: Pick<PricingReviewSummary, 'totalLines' | 'reviewCount' | 'zeroCount' | 'formulaZeroCount' | 'invalidCount'>,
): string {
  if (summary.totalLines === 0) return '';
  if (summary.reviewCount === 0) return 'Prices complete';
  if (summary.zeroCount === summary.reviewCount) {
    return `${summary.zeroCount} zero ${plural(summary.zeroCount, 'rate')} to review`;
  }
  if (summary.formulaZeroCount === summary.reviewCount) {
    return `${summary.formulaZeroCount} formula ${plural(summary.formulaZeroCount, 'rate')} at zero`;
  }
  if (summary.invalidCount === summary.reviewCount) {
    return `${summary.invalidCount} invalid ${plural(summary.invalidCount, 'price')}`;
  }
  return `${summary.reviewCount} ${plural(summary.reviewCount, 'price')} to review`;
}

/** Breakdown parts for the review modal (never duplicates the zero-only label). */
export function pricingReviewBreakdown(
  summary: Pick<PricingReviewSummary, 'zeroCount' | 'formulaZeroCount' | 'invalidCount'>,
): string[] {
  const parts: string[] = [];
  if (summary.zeroCount > 0) {
    parts.push(`${summary.zeroCount} zero ${plural(summary.zeroCount, 'rate')} to review`);
  }
  if (summary.formulaZeroCount > 0) {
    parts.push(`${summary.formulaZeroCount} formula ${plural(summary.formulaZeroCount, 'rate')} at zero`);
  }
  if (summary.invalidCount > 0) {
    parts.push(`${summary.invalidCount} invalid ${plural(summary.invalidCount, 'price')}`);
  }
  return parts;
}

function summarizePricing(reviews: LinePriceReview[]): PricingReviewSummary {
  const summary: PricingReviewSummary = {
    totalLines: reviews.length,
    reviewCount: 0,
    zeroCount: 0,
    formulaZeroCount: 0,
    invalidCount: 0,
    explicitZeroCount: 0,
    pricedCount: 0,
    needsReviewLineIds: [],
    label: '',
  };
  for (const review of reviews) {
    switch (review.kind) {
      case 'zero':
        summary.zeroCount++;
        summary.needsReviewLineIds.push(review.lineId);
        break;
      case 'formula-zero':
        summary.formulaZeroCount++;
        summary.needsReviewLineIds.push(review.lineId);
        break;
      case 'invalid':
        summary.invalidCount++;
        summary.needsReviewLineIds.push(review.lineId);
        break;
      case 'explicit-zero':
        summary.explicitZeroCount++;
        break;
      default:
        summary.pricedCount++;
        break;
    }
  }
  summary.reviewCount = summary.zeroCount + summary.formulaZeroCount + summary.invalidCount;
  summary.label = pricingReviewLabel(summary);
  return summary;
}

function summarizeSchedule(
  model: BudgetModel,
  diff: ScheduleBudgetDiff,
): ScheduleFreshnessSummary {
  const lineById = new Map(model.version.lines.map(line => [line.id, line]));
  const sourceLines = model.version.lines.filter(line => !!line.source);
  const pinnedSourceLines = sourceLines.filter(line => line.qtyOverride != null || !!line.qtyFormula);
  const followingSourceLines = sourceLines.filter(line => line.qtyOverride == null && !line.qtyFormula);
  const staleIds = new Set(
    diff.rows
      .filter(row =>
        !!row.lineId
        && !!lineById.get(row.lineId)?.source
        && (row.state === 'update' || row.state === 'remove' || row.state === 'check'))
      .map(row => row.lineId as string),
  );
  const staleFollowing = followingSourceLines.filter(line => staleIds.has(line.id)).length;
  const staleLinkCount = staleIds.size;
  const freshLinkCount = Math.max(0, followingSourceLines.length - staleFollowing);
  const linkedCount = sourceLines.length;
  const relevant = linkedCount > 0 || diff.changeCount > 0;

  let label = '';
  if (relevant) {
    if (diff.changeCount > 0) {
      const changes = `${diff.changeCount} schedule ${plural(diff.changeCount, 'change')}`;
      label = diff.counts.check > 0 ? `${changes} · ${diff.counts.check} to check` : changes;
    } else if (diff.counts.check > 0) {
      label = `${diff.counts.check} to check from the schedule`;
    } else {
      label = 'Quantities up to date';
    }
  }

  return {
    relevant,
    linkedCount,
    freshLinkCount,
    staleLinkCount,
    pinnedLinkCount: pinnedSourceLines.length,
    additions: diff.counts.add,
    updates: diff.counts.update,
    removes: diff.counts.remove,
    checks: diff.counts.check,
    keeps: diff.counts.keep,
    changeCount: diff.changeCount,
    totalRows: diff.totalRows,
    upToDate: diff.totalRows === 0,
    label,
  };
}

/** The ONE read model for "are quantities fresh?" and "which prices need
 *  review?" — used by the toolbar, the sheet filter, the review modal and
 *  tests so every surface shows the same counts. Pure; never mutates. */
export function computeBudgetReviewStatus(
  project: Project,
  versionId?: string,
  options: BudgetReviewOptions = {},
): BudgetReviewStatus | null {
  const budget = project.budget;
  if (!budget) return null;
  const version = versionId
    ? budget.versions.find(candidate => candidate.id === versionId)
    : activeBudgetVersion(budget);
  if (!version) return null;

  const quantities = options.quantities ?? options.model?.quantities;
  const model = options.model && options.model.version.id === version.id
    ? options.model
    : computeBudget(project, { versionId: version.id, quantities });
  if (!model) return null;
  const diff = options.diff ?? computeScheduleBudgetDiff(project, version.id, { model, quantities });
  if (!diff) return null;

  const reviews = flatBudgetLines(model).map(classifyLinePrice);
  return {
    versionId: version.id,
    versionName: version.name,
    schedule: summarizeSchedule(model, diff),
    pricing: summarizePricing(reviews),
    reviews,
  };
}

/** Whether a comma-tag row filter includes `tag` (case-insensitive whole tag). */
export function hasFilterTag(query: string, tag: string = RATE_REVIEW_FILTER_TAG): boolean {
  const needle = tag.trim().toLowerCase();
  if (!needle) return false;
  return filterTagList(query).some(item => item.toLowerCase() === needle);
}

function filterTagList(query: string): string[] {
  return query.split(',').map(tag => tag.trim()).filter(Boolean);
}

export function addFilterTag(query: string, tag: string = RATE_REVIEW_FILTER_TAG): string {
  const tags = filterTagList(query);
  if (!hasFilterTag(query, tag)) tags.push(tag.trim().toLowerCase());
  return tags.join(', ');
}

export function removeFilterTag(query: string, tag: string = RATE_REVIEW_FILTER_TAG): string {
  const needle = tag.trim().toLowerCase();
  return filterTagList(query).filter(item => item.toLowerCase() !== needle).join(', ');
}

export function toggleFilterTag(query: string, tag: string = RATE_REVIEW_FILTER_TAG): string {
  return hasFilterTag(query, tag) ? removeFilterTag(query, tag) : addFilterTag(query, tag);
}
