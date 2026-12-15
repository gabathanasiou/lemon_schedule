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
import { SYSTEM_GLOBAL_KEYS } from '../budget/scheduleSync';
import { makeDefaultBudgetMarkup } from '../budget/model';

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
