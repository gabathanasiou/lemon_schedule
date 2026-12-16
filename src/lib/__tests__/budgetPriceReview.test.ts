import { describe, it, expect } from 'vitest';
import type { BudgetLine, Project, Scene } from '../../types';
import { makeBlankProject } from '../../store/reducer';
import { activeBudgetVersion, makeBudgetLine } from '../budget/model';
import { featureBudget, templateBudget } from '../budget/templates';
import { buildBudgetFromSchedule, previewBudgetFromSchedule } from '../budget/templates/fromSchedule';
import {
  addFilterTag, computeBudgetReviewStatus, hasFilterTag, pricingReviewBreakdown,
  RATE_REVIEW_FILTER_TAG, removeFilterTag, toggleFilterTag,
} from '../budget/priceReview';
import { computeScheduleBudgetDiff, prioritizeScheduleDiffForReview } from '../budget/diff';
import { buildBudgetRows, filterBudgetRows } from '../budget/gridRows';
import { computeBudget } from '../budget/calc';
import { lockBudgetVersion } from '../budget/scheduleSync';

function scene(partial: Partial<Scene> & { id: string }): Scene {
  return {
    sceneNumber: '1', pageCount: '1', pageCountDecimal: 1, scriptDay: '1',
    intExt: 'INT', set: 'STAGE', location: 'STAGE 5', dayNight: 'DAY',
    description: 'A scene', cast: '', notes: '', backgroundActors: '', stunts: '',
    vehicles: '', props: '', wardrobe: '', makeup: '', sfx: '', vfx: '', sound: '',
    music: '', animalsAndWranglers: '', weapons: '', greenery: '', artDept: '',
    ...partial,
  };
}

/** One production day: cast 1, crew person JO (director), location loc1. */
function makeTestProject(): Project {
  const p = makeBlankProject('Pricing Review Test');
  p.calendarVersions[0].productionStart = '2026-08-10';
  p.castMembers = [{ id: '1', name: 'MARY' }];
  p.scenes = [scene({ id: 's1', cast: '1' })];
  p.crew = { director: [{ id: 'p1', name: 'JO' }] };
  p.crewTemplate = { slots: [{ id: 'slot1', role: 'director', personId: 'p1' }] };
  p.locations = [{ id: 'loc1', name: 'Stage 5', type: 'set' }];
  const rows = p.versions[0].rows;
  rows[0].daybreakMeta = {
    locationId: 'loc1',
    crewSlots: [{ id: 'slot1', role: 'director', personId: 'p1' }],
  };
  rows.push({ id: 'row1', type: 'SCENE', containerId: 1, order: 1, sceneId: 's1' });
  rows.push({ id: 'db2', type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '08:00' });
  return p;
}

/** One production day with 51 crew people + cast + location + shoot day =
 *  54 generated schedule lines (the audit's "54 lines at £0"). */
function makeFiftyFourLineProject(): Project {
  const p = makeTestProject();
  const people = Array.from({ length: 51 }, (_, i) => ({ id: `p${i + 1}`, name: `CREW ${i + 1}` }));
  const slots = people.map((person, i) => ({ id: `slot${i + 1}`, role: 'director', personId: person.id }));
  p.crew = { director: people };
  p.crewTemplate = { slots };
  p.versions[0].rows[0].daybreakMeta = { locationId: 'loc1', crewSlots: slots };
  p.budget = buildBudgetFromSchedule(p);
  return p;
}

/** Append a second, empty production day: only the shootDays count moves. */
function addEmptyProductionDay(p: Project): void {
  const schedule = p.versions.find(v => v.id === p.activeVersionId)!;
  schedule.rows = schedule.rows.map(row => (
    row.id === 'db2' ? { ...row, daybreakMeta: { crewSlots: [] } } : row
  ));
  schedule.rows = [
    ...schedule.rows,
    { id: 'db3', type: 'DAYBREAK', containerId: 1, order: 999, daybreakCallTime: '08:00' },
  ];
}

function addLine(p: Project, partial: Partial<BudgetLine> & { accountId: string }): BudgetLine {
  const version = activeBudgetVersion(p.budget)!;
  const line = makeBudgetLine({ unit: 'unit-each', ...partial, sort: version.lines.length });
  version.lines = [...version.lines, line];
  return line;
}

function withFeature(p: Project): Project {
  p.budget = featureBudget();
  return p;
}

function accountId(p: Project, number: string): string {
  return p.budget!.accounts.find(a => a.number === number)!.id;
}

function statusOf(p: Project, versionId?: string) {
  const status = computeBudgetReviewStatus(p, versionId);
  expect(status).not.toBeNull();
  return status!;
}

describe('budget review status — schedule creation and pricing separation', () => {
  it('54 schedule lines at zero: quantities are fresh, while 54 zero rates need review', () => {
    const p = makeFiftyFourLineProject();
    const preview = previewBudgetFromSchedule(p);
    expect(preview.totalLines).toBe(54);
    const version = activeBudgetVersion(p.budget)!;
    expect(version.lines).toHaveLength(54);
    expect(version.lines.every(line => line.rateCents === 0 && !!line.source)).toBe(true);

    const status = statusOf(p);
    // Freshness: every linked quantity matches and no source is missing.
    expect(status.schedule.relevant).toBe(true);
    expect(status.schedule.upToDate).toBe(true);
    expect(status.schedule.freshLinkCount).toBe(54);
    expect(status.schedule.staleLinkCount).toBe(0);
    expect(status.schedule.label).toBe('Quantities up to date');
    // Pricing: a separate, actionable count — never called missing.
    expect(status.pricing.totalLines).toBe(54);
    expect(status.pricing.reviewCount).toBe(54);
    expect(status.pricing.zeroCount).toBe(54);
    expect(status.pricing.formulaZeroCount).toBe(0);
    expect(status.pricing.invalidCount).toBe(0);
    expect(status.pricing.label).toBe('54 zero rates to review');
    expect(status.reviews.every(review => review.kind === 'zero' && review.needsReview)).toBe(true);
    expect(status.reviews.every(review => !/missing/i.test(review.message))).toBe(true);
  });

  it('partial pricing moves only the pricing count, not schedule freshness', () => {
    const p = makeFiftyFourLineProject();
    const version = activeBudgetVersion(p.budget)!;
    version.lines = version.lines.map((line, i) => (i < 4 ? { ...line, rateCents: 50000 } : line));

    const status = statusOf(p);
    expect(status.schedule.label).toBe('Quantities up to date');
    expect(status.schedule.freshLinkCount).toBe(54);
    expect(status.pricing.reviewCount).toBe(50);
    expect(status.pricing.zeroCount).toBe(50);
    expect(status.pricing.pricedCount).toBe(4);
    expect(status.pricing.label).toBe('50 zero rates to review');
    expect(status.pricing.needsReviewLineIds).toHaveLength(50);
  });

  it('a schedule change flips freshness to stale while leaving the pricing count alone', () => {
    const p = makeFiftyFourLineProject();
    const before = statusOf(p);
    const version = activeBudgetVersion(p.budget)!;
    // A second production day: shoot days go 1 → 2, the shootDays snapshot is 1.
    addEmptyProductionDay(p);

    const changed = statusOf(p);
    expect(changed.schedule.upToDate).toBe(false);
    expect(changed.schedule.changeCount).toBe(1);
    expect(changed.schedule.updates).toBe(1);
    expect(changed.schedule.staleLinkCount).toBe(1);
    expect(changed.schedule.freshLinkCount).toBe(53);
    expect(changed.schedule.label).toBe('1 schedule change');
    expect(changed.pricing.reviewCount).toBe(before.pricing.reviewCount);
    expect(changed.pricing.label).toBe('54 zero rates to review');

    // Refreshing the stored snapshot makes quantities fresh again; prices stay separate.
    version.lines = version.lines.map(line => (line.source?.kind === 'shootDays' ? { ...line, qty: 2 } : line));
    const refreshed = statusOf(p);
    expect(refreshed.schedule.label).toBe('Quantities up to date');
    expect(refreshed.schedule.freshLinkCount).toBe(54);
    expect(refreshed.pricing.reviewCount).toBe(54);
  });

  it('a new schedule source shows as a schedule addition without touching pricing', () => {
    const p = makeTestProject();
    p.budget = featureBudget();
    const status = statusOf(p);
    // Feature template has the mapped accounts, so all 4 working sources are additions.
    expect(status.schedule.relevant).toBe(true);
    expect(status.schedule.changeCount).toBe(4);
    expect(status.schedule.totalRows).toBe(4);
    expect(status.schedule.label).toBe('4 schedule changes');
    expect(status.pricing.reviewCount).toBe(0);
    expect(status.pricing.label).toBe('');
  });
});

describe('budget review status — pricing evidence', () => {
  it('counts a stored zero as ambiguous ("zero rate to review") and an explicit override zero as intentional', () => {
    const p = makeTestProject();
    p.budget = templateBudget('blank');
    p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
    p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Cast', sort: 0 }];
    const stored = addLine(p, { accountId: 'a1', description: 'Stored zero', qty: 1, rateCents: 0 });
    const explicit = addLine(p, { accountId: 'a1', description: 'Free (explicit override)', qty: 1, rateCents: 50000, rateOverride: 0 });

    const status = statusOf(p);
    const storedReview = status.reviews.find(review => review.lineId === stored.id)!;
    const explicitReview = status.reviews.find(review => review.lineId === explicit.id)!;
    expect(storedReview.kind).toBe('zero');
    expect(storedReview.needsReview).toBe(true);
    expect(storedReview.message).toBe('Zero rate to review');
    expect(explicitReview.kind).toBe('explicit-zero');
    expect(explicitReview.needsReview).toBe(false);
    expect(explicitReview.message).toBe('Explicit zero rate');
    expect(status.pricing.zeroCount).toBe(1);
    expect(status.pricing.explicitZeroCount).toBe(1);
    expect(status.pricing.reviewCount).toBe(1);
    expect(status.pricing.label).toBe('1 zero rate to review');
    // Manual budget with no schedule links has no freshness noise.
    expect(status.schedule.relevant).toBe(false);
    expect(status.schedule.label).toBe('');
  });

  it('manual lines with a set rate report prices complete; blank budget has no status noise', () => {
    const p = makeTestProject();
    p.budget = templateBudget('blank');
    p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
    p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Cast', sort: 0 }];
    const blank = statusOf(p);
    expect(blank.schedule.relevant).toBe(false);
    expect(blank.schedule.label).toBe('');
    expect(blank.pricing.totalLines).toBe(0);
    expect(blank.pricing.reviewCount).toBe(0);
    expect(blank.pricing.label).toBe('');

    addLine(p, { accountId: 'a1', description: 'Paid', qty: 2, rateCents: 12500 });
    const priced = statusOf(p);
    expect(priced.pricing.reviewCount).toBe(0);
    expect(priced.pricing.pricedCount).toBe(1);
    expect(priced.pricing.label).toBe('Prices complete');
    expect(priced.schedule.relevant).toBe(false);
  });

  it('distinguishes formula-derived zero, formula computed rates and formula errors', () => {
    const p = makeTestProject();
    p.budget = templateBudget('blank');
    p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
    p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Cast', sort: 0 }];
    const zero = addLine(p, { accountId: 'a1', description: 'Formula zero', qty: 1, rateCents: 0, rateFormula: '1 - 1' });
    // Rate formulas are normal major currency units: 2 × 50 = 100 major = 10000 cents.
    const computed = addLine(p, { accountId: 'a1', description: 'Formula rate', qty: 1, rateCents: 0, rateFormula: '2 * 50' });
    const error = addLine(p, { accountId: 'a1', description: 'Formula error', qty: 1, rateCents: 0, rateFormula: '1 / 0' });

    const status = statusOf(p);
    const zeroReview = status.reviews.find(review => review.lineId === zero.id)!;
    const computedReview = status.reviews.find(review => review.lineId === computed.id)!;
    const errorReview = status.reviews.find(review => review.lineId === error.id)!;
    expect(zeroReview.kind).toBe('formula-zero');
    expect(zeroReview.needsReview).toBe(true);
    expect(zeroReview.rateSource).toBe('formula');
    expect(zeroReview.message).toBe('Formula rate is zero');
    expect(computedReview.kind).toBe('priced');
    expect(computedReview.needsReview).toBe(false);
    expect(computedReview.rateSource).toBe('formula');
    expect(computedReview.rateCents).toBe(10000);
    expect(errorReview.kind).toBe('invalid');
    expect(errorReview.needsReview).toBe(true);
    expect(errorReview.message).toBe('Rate #DIV/0!');
    expect(status.pricing.formulaZeroCount).toBe(1);
    expect(status.pricing.invalidCount).toBe(1);
    expect(status.pricing.pricedCount).toBe(1);
    expect(status.pricing.reviewCount).toBe(2);
    expect(status.pricing.label).toBe('2 prices to review');
    expect(pricingReviewBreakdown(status.pricing)).toEqual(['1 formula rate at zero', '1 invalid price']);
  });

  it('flags a missing FX rate as invalid and clears once a rate exists', () => {
    const p = makeTestProject();
    p.budget = templateBudget('blank');
    p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
    p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Cast', sort: 0 }];
    const line = addLine(p, {
      accountId: 'a1', description: 'Euro rental', qty: 1, rateCents: 10000, currency: 'EUR',
    });

    const missing = statusOf(p);
    const review = missing.reviews.find(item => item.lineId === line.id)!;
    expect(review.kind).toBe('invalid');
    expect(review.needsReview).toBe(true);
    expect(review.message).toBe('Missing FX rate for EUR');
    expect(missing.pricing.invalidCount).toBe(1);
    expect(missing.pricing.label).toBe('1 invalid price');

    p.budget.currencies = p.budget.currencies.map(currency =>
      currency.code === 'EUR' ? { ...currency, rateToBase: 1.2 } : currency);
    const fixed = statusOf(p);
    expect(fixed.reviews.find(item => item.lineId === line.id)!.kind).toBe('priced');
    expect(fixed.pricing.reviewCount).toBe(0);
    expect(fixed.pricing.label).toBe('Prices complete');
  });

  it('formula-error lines are invalid even when a stored rate exists (formula wins)', () => {
    const p = makeTestProject();
    p.budget = templateBudget('blank');
    p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
    p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Cast', sort: 0 }];
    addLine(p, { accountId: 'a1', description: 'Broken qty formula', qty: 1, rateCents: 10000, qtyFormula: 'NOPE + 1' });
    const status = statusOf(p);
    expect(status.pricing.invalidCount).toBe(1);
    expect(status.reviews[0].message).toBe('Qty #REF!');
  });
});

describe('budget review status — pinning, locking and purity', () => {
  it('pin separates a linked line from stale links; locking pins without changing prices', () => {
    const p = makeFiftyFourLineProject();
    const version = activeBudgetVersion(p.budget)!;
    addEmptyProductionDay(p);
    const stale = statusOf(p);
    expect(stale.schedule.staleLinkCount).toBe(1);

    // Pin the drifted shootDays line at its stored quantity.
    const shootLine = version.lines.find(line => line.source?.kind === 'shootDays')!;
    version.lines = version.lines.map(line => (line.id === shootLine.id ? { ...line, qtyOverride: line.qty } : line));
    const pinned = statusOf(p);
    expect(pinned.schedule.pinnedLinkCount).toBe(1);
    expect(pinned.schedule.staleLinkCount).toBe(0);
    expect(pinned.schedule.keeps).toBe(1);
    expect(pinned.schedule.freshLinkCount).toBe(53);
    expect(pinned.pricing.reviewCount).toBe(54);

    // Locking a version pins the remaining live links; pricing is untouched.
    const unpinned = makeFiftyFourLineProject();
    const unpinnedVersion = activeBudgetVersion(unpinned.budget)!;
    const lock = lockBudgetVersion(unpinned, unpinnedVersion.id);
    expect(Object.keys(lock.pinned)).toHaveLength(54);
    unpinnedVersion.locked = true;
    unpinnedVersion.lines = unpinnedVersion.lines.map(line => (
      lock.pinned[line.id] != null ? { ...line, qtyOverride: lock.pinned[line.id] } : line
    ));
    const locked = statusOf(unpinned);
    expect(locked.schedule.pinnedLinkCount).toBe(54);
    expect(locked.schedule.freshLinkCount).toBe(0);
    expect(locked.schedule.staleLinkCount).toBe(0);
    expect(locked.pricing.reviewCount).toBe(54);
    expect(locked.pricing.label).toBe('54 zero rates to review');
  });

  it('viewing the status never mutates the project or changes amounts', () => {
    const p = makeFiftyFourLineProject();
    const version = activeBudgetVersion(p.budget)!;
    addEmptyProductionDay(p);
    const snapshot = structuredClone(p);
    const totalBefore = computeBudget(p)!.totals.grandTotalCents;
    const pastBefore = version.lines.map(line => ({ id: line.id, qty: line.qty, rateCents: line.rateCents }));

    const first = statusOf(p);
    const diff = computeScheduleBudgetDiff(p, version.id)!;
    const second = computeBudgetReviewStatus(p, version.id, { diff });
    expect(second).toEqual(first);
    expect(p).toEqual(snapshot);
    expect(computeBudget(p)!.totals.grandTotalCents).toBe(totalBefore);
    expect(version.lines.map(line => ({ id: line.id, qty: line.qty, rateCents: line.rateCents }))).toEqual(pastBefore);
  });
});

describe('budget review status — sheet filter agreement and ordering', () => {
  it('drives the #rate-review sheet filter, composes with other tags and resets cleanly', () => {
    const p = makeTestProject();
    p.budget = templateBudget('blank');
    p.budget.categories = [{ id: 'c1', number: '1000', name: 'ATL', group: 'atl', sort: 0 }];
    p.budget.accounts = [{ id: 'a1', categoryId: 'c1', number: '1100', name: 'Cast', sort: 0 }];
    const zero = addLine(p, { accountId: 'a1', description: 'Camera day rate', qty: 1, rateCents: 0 });
    const priced = addLine(p, { accountId: 'a1', description: 'Priced', qty: 1, rateCents: 5000 });
    const formulaZero = addLine(p, { accountId: 'a1', description: 'Formula zero', qty: 1, rateCents: 0, rateFormula: '0' });
    const free = addLine(p, { accountId: 'a1', description: 'Free lunch', qty: 1, rateCents: 0, rateOverride: 0 });

    const status = statusOf(p);
    expect(status.pricing.reviewCount).toBe(2);
    expect(status.pricing.needsReviewLineIds).toEqual([zero.id, formulaZero.id]);

    const model = computeBudget(p)!;
    const rows = buildBudgetRows(model, null, model.settings, status);
    const filtered = filterBudgetRows(rows, RATE_REVIEW_FILTER_TAG);
    const filteredLineIds = filtered.filter(row => row.kind === 'line').map(row => row.id);
    expect(filteredLineIds).toEqual([zero.id, formulaZero.id]);
    expect(filteredLineIds).not.toContain(priced.id);
    expect(filteredLineIds).not.toContain(free.id);
    // Bands stay so the filtered sheet keeps its category/account context.
    expect(filtered.some(row => row.kind === 'category')).toBe(true);
    expect(filtered.some(row => row.kind === 'account')).toBe(true);
    // Composition with existing comma-tag filter still works.
    expect(filterBudgetRows(rows, `${RATE_REVIEW_FILTER_TAG}, camera`).filter(row => row.kind === 'line').map(row => row.id))
      .toEqual([zero.id]);
    expect(filterBudgetRows(rows, `${RATE_REVIEW_FILTER_TAG}, priced`).filter(row => row.kind === 'line')).toHaveLength(0);
    // Same line count as the shared read model count.
    expect(filteredLineIds).toHaveLength(status.pricing.reviewCount);

    // Toggle helpers add/remove the exact tag while preserving other tags.
    expect(hasFilterTag('', RATE_REVIEW_FILTER_TAG)).toBe(false);
    expect(toggleFilterTag('camera', RATE_REVIEW_FILTER_TAG)).toBe('camera, #rate-review');
    expect(hasFilterTag('camera, #rate-review', RATE_REVIEW_FILTER_TAG)).toBe(true);
    expect(toggleFilterTag('camera, #rate-review', RATE_REVIEW_FILTER_TAG)).toBe('camera');
    expect(toggleFilterTag('#rate-review', RATE_REVIEW_FILTER_TAG)).toBe('');
    expect(addFilterTag('#rate-review', RATE_REVIEW_FILTER_TAG)).toBe('#rate-review');
    expect(removeFilterTag('camera, #rate-review, night', RATE_REVIEW_FILTER_TAG)).toBe('camera, night');
  });

  it('prioritises actionable schedule changes before checks and kept rows', () => {
    const p = makeTestProject();
    p.budget = featureBudget();
    const version = activeBudgetVersion(p.budget)!;
    // One actionable update (shootDays), one kept pinned line (cast), one orphan check.
    version.lines = [
      makeBudgetLine({
        accountId: accountId(p, '2400'), description: 'Production days', qty: 0, unit: 'unit-day',
        rateCents: 50000, source: { kind: 'shootDays' }, sort: 0,
      }),
      makeBudgetLine({
        accountId: accountId(p, '1400'), description: '1. MARY', qty: 1, unit: 'unit-day', qtyOverride: 3,
        rateCents: 10000, source: { kind: 'cast', castId: '1' }, sort: 0,
      }),
      makeBudgetLine({
        accountId: 'missing-account', description: 'Orphan', qty: 1, rateCents: 100, unit: 'unit-each', sort: 0,
      }),
    ];
    const diff = computeScheduleBudgetDiff(p, version.id)!;
    const ordered = prioritizeScheduleDiffForReview(diff);
    const ranks: Record<string, number> = { add: 0, update: 1, remove: 2, check: 3, keep: 4 };
    expect(ordered.counts).toEqual(diff.counts);
    expect(ordered.totalRows).toBe(diff.totalRows);
    // The first row is an actionable change; non-actionable groups come later.
    expect(['add', 'update', 'remove']).toContain(ordered.rows[0].state);
    for (const cat of ordered.categories) {
      for (const acc of cat.accounts) {
        for (const dept of acc.departments) {
          const seq = dept.rows.map(row => ranks[row.state]);
          expect(seq).toEqual([...seq].sort((a, b) => a - b));
        }
      }
    }
    // Nothing disappeared from the diff.
    expect(ordered.rows.map(row => row.id).sort()).toEqual(diff.rows.map(row => row.id).sort());
  });
});
