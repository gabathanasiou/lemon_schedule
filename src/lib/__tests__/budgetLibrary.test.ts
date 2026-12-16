import { describe, expect, it } from 'vitest';
import {
  BUDGET_LIBRARY_SECTIONS,
  DEFAULT_BUDGET_LIBRARY_SECTION,
  budgetLibrarySectionForKey,
  budgetLibrarySectionIndex,
  isBudgetLibrarySection,
  resolveBudgetLibrarySection,
} from '../budget/librarySections';
import { buildFormulaBook, systemGlobalDetail, systemGlobalInfo, systemGlobalLabel } from '../budget/formulaBook';
import {
  ADVERTISED_SYSTEM_GLOBAL_KEYS, computeSystemGlobals, computeSystemGlobalsDetailed,
  SYSTEM_GLOBAL_KEYS, SYSTEM_GLOBAL_DEFS,
} from '../budget/scheduleSync';
import { makeDefaultBudgetMarkup } from '../budget/model';
import { makeBlankProject } from '../../store/reducer';
import { computeScheduleQuantities } from '../budget/scheduleSync';

describe('budget library sections (roadmap 410)', () => {
  it('keeps the roadmap section order', () => {
    expect(BUDGET_LIBRARY_SECTIONS.map(section => section.id)).toEqual([
      'general', 'overtime', 'fringes', 'groups', 'globals', 'units', 'currencies', 'markups',
    ]);
    expect(BUDGET_LIBRARY_SECTIONS.map(section => section.label)).toEqual([
      'General', 'Overtime', 'Fringes', 'Groups', 'Globals', 'Units', 'Currencies', 'Markups',
    ]);
    expect(DEFAULT_BUDGET_LIBRARY_SECTION).toBe('general');
  });

  it('resolves remembered sections with a safe default/fallback', () => {
    expect(resolveBudgetLibrarySection(null)).toBe('general');
    expect(resolveBudgetLibrarySection(undefined)).toBe('general');
    expect(resolveBudgetLibrarySection('')).toBe('general');
    expect(resolveBudgetLibrarySection('not-a-section')).toBe('general');
    expect(resolveBudgetLibrarySection('markups')).toBe('markups');
    expect(resolveBudgetLibrarySection(' currencies ')).toBe('currencies');
    expect(isBudgetLibrarySection('overtime')).toBe(true);
    expect(isBudgetLibrarySection('overtime ')).toBe(false);
    expect(isBudgetLibrarySection(42)).toBe(false);
  });

  it('wraps keyboard navigation across sections', () => {
    expect(budgetLibrarySectionForKey('general', 'ArrowDown')).toBe('overtime');
    expect(budgetLibrarySectionForKey('general', 'ArrowRight')).toBe('overtime');
    expect(budgetLibrarySectionForKey('markups', 'ArrowDown')).toBe('general');
    expect(budgetLibrarySectionForKey('general', 'ArrowUp')).toBe('markups');
    expect(budgetLibrarySectionForKey('fringes', 'ArrowLeft')).toBe('overtime');
    expect(budgetLibrarySectionForKey('units', 'Home')).toBe('general');
    expect(budgetLibrarySectionForKey('units', 'End')).toBe('markups');
    expect(budgetLibrarySectionForKey('units', 'Enter')).toBeNull();
    expect(budgetLibrarySectionIndex('currencies')).toBe(6);
  });
});

describe('system value labels (roadmap 410)', () => {
  it('gives every system global a readable name plus its copyable identifier', () => {
    for (const key of SYSTEM_GLOBAL_KEYS) {
      const info = systemGlobalInfo(key);
      expect(info.key).toBe(key);
      expect(info.label).not.toBe(key);
      expect(info.label).toMatch(/^[A-Z][a-z]+ [a-z]+$/);
      expect(info.detail.length).toBeGreaterThan(0);
    }
    expect(systemGlobalLabel('SHOOT_DAYS')).toBe('Shoot days');
    expect(systemGlobalDetail('PREP_WEEKS')).toContain('Prep days');
    expect(systemGlobalLabel('MY_CUSTOM_KEY')).toBe('My Custom Key');
    expect(systemGlobalInfo('UNKNOWN').detail).toContain('computed from the schedule');
  });

  it('feeds the same readable labels to the formula book while keeping keys searchable', () => {
    const entries = buildFormulaBook({ SHOOT_DAYS: 12, PREP_DAYS: 5 }, []);
    const shoot = entries.find(entry => entry.kind === 'system' && entry.key === 'SHOOT_DAYS');
    expect(shoot?.label).toBe('Shoot days');
    expect(shoot?.insert).toBe('SHOOT_DAYS');
    expect(shoot?.value).toBe(12);
    expect(entries.some(entry => entry.kind === 'system' && entry.key === 'PREP_DAYS' && entry.label === 'Prep days')).toBe(true);
  });

  it('lists each normalized symbol exactly once, classified by SYSTEM_GLOBAL_KEYS with evaluated values/errors', () => {
    const entries = buildFormulaBook({
      system: { SHOOT_DAYS: 18 },
      globals: [
        { id: 'g1', symbol: 'rental_days', description: 'Camera rental days', formula: 'shoot_days + 2' },
        { id: 'g2', symbol: 'SHOOT_DAYS', value: 99 }, // legacy misclassified row never duplicates system
        { id: 'g3', symbol: 'BROKEN', formula: 'NOPE + 1' },
        { id: 'g4', symbol: 'rental_days', value: 3 }, // duplicate project symbol ignored
      ],
      values: { SHOOT_DAYS: 18, RENTAL_DAYS: 20 },
      errors: { BROKEN: '#REF!' },
    });
    expect(entries.filter(e => e.key === 'SHOOT_DAYS')).toHaveLength(1);
    expect(entries.find(e => e.key === 'SHOOT_DAYS')).toMatchObject({ kind: 'system', value: 18 });
    expect(entries.filter(e => e.key === 'RENTAL_DAYS')).toHaveLength(1);
    expect(entries.find(e => e.key === 'RENTAL_DAYS')).toMatchObject({
      kind: 'project',
      value: 20,
      detail: 'Camera rental days',
    });
    expect(entries.find(e => e.key === 'BROKEN')).toMatchObject({ kind: 'project', error: '#REF!' });
    expect(entries.find(e => e.key === 'BROKEN')?.value).toBeUndefined();
    // WRAP placeholders are hidden from advertised options (but stay reserved keys).
    expect(entries.some(e => e.key === 'WRAP_DAYS' || e.key === 'WRAP_WEEKS')).toBe(false);
    expect(SYSTEM_GLOBAL_KEYS).toEqual(expect.arrayContaining(['WRAP_DAYS', 'WRAP_WEEKS']));
    expect(ADVERTISED_SYSTEM_GLOBAL_KEYS).not.toContain('WRAP_DAYS');
    // Every advertised system global is present once; function names once.
    for (const key of ADVERTISED_SYSTEM_GLOBAL_KEYS) {
      expect(entries.filter(e => e.key === key)).toHaveLength(1);
    }
    expect(entries.filter(e => e.key === 'MAX')).toHaveLength(1);
  });

  it('carries typed unit eligibility and rejects zero-hour time units in the formula book', () => {
    const entries = buildFormulaBook({
      system: {},
      globals: [],
      units: [
        { id: 'unit-day', name: 'Day', plural: 'Days', type: 'time', hours: 10 },
        { id: 'unit-zero', name: 'Zero', plural: 'Zeros', type: 'time', hours: 0 },
        { id: 'unit-each', name: 'Each', plural: 'Each', type: 'quantity' },
      ],
    });
    const day = entries.find(entry => entry.kind === 'unit' && entry.label === 'Day');
    expect(day).toMatchObject({ unitType: 'time', unitHoursValid: true, insert: 'Day' });
    expect(day?.error).toBeUndefined();
    const zero = entries.find(entry => entry.kind === 'unit' && entry.label === 'Zero');
    expect(zero).toMatchObject({ unitType: 'time', unitHoursValid: false, error: '#VALUE!' });
    expect(zero?.detail).toContain('no positive hours');
    const each = entries.find(entry => entry.kind === 'unit' && entry.label === 'Each');
    expect(each).toMatchObject({ unitType: 'quantity', unitHoursValid: false });
    expect(each?.error).toBeUndefined();
  });

  it('supports self-exclusion and offers LINK_QTY only when the shared line context has a valid source', () => {
    const globals: Array<{ id: string; symbol: string; value?: number }> = [
      { id: 'g1', symbol: 'RENTAL_DAYS', value: 2 },
      { id: 'g2', symbol: 'CREW_DAYS', value: 3 },
    ];
    const excluded = buildFormulaBook({ system: { SHOOT_DAYS: 12 }, globals, excludeSymbol: 'rental_days' });
    expect(excluded.some(e => e.key === 'RENTAL_DAYS')).toBe(false);
    expect(excluded.some(e => e.key === 'CREW_DAYS')).toBe(true);
    expect(buildFormulaBook({ system: {}, globals }).some(e => e.key === 'LINK_QTY')).toBe(false);
    const offered = buildFormulaBook({
      system: { SHOOT_DAYS: 12 },
      globals,
      values: { SHOOT_DAYS: 12, RENTAL_DAYS: 2, CREW_DAYS: 3 },
      errors: {},
      linkQty: { offer: true, qty: 8, sourceDescription: 'Production days' },
    });
    expect(offered.find(e => e.key === 'LINK_QTY')).toMatchObject({
      kind: 'context', value: 8, insert: 'LINK_QTY',
    });
    expect(offered.find(e => e.key === 'LINK_QTY')?.detail).toContain('Production days');
    const broken = buildFormulaBook({ system: {}, globals, linkQty: { offer: false, error: '#REF!' } });
    expect(broken.some(e => e.key === 'LINK_QTY')).toBe(false);
  });

  it('computes advertised system globals as finite numbers and TOTAL_WEEKS as the full calendar span', () => {
    expect(SYSTEM_GLOBAL_DEFS.every(def => def.label && def.detail)).toBe(true);
    const project = makeBlankProject('System globals');
    const calendar = project.calendarVersions[0];
    calendar.prepStart = '2026-08-03'; // 7 elapsed prep days (not working days)
    calendar.productionStart = '2026-08-10';
    calendar.postEnd = '2026-08-24'; // 14 days after production start (no production days → post anchor = productionStart)
    const q = computeScheduleQuantities(project);
    const detailed = computeSystemGlobalsDetailed(project, q);
    expect(detailed.values).toEqual({
      SHOOT_DAYS: 0,
      PREP_DAYS: 7,
      PREP_WEEKS: 1.4,
      POST_WEEKS: 2.8, // 14 / 5
      TOTAL_WEEKS: 3, // prepStart 08-03 → postEnd 08-24 = 21 days / 7 (includes prep + production + post)
    });
    expect(detailed.values).not.toHaveProperty('WRAP_DAYS');
    expect(detailed.values).not.toHaveProperty('WRAP_WEEKS');
    expect(detailed.unavailable).toEqual(expect.arrayContaining(['WRAP_DAYS', 'WRAP_WEEKS']));
    expect(computeSystemGlobals(project, q)).toEqual(detailed.values);
    expect(systemGlobalDetail('PREP_WEEKS')).toContain('not working weeks');
    expect(systemGlobalDetail('TOTAL_WEEKS')).toContain('÷ 7');
    expect(systemGlobalDetail('TOTAL_WEEKS')).toContain('includes prep, production and post');

    // A genuine zero (same dates) is numeric 0 with no missing-date flags.
    const zeroProject = makeBlankProject('Zero prep');
    zeroProject.calendarVersions[0].prepStart = '2026-08-10';
    zeroProject.calendarVersions[0].productionStart = '2026-08-10';
    zeroProject.calendarVersions[0].postEnd = '2026-08-10';
    const zero = computeSystemGlobalsDetailed(zeroProject, computeScheduleQuantities(zeroProject));
    expect(zero.values.PREP_DAYS).toBe(0);
    expect(zero.values.PREP_WEEKS).toBe(0);
    expect(zero.values.POST_WEEKS).toBe(0);
    expect(zero.values.TOTAL_WEEKS).toBe(0);
    expect(zero.missingDates.PREP_DAYS).toBeUndefined();
    expect(zero.missingDates.POST_WEEKS).toBeUndefined();
    expect(zero.missingDates.TOTAL_WEEKS).toBeUndefined();

    // Unset calendar (blank defaults productionStart to today, so clear it):
    // all advertised globals are numeric 0 (never absent/#REF!), while
    // missingDates metadata stays available for UI hints.
    const missing = makeBlankProject('Missing dates');
    delete missing.calendarVersions[0].productionStart;
    const missingResult = computeSystemGlobalsDetailed(missing, computeScheduleQuantities(missing));
    expect(missingResult.values).toEqual({
      SHOOT_DAYS: 0, PREP_DAYS: 0, PREP_WEEKS: 0, POST_WEEKS: 0, TOTAL_WEEKS: 0,
    });
    expect(missingResult.missingDates).toMatchObject({
      PREP_DAYS: true, PREP_WEEKS: true, POST_WEEKS: true, TOTAL_WEEKS: true,
    });
    // The formula book shows numeric 0 values with informational missing flag
    // (no fake #REF!/blank/error); detail says the value is 0.
    const book = buildFormulaBook({
      system: missingResult.values,
      systemMissingDates: missingResult.missingDates,
      globals: [],
    });
    for (const key of ADVERTISED_SYSTEM_GLOBAL_KEYS) {
      const entry = book.find(e => e.key === key);
      expect(entry?.value, key).toBe(0);
      expect(entry?.error, key).toBeUndefined();
    }
    const prep = book.find(e => e.key === 'PREP_DAYS');
    expect(prep?.missing).toBe(true);
    expect(prep?.detail).toContain('Calendar dates are not set');
    expect(prep?.detail).toContain('value is 0');
    // Without date-hint metadata every advertised system entry is still numeric 0.
    const plainBook = buildFormulaBook({ system: missingResult.values, globals: [] });
    for (const key of ADVERTISED_SYSTEM_GLOBAL_KEYS) {
      expect(plainBook.find(e => e.key === key)?.value, key).toBe(0);
      expect(plainBook.find(e => e.key === key)?.missing, key).toBeUndefined();
    }
  });

  it('uses the last production day for POST_WEEKS and spans prep → production → post for TOTAL_WEEKS', () => {
    const project = makeBlankProject('Calendar span');
    const calendar = project.calendarVersions[0];
    calendar.prepStart = '2026-08-01';
    calendar.productionStart = '2026-08-08';
    calendar.postEnd = '2026-08-22';
    const rows = project.versions[0].rows;
    rows.push({ id: 'db2', type: 'DAYBREAK', containerId: 1, order: 1, daybreakCallTime: '08:00' });
    rows.push({ id: 'db3', type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '08:00' });
    const q = computeScheduleQuantities(project);
    expect(q.shootDays).toBe(2);
    expect(q.firstShootDate).toBe('2026-08-08');
    expect(q.lastShootDate).toBe('2026-08-09');
    const detailed = computeSystemGlobalsDetailed(project, q);
    expect(detailed.values).toEqual({
      SHOOT_DAYS: 2,
      PREP_DAYS: 7, // 08-01 → 08-08
      PREP_WEEKS: 1.4, // 7 / 5
      POST_WEEKS: 2.6, // last production day 08-09 → postEnd 08-22 = 13 days / 5
      TOTAL_WEEKS: 3, // prepStart 08-01 → postEnd 08-22 = 21 days / 7 (prep+production+post)
    });
    expect(detailed.missingDates).toEqual({});
  });

  it('keeps unset calendar dates at 0 while SHOOT_DAYS counts the schedule and TOTAL_WEEKS uses scheduled-day span', () => {
    const project = makeBlankProject('Dates unset');
    delete project.calendarVersions[0].productionStart;
    const rows = project.versions[0].rows;
    rows.push({ id: 'db2', type: 'DAYBREAK', containerId: 1, order: 1, daybreakCallTime: '08:00' });
    rows.push({ id: 'db3', type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '08:00' });
    rows.push({ id: 'db4', type: 'DAYBREAK', containerId: 1, order: 3, daybreakCallTime: '08:00' });
    const q = computeScheduleQuantities(project);
    expect(q.shootDays).toBe(3);
    const detailed = computeSystemGlobalsDetailed(project, q);
    expect(detailed.values.SHOOT_DAYS).toBe(3);
    expect(detailed.values.PREP_DAYS).toBe(0);
    expect(detailed.values.PREP_WEEKS).toBe(0);
    expect(detailed.values.POST_WEEKS).toBe(0);
    // No calendar boundaries → span uses the earliest/latest scheduled production
    // day (3 consecutive days → 2 elapsed days / 7 = 0.3).
    expect(detailed.values.TOTAL_WEEKS).toBe(0.3);
    expect(detailed.missingDates.PREP_DAYS).toBe(true);
    expect(detailed.missingDates.POST_WEEKS).toBe(true);
    expect(detailed.missingDates.TOTAL_WEEKS).toBeUndefined();
  });

  it('creates the same default markup for sheet and Library', () => {
    const markup = makeDefaultBudgetMarkup(3);
    expect(markup).toMatchObject({
      name: 'New Markup',
      kind: 'markup',
      calc: 'percent',
      percent: 10,
      appliesTo: { all: true },
      compound: false,
      sort: 3,
    });
  });
});
