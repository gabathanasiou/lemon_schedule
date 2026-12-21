import { describe, it, expect } from 'vitest';
import {
  buildFormulaFieldPreview, buildFormulaFieldSuggestionResult, caretInsideUnitArgument,
  columnDefaultProperty, formulaFieldBaseOwners, formulaFieldDecorations,
  formulaFragmentAtCaret, planFormulaEntryInsert, serializeFormulaFieldDraft,
  type FormulaFieldSuggestionConfig,
} from '../formulaFieldEditor';
import {
  computeFormulaInlineGeometry, INLINE_MAX_WIDTH, INLINE_MIN_WIDTH,
} from '../formulaFieldInline';
import type { FormulaBookEntry } from '../../../lib/budget/formulaBook';
import type { FormulaLineRefsContext } from '../../../lib/budget/formulaLinePicker';

const targets: FormulaLineRefsContext['targets'] = [
  {
    id: 'dp-id', description: 'Director of Photography', accountNumber: '2101',
    accountName: 'Camera', qty: 20, rate: 500, mult: 1.5, total: 15000,
  },
  {
    id: 'cam-id', description: 'Camera', accountNumber: '2102',
    accountName: 'Camera', qty: 8, rate: 250, mult: 2,
  },
];
const labels = { 'dp-id': 'Director of Photography', 'cam-id': 'Camera' };
const lineRefs: FormulaLineRefsContext = { field: 'qty', targets, labels };
const knownLineIds = new Set(['dp-id', 'cam-id']);

const entries: FormulaBookEntry[] = [
  { key: 'SHOOT_DAYS', kind: 'system', label: 'Shoot days', detail: 'Shooting days', insert: 'SHOOT_DAYS', value: 1 },
  { key: 'PREP_DAYS', kind: 'system', label: 'Prep days', detail: 'Prep days', insert: 'PREP_DAYS', value: 2 },
  { key: 'RENTAL', kind: 'project', label: 'RENTAL', detail: 'Rental days', insert: 'RENTAL', value: 7 },
  { key: 'ROUND', kind: 'function', label: 'ROUND', detail: 'Round a number', insert: 'ROUND(' },
  {
    key: 'UNIT:Day', kind: 'unit', label: 'Day', detail: '8 h per Day', insert: 'Day',
    unitType: 'time', unitHoursValid: true, example: 'HOURS(Day)',
  },
  {
    key: 'UNIT:Flat', kind: 'unit', label: 'Flat', detail: 'flat', insert: 'Flat',
    unitType: 'flat', unitHoursValid: false,
  },
];

function suggestionConfig(overrides: Partial<FormulaFieldSuggestionConfig> = {}): FormulaFieldSuggestionConfig {
  const bindings = overrides.bindings ?? {};
  const pendingBase = null;
  return {
    entries,
    lineRefsActive: true,
    lineRefs,
    labels,
    bindings,
    baseOwners: formulaFieldBaseOwners(bindings, pendingBase, knownLineIds),
    columnProperty: 'Qty',
    absoluteMathMode: false,
    ...overrides,
  };
}

describe('formulaFieldEditor: serialization/preview', () => {
  it('serializes bound display tokens and trailing typed refs canonically', () => {
    const bindings = { '@Director of Photography.Qty': 'dp-id' };
    const bound = serializeFormulaFieldDraft('@Director of Photography.Qty + 2', '', {
      lineRefsActive: true, lineRefs, lineRefLabels: labels, knownLineIds,
      bindings, pendingBase: null, unitsActive: false,
    });
    expect(bound.serializationError).toBeNull();
    expect(bound.serializedExpression).toBe('@dp-id.Qty + 2');
    expect(bound.canonicalDraft).toBe('@dp-id.Qty + 2');

    const typed = serializeFormulaFieldDraft('@camera.qty + 1', '', {
      lineRefsActive: true, lineRefs, lineRefLabels: labels, knownLineIds,
      bindings: {}, pendingBase: null, unitsActive: false,
    });
    expect(typed.typedResolution?.display).toBe('@Camera.Qty + 1');
    expect(typed.serializedExpression).toBe('@cam-id.Qty + 1');
    expect(typed.errorResult).toBeNull();
  });

  it('maps incomplete/unknown line tokens to preview errors and complete-property prompts', () => {
    const incomplete = serializeFormulaFieldDraft('@Director of Photography.', '', {
      lineRefsActive: true, lineRefs, lineRefLabels: labels, knownLineIds,
      bindings: { '@Director of Photography.Qty': 'dp-id' }, pendingBase: null, unitsActive: false,
    });
    expect(incomplete.serializedExpression).toBeNull();
    expect(incomplete.serializationError).toMatch(/Choose a property/);
    expect(incomplete.errorResult).toBe('Choose a property');

    const unknown = serializeFormulaFieldDraft('@Nope.Qty', '', {
      lineRefsActive: true, lineRefs, lineRefLabels: labels, knownLineIds,
      bindings: {}, pendingBase: null, unitsActive: false,
    });
    expect(unknown.serializedExpression).toBeNull();
    expect(unknown.errorResult).toBe('#REF!');
    expect(unknown.serializationError).toMatch(/Unknown|edited line reference/i);
  });

  it('builds kit previews: errors win, relative hides detail, equations stay with the host', () => {
    const errorSer = serializeFormulaFieldDraft('@Nope.Qty', 'OLD', {
      lineRefsActive: true, lineRefs, lineRefLabels: labels, knownLineIds,
      bindings: {}, pendingBase: null, unitsActive: false,
    });
    expect(buildFormulaFieldPreview(errorSer, () => ({ result: 'ignored' }), null)).toEqual({
      result: '#REF!',
      error: errorSer.serializationError,
    });

    const okSer = serializeFormulaFieldDraft('1 + 2', '1 + 2', {
      lineRefsActive: false, knownLineIds, bindings: {}, pendingBase: null, unitsActive: false,
    });
    const host = () => ({
      result: '3', detail: 'SHOOT_DAYS = 1', equation: { left: '3', right: '', result: '3' },
    });
    expect(buildFormulaFieldPreview(okSer, host, null)).toEqual({ result: '3', detail: 'SHOOT_DAYS = 1' });
    expect(buildFormulaFieldPreview(okSer, host, '+')).toEqual({ result: '3' });
  });
});

describe('formulaFieldEditor: highlights/decorations', () => {
  it('maps canonical reference colours onto display token decorations', () => {
    const bindings = { '@Director of Photography.Rate': 'dp-id' };
    const decorations = formulaFieldDecorations(
      '@Director of Photography.Rate * 2',
      formulaFieldBaseOwners(bindings, null, knownLineIds),
      [{ lineId: 'dp-id', property: 'Rate', color: '#fff', backgroundColor: '#000' }],
    );
    expect(decorations).toEqual([{
      start: 0, end: '@Director of Photography.Rate'.length,
      id: 'dp-id', color: '#fff', backgroundColor: '#000',
    }]);
  });

  it('infers base owners from bindings, pending stage-1 bases and known line ids', () => {
    const owners = formulaFieldBaseOwners(
      { '@Director of Photography.Qty': 'dp-id' },
      { base: '@B Cam', lineId: 'cam-id' },
      knownLineIds,
    );
    expect(owners['@Director of Photography']).toBe('dp-id');
    expect(owners['@B Cam']).toBe('cam-id');
    expect(owners['@cam-id']).toBe('cam-id');
  });
});

describe('formulaFieldEditor: entry planning and unit eligibility', () => {
  it('wraps time units in HOURS() outside unit arguments and inserts bare inside', () => {
    const unit = entries[4];
    expect(planFormulaEntryInsert(unit, '2 * ', 4, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({ ok: true, kind: 'entry', insert: 'HOURS(Day)' });
    expect(planFormulaEntryInsert(unit, 'HOURS(', 6, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({ ok: true, kind: 'entry', insert: 'Day' });
    expect(planFormulaEntryInsert(unit, 'CONVERT(qty, ', 13, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({ ok: true, kind: 'entry', insert: 'Day' });
    expect(planFormulaEntryInsert(unit, 'CONVERT(qty, Day, ', 18, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({ ok: true, kind: 'entry', insert: 'Day' });
    expect(planFormulaEntryInsert(unit, 'CONVERT(qty, Day, Day)', 18, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({ ok: true, kind: 'entry', insert: 'Day' });
    expect(planFormulaEntryInsert(unit, 'CONVERT(qty, Day, Day) + ', 26, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({ ok: true, kind: 'entry', insert: 'HOURS(Day)' });
    expect(planFormulaEntryInsert(entries[5], '1 + ', 4, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({ ok: false });
  });

  it('stages a line pick as @Label. replacing the active @ query', () => {
    expect(planFormulaEntryInsert(entries[0], '1 + ', 4, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({ ok: true, kind: 'entry', insert: 'SHOOT_DAYS' });
    const lineEntry: FormulaBookEntry = {
      key: 'Director of Photography', kind: 'line', label: 'Director of Photography',
      detail: 'Qty 20', insert: '@Director of Photography.', lineId: 'dp-id',
    };
    expect(planFormulaEntryInsert(lineEntry, '@Dir', 4, { lineRefsActive: true, lineRefs, lineRefLabels: labels, bindings: {} }))
      .toEqual({
        ok: true, kind: 'line', lineId: 'dp-id', base: '@Director of Photography',
        insert: '@Director of Photography.', replaceRange: { start: 0, end: 4 },
      });
  });

  it('detects unit-argument caret positions', () => {
    expect(caretInsideUnitArgument('HOURS(')).toBe(true);
    expect(caretInsideUnitArgument('HOURS(Day) + ')).toBe(false);
    expect(caretInsideUnitArgument('CONVERT(1, ')).toBe(true);
    expect(caretInsideUnitArgument('CONVERT(1, Day, ')).toBe(true);
    expect(caretInsideUnitArgument('CONVERT(1, Day, Day)')).toBe(false);
    expect(caretInsideUnitArgument('ROUND(')).toBe(false);
    expect(caretInsideUnitArgument('HOURS(ROUND(')).toBe(false);
  });

  it('defaults columns to Qty/Rate/Mult and reads caret fragments', () => {
    expect(columnDefaultProperty('qty')).toBe('Qty');
    expect(columnDefaultProperty('rate')).toBe('Rate');
    expect(columnDefaultProperty('x')).toBe('Mult');
    expect(formulaFragmentAtCaret('1 + SHOOT', 9)).toEqual({ start: 4, end: 9, text: 'SHOOT' });
    expect(formulaFragmentAtCaret('12 * ', 5)).toEqual({ start: 5, end: 5, text: '' });
  });
});

describe('formulaFieldEditor: suggestion model', () => {
  it('opens browse-all groups on an empty draft with line actions and account groups', () => {
    const result = buildFormulaFieldSuggestionResult(
      { draft: '', caret: 0, fragmentText: '' }, suggestionConfig(),
    );
    expect(result).not.toBeNull();
    expect(result!.key).toBe('browse:all');
    expect(result!.browseAll).toBe(false);
    expect(result!.browseExpanded).toBe(true);
    expect(result!.expandableGroups).toBe(false);
    expect(result!.groups?.map(group => group.key)).toEqual(['system', 'project', 'line', 'function']);
    expect(result!.items.filter(item => item.kind === 'line-action').map(item => item.label)).toEqual([
      '@ Reference a line…', 'Another line’s Qty…',
    ]);
    const action = result!.items.find(item => item.kind === 'line-action')!;
    expect(action).toMatchObject({ insert: '@', payload: { kind: 'lineAction' } });
  });

  it('filters typed queries prefix-first and suppresses a complete symbol', () => {
    const result = buildFormulaFieldSuggestionResult(
      { draft: 'SH', caret: 2, fragmentText: 'SH' }, suggestionConfig(),
    );
    expect(result!.items.map(item => item.id)).toEqual(['system:SHOOT_DAYS']);
    expect(result!.items[0]).toMatchObject({ label: 'SHOOT_DAYS', insert: 'SHOOT_DAYS', detail: '= 1' });
    expect(result!.key).toBe('filter:typed');

    expect(buildFormulaFieldSuggestionResult(
      { draft: 'SHOOT_DAYS', caret: 10, fragmentText: 'SHOOT_DAYS' }, suggestionConfig(),
    )).toBeNull();
    expect(buildFormulaFieldSuggestionResult(
      { draft: '12', caret: 2, fragmentText: '' }, suggestionConfig(),
    )).toBeNull();
  });

  it('shows the property picker after `.` with the column property selected', () => {
    const config = suggestionConfig({
      bindings: { '@Director of Photography.Qty': 'dp-id' },
      columnProperty: 'Rate',
    });
    const draft = '@Director of Photography.';
    const result = buildFormulaFieldSuggestionResult(
      { draft, caret: draft.length, fragmentText: '' }, config,
    );
    expect(result).not.toBeNull();
    expect(result!.browseAll).toBe(true);
    expect(result!.highlightOnOpen).toBe(true);
    expect(result!.selectedId).toBe('property:Rate');
    expect(result!.items.map(item => item.label)).toEqual(['Qty', 'Rate', 'Mult', 'Total']);
    expect(result!.items[1]).toMatchObject({
      detail: '= 500', insert: '.Rate',
      replaceRange: { start: draft.length - 1, end: draft.length },
      payload: { kind: 'property', property: 'Rate', base: '@Director of Photography', lineId: 'dp-id' },
    });
  });

  it('lists line targets for an @ query without line actions and expands accounts', () => {
    const result = buildFormulaFieldSuggestionResult(
      { draft: '@Dir', caret: 4, fragmentText: '' }, suggestionConfig(),
    );
    expect(result!.key).toBe('line:typed');
    expect(result!.expandableGroups).toBe(true);
    expect(result!.browseExpanded).toBe(false);
    expect(result!.groups?.map(group => group.key)).toEqual(['line-account:2101 · Camera']);
    expect(result!.items.map(item => item.label)).toEqual(['Director of Photography']);
    expect(result!.items[0]).toMatchObject({
      label: 'Director of Photography', detail: 'Qty 20',
      insert: '@Director of Photography.', replaceRange: { start: 0, end: 4 },
      payload: { kind: 'line', lineId: 'dp-id', base: '@Director of Photography' },
    });
    expect(result!.panelWidth).toMatch(/^min\(\d+px, calc\(100vw - 16px\)\)$/);
  });

  it('suppresses suggestions in absolute math until an identifier or @ appears', () => {
    expect(buildFormulaFieldSuggestionResult(
      { draft: '+2', caret: 2, fragmentText: '' }, suggestionConfig({ absoluteMathMode: true }),
    )).toBeNull();
    expect(buildFormulaFieldSuggestionResult(
      { draft: '@Dir', caret: 4, fragmentText: '' }, suggestionConfig({ absoluteMathMode: true }),
    )).not.toBeNull();
  });
});

describe('formulaFieldInline: overlay geometry', () => {
  it('starts at the cell width/240 floor, grows with text and clamps to 600', () => {
    const base = {
      cell: { left: 100, top: 100, width: 80, height: 26, viewportWidth: 1200, viewportHeight: 800 },
      viewportWidth: 1200, viewportHeight: 800,
      compactLeadingPx: 0, compactInputTextPx: 0,
      relativeOperator: false, absoluteMathMode: false, absolutePlaceholderWidth: 0, boxHeight: null,
    };
    const short = computeFormulaInlineGeometry({ ...base, textPx: 40 });
    expect(short.width).toBe(INLINE_MIN_WIDTH);
    expect(short.wrap).toBe(false);
    expect(short.left).toBe(100);
    expect(short.top).toBe(100);

    const medium = computeFormulaInlineGeometry({ ...base, textPx: 300 });
    expect(medium.width).toBe(352); // 300 + reserved 50 + 2
    const wider = computeFormulaInlineGeometry({ ...base, textPx: 260 });
    expect(wider.width).toBe(312);

    const long = computeFormulaInlineGeometry({ ...base, textPx: 800 });
    expect(long.width).toBe(INLINE_MAX_WIDTH);
    expect(long.wrap).toBe(true);
    // Viewport-clamped horizontally and vertically.
    const nearEdge = computeFormulaInlineGeometry({
      ...base, textPx: 800,
      cell: { ...base.cell, left: 1000, top: 790, width: 80, height: 26 },
    });
    expect(nearEdge.left).toBe(1200 - 8 - INLINE_MAX_WIDTH);
    expect(nearEdge.top).toBe(800 - 8 - 26);
  });

  it('sizes compact math from leading + input text and honors the 72px / placeholder floor', () => {
    const geom = computeFormulaInlineGeometry({
      cell: { left: 10, top: 10, width: 60, height: 24, viewportWidth: 800, viewportHeight: 600 },
      viewportWidth: 800, viewportHeight: 600,
      textPx: 30, compactLeadingPx: 40, compactInputTextPx: 50,
      relativeOperator: true, absoluteMathMode: false, absolutePlaceholderWidth: 0, boxHeight: null,
    });
    expect(geom.compactMath).toBe(true);
    expect(geom.width).toBeGreaterThanOrEqual(72);
    expect(geom.width).toBeGreaterThanOrEqual(8 + 40 + 4 + 50 + 4 + 28);
    expect(geom.wrap).toBe(false);

    const absolute = computeFormulaInlineGeometry({
      cell: null,
      viewportWidth: 800, viewportHeight: 600,
      textPx: 10, compactLeadingPx: 40, compactInputTextPx: 10,
      relativeOperator: false, absoluteMathMode: true, absolutePlaceholderWidth: 160, boxHeight: 34,
    });
    expect(absolute.width).toBeGreaterThanOrEqual(160);
    expect(absolute.height).toBe(34);
    expect(absolute.left).toBe(8);
    expect(absolute.top).toBe(8);
  });
});
