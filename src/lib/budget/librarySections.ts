/**
 * Budget Library section navigation (roadmap 410) — pure metadata and
 * resolution helpers shared by the nav component and unit tests. The selected
 * section is a per-user, device-local preference (never project state).
 */
export const BUDGET_LIBRARY_SECTIONS = [
  { id: 'general', label: 'General' },
  { id: 'overtime', label: 'Overtime' },
  { id: 'fringes', label: 'Fringes' },
  { id: 'groups', label: 'Groups' },
  { id: 'globals', label: 'Globals' },
  { id: 'units', label: 'Units' },
  { id: 'currencies', label: 'Currencies' },
  { id: 'markups', label: 'Markups' },
] as const;

export type BudgetLibrarySectionId = (typeof BUDGET_LIBRARY_SECTIONS)[number]['id'];

export const DEFAULT_BUDGET_LIBRARY_SECTION: BudgetLibrarySectionId = 'general';

/** Per-user pref key (localStorage), matching the other budget device prefs. */
export const BUDGET_LIBRARY_SECTION_STORAGE_KEY = 'lemon_schedule_budget_library_section';

export function isBudgetLibrarySection(value: unknown): value is BudgetLibrarySectionId {
  return typeof value === 'string' && BUDGET_LIBRARY_SECTIONS.some(section => section.id === value);
}

/** Stored value wins when it is a current section; missing/stale falls back. */
export function resolveBudgetLibrarySection(stored: string | null | undefined): BudgetLibrarySectionId {
  const value = typeof stored === 'string' ? stored.trim() : '';
  return isBudgetLibrarySection(value) ? value : DEFAULT_BUDGET_LIBRARY_SECTION;
}

export function budgetLibrarySectionIndex(id: BudgetLibrarySectionId): number {
  return BUDGET_LIBRARY_SECTIONS.findIndex(section => section.id === id);
}

/** Roving-tab keyboard map (both orientations): arrows wrap, Home/End jump. */
export function budgetLibrarySectionForKey(
  current: BudgetLibrarySectionId,
  key: string,
): BudgetLibrarySectionId | null {
  const count = BUDGET_LIBRARY_SECTIONS.length;
  const index = Math.max(0, budgetLibrarySectionIndex(current));
  switch (key) {
    case 'ArrowDown':
    case 'ArrowRight':
      return BUDGET_LIBRARY_SECTIONS[(index + 1) % count].id;
    case 'ArrowUp':
    case 'ArrowLeft':
      return BUDGET_LIBRARY_SECTIONS[(index - 1 + count) % count].id;
    case 'Home':
      return BUDGET_LIBRARY_SECTIONS[0].id;
    case 'End':
      return BUDGET_LIBRARY_SECTIONS[count - 1].id;
    default:
      return null;
  }
}
