import {
  defaultGlideColumnLayout, emptyGlideColumnStore, parseGlideColumnStore, resolveGlideColumns,
  type GlideColumnSpec,
} from '@gabriel/ui-kit';

/**
 * Roadmap 407 / R3 review — Budget sheet band-heading span resolution under
 * the 402 personal column layout.
 *
 * The Budget sheet renders category/account headings as one merged cell across
 * the member columns (item, qty, unit, rate, x, cur) when they are contiguous
 * in the current visible order. `InlineGlideTable`'s `remapGlideSpan` returns
 * undefined once a non-member (e.g. Total) is moved between members or a
 * member no longer forms a contiguous run; in that case the host must fall
 * back to painting the heading + info lane in ONE cell (the first visible
 * member in the resolved order) and blank structural cells in the rest —
 * never six duplicate heading cells with six action lanes.
 *
 * This module owns that decision as pure helpers so it is unit-testable and
 * the grid's `getCellContent` can read the CURRENT 402 layout on demand (the
 * grid re-renders from inside `InlineGlideTable` without re-rendering its
 * parent, so the resolved visible order is read from the same store key the
 * 402 hook writes, cached by raw JSON).
 */
export const BUDGET_HEADER_MEMBER_KEYS = ['item', 'qty', 'unit', 'rate', 'x', 'cur'] as const;
export const BUDGET_HEADER_MEMBER_SET: ReadonlySet<string> = new Set(BUDGET_HEADER_MEMBER_KEYS);

export interface BudgetHeaderLayout {
  /** `merged` = every member cell reports the same span (normal order).
   *  `single` = span cannot stay contiguous — render the heading + action lane
   *  only in `headingKey`, blank structural cells in the other member columns.
   *  `none` = no member column is visible. */
  mode: 'merged' | 'single' | 'none';
  /** Span in the grid's OWN responsive-column index space when merged. */
  span: readonly [number, number] | null;
  /** First visible member column in the resolved (402) personal order. */
  headingKey: string | null;
}

export interface BudgetHeaderLayoutInput {
  /** The responsive column keys handed to `InlineGlideTable` (its
   *  `originalColumnKeys` for span remapping). */
  gridKeys: readonly string[];
  /** The 402 resolved visible keys in personal order. */
  visibleKeys: readonly string[];
}

/** Pure decision: merged span vs single heading cell vs no member visible. */
export function resolveBudgetHeaderLayout({
  gridKeys, visibleKeys,
}: BudgetHeaderLayoutInput): BudgetHeaderLayout {
  const gridSet = new Set(gridKeys);
  const effectiveVisible = visibleKeys.filter(key => gridSet.has(key));
  const headingKey = effectiveVisible.find(key => BUDGET_HEADER_MEMBER_SET.has(key)) ?? null;
  if (!headingKey) return { mode: 'none', span: null, headingKey: null };

  let first = -1;
  let last = -1;
  for (let i = 0; i < gridKeys.length; i++) {
    if (!BUDGET_HEADER_MEMBER_SET.has(gridKeys[i])) continue;
    if (first < 0) first = i;
    last = i;
  }
  if (first < 0) return { mode: 'none', span: null, headingKey: null };

  // The base responsive order must have only member keys between the first
  // and last member (true for the designed sheet; guards any future column).
  const spanKeys = gridKeys.slice(first, last + 1);
  const baseContiguous = spanKeys.every(key => BUDGET_HEADER_MEMBER_SET.has(key));

  // Mirrors kit `remapGlideSpan`: the member keys must occupy a contiguous
  // run in the resolved visible order with no non-member column between them.
  const positions: number[] = [];
  effectiveVisible.forEach((key, index) => {
    if (BUDGET_HEADER_MEMBER_SET.has(key)) positions.push(index);
  });
  let merged = false;
  if (baseContiguous && positions.length > 0) {
    const start = positions[0];
    const end = positions[positions.length - 1];
    merged = end - start + 1 === positions.length
      && effectiveVisible.slice(start, end + 1).every(key => BUDGET_HEADER_MEMBER_SET.has(key));
  }
  return merged
    ? { mode: 'merged', span: [first, last] as const, headingKey }
    : { mode: 'single', span: null, headingKey };
}

/** Resolve the 402 layout store JSON to the visible column keys in personal
 *  order (default All when no store/layout exists; malformed JSON falls back
 *  safely to All, matching `readGlideColumnViewStore`). */
export function resolveGlideVisibleKeys(
  specs: readonly GlideColumnSpec[],
  rawStore: string | null | undefined,
): string[] {
  let store = emptyGlideColumnStore();
  if (rawStore) {
    try {
      store = parseGlideColumnStore(rawStore);
    } catch {
      store = emptyGlideColumnStore();
    }
  }
  const baseLayout = store.layout ?? defaultGlideColumnLayout(specs);
  return resolveGlideColumns(specs, baseLayout).visibleKeys;
}

export interface CurrentHeaderLayoutInput {
  gridKeys: readonly string[];
  specs: readonly GlideColumnSpec[];
  storageKey: string;
  /** Injectable localStorage-compatible storage (tests). */
  storage?: { getItem(key: string): string | null } | null;
}

interface VisibleKeysCache {
  storageKey: string;
  raw: string | null;
  specsRef: readonly GlideColumnSpec[];
  keys: string[];
}

let visibleCache: VisibleKeysCache | null = null;

function readRaw(storageKey: string, storage: CurrentHeaderLayoutInput['storage']): string | null {
  if (!storageKey) return null;
  try {
    const target = storage === undefined
      ? (typeof localStorage !== 'undefined' ? localStorage : null)
      : storage;
    return target ? target.getItem(storageKey) : null;
  } catch {
    return null;
  }
}

/** Resolve the CURRENT visible order for a grid's 402 store key. Reads only
 *  the raw string each call; re-parses when the serialized layout changes. */
export function resolveCurrentGlideVisibleKeys({
  specs, storageKey, storage,
}: Omit<CurrentHeaderLayoutInput, 'gridKeys'>): string[] {
  if (!storageKey) return specs.map(spec => spec.key);
  const raw = readRaw(storageKey, storage);
  if (visibleCache
    && visibleCache.storageKey === storageKey
    && visibleCache.raw === raw
    && visibleCache.specsRef === specs) {
    return visibleCache.keys;
  }
  const keys = resolveGlideVisibleKeys(specs, raw);
  visibleCache = { storageKey, raw, specsRef: specs, keys };
  return keys;
}

export function resolveCurrentBudgetHeaderLayout(input: CurrentHeaderLayoutInput): BudgetHeaderLayout {
  return resolveBudgetHeaderLayout({
    gridKeys: input.gridKeys,
    visibleKeys: resolveCurrentGlideVisibleKeys(input),
  });
}
