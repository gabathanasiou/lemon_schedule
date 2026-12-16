import type { BudgetGlobal } from '../../types';
import {
  parseLibraryDecimal,
  type LibraryCommitResult,
} from './libraryInputs';

/**
 * Budget V1 package B — optional producer assumptions offered as a one-click
 * starter set in Library → Globals. Nothing is written until the producer
 * confirms the selected entries; existing symbols are skipped (never
 * overwritten) and the host commits all additions in one undo entry.
 */
export type StarterGlobalGroup = 'People per day' | 'Meals & overtime';

export interface StarterGlobalDefinition {
  /** Stable UI key; never stored in the budget. */
  key: string;
  symbol: string;
  description: string;
  /** Neutral starting value; the producer edits it before adding. */
  defaultValue: number;
  group: StarterGlobalGroup;
}

export const STARTER_GLOBALS: readonly StarterGlobalDefinition[] = [
  { key: 'crew', symbol: 'CREW', description: 'Estimated core crew per day (excludes additional dailies).', defaultValue: 0, group: 'People per day' },
  { key: 'dailies', symbol: 'DAILIES', description: 'Estimated additional dailies per day.', defaultValue: 0, group: 'People per day' },
  { key: 'cast', symbol: 'CAST', description: 'Estimated cast per day.', defaultValue: 0, group: 'People per day' },
  { key: 'extras', symbol: 'EXTRAS', description: 'Estimated extras per day.', defaultValue: 0, group: 'People per day' },
  { key: 'guests', symbol: 'GUESTS', description: 'Estimated guests per day.', defaultValue: 0, group: 'People per day' },
  { key: 'mealsPerDay', symbol: 'MEALS_PER_DAY', description: 'Estimated meals per person per day.', defaultValue: 0, group: 'Meals & overtime' },
  { key: 'perDiem', symbol: 'PER_DIEM', description: 'Allowance per eligible person-day.', defaultValue: 0, group: 'Meals & overtime' },
  { key: 'otMult', symbol: 'OT_MULT', description: 'Estimated overtime multiplier (no contractual default).', defaultValue: 0, group: 'Meals & overtime' },
];

export function starterGlobalDefinition(key: string): StarterGlobalDefinition | undefined {
  return STARTER_GLOBALS.find(definition => definition.key === key);
}

export function normalizeStarterSymbol(symbol: string): string {
  return String(symbol ?? '').trim().toUpperCase();
}

export interface StarterGlobalPlanItem {
  definition: StarterGlobalDefinition;
  exists: boolean;
  existing?: BudgetGlobal;
}

/** Preview every starter definition against the existing project globals.
 *  Existing symbols are matched case-insensitively and never offered for add. */
export function planStarterGlobals(existing: readonly BudgetGlobal[]): StarterGlobalPlanItem[] {
  const bySymbol = new Map<string, BudgetGlobal>();
  for (const global of existing) {
    const key = normalizeStarterSymbol(global.symbol);
    if (key && !bySymbol.has(key)) bySymbol.set(key, global);
  }
  return STARTER_GLOBALS.map(definition => {
    const existingGlobal = bySymbol.get(normalizeStarterSymbol(definition.symbol));
    return {
      definition,
      exists: !!existingGlobal,
      ...(existingGlobal ? { existing: existingGlobal } : {}),
    };
  });
}

export function parseStarterGlobalValue(raw: string):
  | { ok: true; value: number }
  | { ok: false; error: string } {
  const parsed = parseLibraryDecimal(raw, { blank: 'zero', min: 'nonNegative' });
  if (!parsed.ok) return parsed;
  return { ok: true, value: parsed.value ?? 0 };
}

export interface StarterGlobalSelection {
  key: string;
  value: number;
}

export interface StarterGlobalCommitValue {
  additions: BudgetGlobal[];
  skipped: StarterGlobalDefinition[];
}

/**
 * Build independent BudgetGlobal entries for the chosen starter definitions.
 * Existing symbols (and duplicates within the selection) are skipped rather
 * than overwritten; invalid values reject the whole operation (no partial add).
 */
export function buildStarterGlobalAdditions(
  existing: readonly BudgetGlobal[],
  selections: readonly StarterGlobalSelection[],
  createId: () => string,
): LibraryCommitResult<StarterGlobalCommitValue> {
  const seen = new Set<string>();
  for (const global of existing) {
    const key = normalizeStarterSymbol(global.symbol);
    if (key) seen.add(key);
  }
  const valid: Array<{ definition: StarterGlobalDefinition; value: number }> = [];
  for (const selection of selections) {
    const definition = STARTER_GLOBALS.find(item => item.key === selection.key);
    if (!definition) continue;
    const value = selection.value;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      return {
        ok: false,
        error: `Value for ${definition.symbol} must be a finite number 0 or greater.`,
      };
    }
    valid.push({ definition, value });
  }
  const additions: BudgetGlobal[] = [];
  const skipped: StarterGlobalDefinition[] = [];
  for (const { definition, value } of valid) {
    const symbol = normalizeStarterSymbol(definition.symbol);
    if (seen.has(symbol)) {
      skipped.push(definition);
      continue;
    }
    additions.push({
      id: createId(),
      symbol,
      description: definition.description,
      value,
    });
    seen.add(symbol);
  }
  return { ok: true, value: { additions, skipped } };
}
