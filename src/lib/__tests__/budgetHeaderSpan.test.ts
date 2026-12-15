import { describe, it, expect } from 'vitest';
import { glideColumnStoreKey, serializeGlideColumnStore, type GlideColumnSpec, type GlideColumnStore } from '@gabriel/ui-kit';
import { BUDGET_COLUMN_LAYOUT, glideColumnSpecsFromLayout } from '../budget/columnLayout';
import {
  BUDGET_HEADER_MEMBER_KEYS, resolveBudgetHeaderLayout, resolveCurrentBudgetHeaderLayout,
  resolveCurrentGlideVisibleKeys, resolveGlideVisibleKeys,
} from '../budget/headerSpan';

/**
 * Roadmap 407 / R3 review — band heading span stays correct under 402 column
 * reorder/hide: merged only while member columns are contiguous; otherwise the
 * first visible member paints the single heading cell (no duplicate headings
 * or info actions).
 */

const SPECS = glideColumnSpecsFromLayout(BUDGET_COLUMN_LAYOUT);
const ALL_KEYS = SPECS.map(spec => spec.key);
const BUDGET_GRID_KEYS = ALL_KEYS.filter(key => key !== 'disclosure' ? key : true);
const MEMBERS = [...BUDGET_HEADER_MEMBER_KEYS];

function customStoreRaw(order: string[], visible: string[], frozen: string[] = []): string {
  const store: GlideColumnStore = {
    version: 1,
    layout: { mode: 'custom', order, visible, frozen },
    activePresetId: null,
    presets: [],
  };
  return serializeGlideColumnStore(store);
}

describe('resolveBudgetHeaderLayout — merged vs single fallback', () => {
  it('merges the designed order across item → cur (responsive subset included)', () => {
    const full = resolveBudgetHeaderLayout({ gridKeys: ALL_KEYS, visibleKeys: ALL_KEYS });
    expect(full).toEqual({ mode: 'merged', span: [1, 6], headingKey: 'item' });

    // 1024/768 collapsed rail hides optional columns; members stay contiguous.
    const reduced = ['disclosure', 'item', 'qty', 'unit', 'rate', 'cur', 'total'];
    expect(resolveBudgetHeaderLayout({ gridKeys: reduced, visibleKeys: reduced }))
      .toEqual({ mode: 'merged', span: [1, 5], headingKey: 'item' });

    const coreOnly = ['disclosure', 'item', 'qty', 'unit', 'rate', 'total'];
    expect(resolveBudgetHeaderLayout({ gridKeys: coreOnly, visibleKeys: coreOnly }))
      .toEqual({ mode: 'merged', span: [1, 4], headingKey: 'item' });
  });

  it('falls back to a single heading when a non-member moves between members (Total between item and cur)', () => {
    const order = ['disclosure', 'item', 'total', 'qty', 'unit', 'rate', 'x', 'cur', 'fringes', 'groups'];
    const layout = resolveBudgetHeaderLayout({ gridKeys: ALL_KEYS, visibleKeys: order });
    expect(layout).toEqual({ mode: 'single', span: null, headingKey: 'item' });

    // Responsive subset (Cur visible, Mult/Fringes/Groups hidden) with Total moved after Rate.
    const reduced = ['disclosure', 'item', 'qty', 'unit', 'rate', 'cur', 'total'];
    const reducedOrder = ['disclosure', 'item', 'qty', 'unit', 'rate', 'total', 'cur'];
    expect(resolveBudgetHeaderLayout({ gridKeys: reduced, visibleKeys: reducedOrder }))
      .toEqual({ mode: 'single', span: null, headingKey: 'item' });
  });

  it('keeps members-only permutations merged and uses the FIRST visible member when split', () => {
    // Qty moved before item, but the member run is still contiguous: kit span
    // remap handles it and the merged span starts at qty.
    const qtyFirst = ['disclosure', 'qty', 'item', 'unit', 'rate', 'x', 'cur', 'total'];
    expect(resolveBudgetHeaderLayout({ gridKeys: ALL_KEYS, visibleKeys: qtyFirst }))
      .toEqual({ mode: 'merged', span: [1, 6], headingKey: 'qty' });

    // Qty first split by Total: single fallback paints the heading in qty.
    const qtyFirstSplit = ['disclosure', 'qty', 'total', 'item', 'unit', 'rate', 'x', 'cur'];
    expect(resolveBudgetHeaderLayout({ gridKeys: ALL_KEYS, visibleKeys: qtyFirstSplit }))
      .toEqual({ mode: 'single', span: null, headingKey: 'qty' });

    // Unit moved first, Fringes inside the member run splits it.
    const unitFirst = ['disclosure', 'unit', 'item', 'fringes', 'qty', 'rate', 'x', 'cur', 'total'];
    expect(resolveBudgetHeaderLayout({ gridKeys: ALL_KEYS, visibleKeys: unitFirst }))
      .toEqual({ mode: 'single', span: null, headingKey: 'unit' });
  });

  it('stays merged when a member is hidden by the personal layout, and none when all are hidden', () => {
    const hideUnit = ALL_KEYS.filter(key => key !== 'unit');
    expect(resolveBudgetHeaderLayout({ gridKeys: ALL_KEYS, visibleKeys: hideUnit }))
      .toEqual({ mode: 'merged', span: [1, 6], headingKey: 'item' });

    const hideItem = ALL_KEYS.filter(key => key !== 'item');
    expect(resolveBudgetHeaderLayout({ gridKeys: ALL_KEYS, visibleKeys: hideItem }))
      .toEqual({ mode: 'merged', span: [1, 6], headingKey: 'qty' });

    const onlyTotal = ['disclosure', 'total'];
    expect(resolveBudgetHeaderLayout({ gridKeys: ALL_KEYS, visibleKeys: onlyTotal }))
      .toEqual({ mode: 'none', span: null, headingKey: null });

    // 402-visible keys that are not in the responsive subset are ignored.
    expect(resolveBudgetHeaderLayout({
      gridKeys: ['disclosure', 'item', 'qty', 'total'],
      visibleKeys: ['disclosure', 'fringes', 'item', 'qty', 'total'],
    })).toEqual({ mode: 'merged', span: [1, 2], headingKey: 'item' });
  });
});

describe('402 visible-key resolution for the heading helper (pure/cache)', () => {
  it('defaults to All and resolves a custom order/visibility store', () => {
    expect(resolveGlideVisibleKeys(SPECS, null)).toEqual(ALL_KEYS);
    expect(resolveGlideVisibleKeys(SPECS, '{not json')).toEqual(ALL_KEYS);
    const order = ['disclosure', 'item', 'total', 'qty', 'unit', 'rate', 'x', 'cur', 'fringes', 'groups'];
    const visible = ['disclosure', 'item', 'total', 'qty', 'unit', 'rate', 'cur'];
    const raw = customStoreRaw(order, visible);
    expect(resolveGlideVisibleKeys(SPECS, raw)).toEqual(visible);
  });

  it('reads the current store key on demand and re-resolves when the layout changes', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => (data.has(key) ? data.get(key)! : null) };
    const key = glideColumnStoreKey({ userId: 'local', projectId: 'p1', gridKey: 'budget:detail:v1' });
    const gridKeys = ALL_KEYS;
    expect(resolveCurrentGlideVisibleKeys({ specs: SPECS, storageKey: key, storage })).toEqual(ALL_KEYS);
    expect(resolveCurrentBudgetHeaderLayout({ gridKeys, specs: SPECS, storageKey: key, storage }))
      .toEqual({ mode: 'merged', span: [1, 6], headingKey: 'item' });

    // Simulate the 402 View menu writing a reordered layout, then re-reading.
    const order = ['disclosure', 'item', 'total', 'qty', 'unit', 'rate', 'x', 'cur', 'fringes', 'groups'];
    const visible = ['disclosure', 'item', 'total', 'qty', 'unit', 'rate', 'x', 'cur'];
    data.set(key, customStoreRaw(order, visible));
    expect(resolveCurrentGlideVisibleKeys({ specs: SPECS, storageKey: key, storage })).toEqual(visible);
    expect(resolveCurrentBudgetHeaderLayout({ gridKeys, specs: SPECS, storageKey: key, storage }))
      .toEqual({ mode: 'single', span: null, headingKey: 'item' });

    // A different key/project stays on its own (empty → All) layout.
    const otherKey = glideColumnStoreKey({ userId: 'local', projectId: 'p2', gridKey: 'budget:detail:v1' });
    expect(resolveCurrentBudgetHeaderLayout({ gridKeys, specs: SPECS, storageKey: otherKey, storage }))
      .toEqual({ mode: 'merged', span: [1, 6], headingKey: 'item' });
  });

  it('tolerates storage failures and empty keys', () => {
    const throwing = { getItem: () => { throw new Error('denied'); } };
    expect(resolveCurrentGlideVisibleKeys({ specs: SPECS, storageKey: 'k', storage: throwing })).toEqual(ALL_KEYS);
    expect(resolveCurrentGlideVisibleKeys({ specs: SPECS, storageKey: '', storage: null })).toEqual(ALL_KEYS);
    expect(MEMBERS).toEqual(['item', 'qty', 'unit', 'rate', 'x', 'cur']);
  });
});
