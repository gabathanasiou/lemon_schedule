import { describe, it, expect } from 'vitest';
import { isSeededNoop, seededTextCell, textCell, infoGlyphCell, disclosureGlyphCell, planGlideClear, planGlideCut, buildCopyText, buildCutPlan, multiActionFieldCell, isMultiActionFieldCell, multiActionFieldCellText, clearMultiActionFieldCell, wrapMultiActionFieldActivation } from '../glideCells';
import { escapeTableCopyField } from '../tableCopy';
import { resolveGlideCellRole, isGlideCellEditable, stampGlideCellRole, isGlideCellHovered, DEFAULT_GLIDE_HOVER_MODE } from '../glideRoles';
import { applyGlideHoverMode, createGlideTheme, createDayTimesTheme } from '../glideTheme';
import { glideHoverDamageCells, glideHoverResetCells } from '../glideHover';

/**
 * Roadmap 141 — resolved-value cells seed the editor with the displayed value
 * (fully selected) and must not pin an override when committed unchanged.
 */
describe('glideCells — seeded resolved cells', () => {
  it('ignores a commit that only restates the seed (override, default expr, or resolved time)', () => {
    expect(isSeededNoop('', '07:30', '07:30')).toBe(true);
    expect(isSeededNoop('', '07:30', ' 07:30 ')).toBe(true);
    expect(isSeededNoop('', '07:30', '')).toBe(true);
    expect(isSeededNoop('', '', '')).toBe(true);
    expect(isSeededNoop('', '-1h', '-1h')).toBe(true);
    expect(isSeededNoop('', '-1h', '')).toBe(true);
    expect(isSeededNoop('-30m', '', '-30m')).toBe(true);
  });

  it('keeps real edits and clearing a stored override', () => {
    expect(isSeededNoop('', '07:30', '07:00')).toBe(false);
    expect(isSeededNoop('', '', '07:00')).toBe(false);
    expect(isSeededNoop('', '-1h', '-30m')).toBe(false);
    expect(isSeededNoop('-30m', '', '')).toBe(false);
    expect(isSeededNoop('-30m', '', '-45m')).toBe(false);
  });

  it('puts the edit seed in data and selects it, while displayData stays resolved', () => {
    const cell = seededTextCell('07:30', { displayData: '07:30' }) as any;
    expect(cell.data).toBe('07:30');
    expect(cell.displayData).toBe('07:30');
    expect(cell.selectionRange).toEqual([0, 5]);
  });

  it('leaves an empty cell unselected', () => {
    const cell = seededTextCell('') as any;
    expect(cell.data).toBe('');
    expect(cell.selectionRange).toBeUndefined();
  });
});


describe('shell clear/cut plans — locked grids write nothing (R3 #1)', () => {
  const rows = [{ key: 'r1', name: 'A', role: 'Cast', id: '7' }, { key: 'r2', name: 'B', role: 'Crew', id: '8' }];
  const columns = [
    { key: 'actions', label: '', width: 36, kind: 'text' },
    { key: 'name', label: 'Name', width: 100, kind: 'text' },
    { key: 'role', label: 'Role', width: 100, kind: 'category' },
    { key: 'id', label: 'ID', width: 60, kind: 'text', clearable: false },
  ];
  const range = { x: 0, y: 0, width: 4, height: 2 };

  it('a locked grid plans zero clear edits and an empty cut (no clipboard/commits)', () => {
    expect(planGlideClear(rows, columns, range, true)).toEqual([]);
    expect(planGlideCut(rows, columns, range, true)).toEqual({ text: '', committers: [] });
  });

  it('an unlocked grid plans clear/cut committers only for writable cells, skipping synthetic/category/non-clearable lanes', () => {
    const cells = planGlideClear(rows, columns, range, false);
    expect(cells).toEqual([
      { row: 0, colKey: 'name', colIndex: 1, rowKey: 'r1' },
      { row: 1, colKey: 'name', colIndex: 1, rowKey: 'r2' },
    ]);
    const cut = planGlideCut(rows, columns, range, false);
    expect(cut.text.split('\n')).toHaveLength(2);
    // Category (required) and clearable:false Board ID are copied but never cleared.
    expect(cut.committers.map(c => c.colKey)).toEqual(['name', 'name']);
    // The copied block still includes the non-clearable id column text.
    expect(cut.text.split('\n')[0].split('\t')).toEqual(['A', 'Cast', '7']);
    expect(buildCutPlan(rows, columns, range).committers.map(c => c.colKey)).toEqual(['name', 'role', 'id', 'name', 'role', 'id']);
  });
});

describe('selection copy escaping + quoted TSV round-trip (R4 #12)', () => {
  const columns = [
    { key: 'name', label: 'Name', width: 100 },
    { key: 'notes', label: 'Notes', width: 200 },
    { key: 'actions', label: '', width: 36 },
  ];

  it('escapes tabs, newlines and quotes in selection copy/cut text', () => {
    const rows = [{ name: 'GEORGE', notes: 'line one\nline two\twith tab', actions: '' }];
    const text = buildCopyText(rows, columns, { x: 0, y: 0, width: 3, height: 1 });
    expect(text).toBe(`GEORGE\t${escapeTableCopyField('line one\nline two\twith tab')}`);
    expect(text).toBe('GEORGE\t"line one\nline two\twith tab"');
    const cut = buildCutPlan(rows, columns, { x: 0, y: 0, width: 3, height: 1 });
    expect(cut.text).toBe(text);
  });

  it('leaves ordinary unquoted TSV byte-for-byte unchanged and skips synthetic columns', () => {
    const rows = [
      { name: '0012', notes: 'plain', actions: '' },
      { name: 'A "B"', notes: 'x', actions: '' },
    ];
    expect(buildCopyText(rows, columns, { x: 0, y: 0, width: 3, height: 2 }))
      .toBe('0012\tplain\n"A ""B"""\tx');
  });
});

describe('glideRoles / theme — shared roles, hover policy and header contrast', () => {
  it('tags semantic roles and derives editability from the shared rules', () => {
    const calculated = textCell('$1,200', { readonly: true, role: 'calculated' }) as any;
    expect(calculated.glideRole).toBe('calculated');
    expect(resolveGlideCellRole(calculated, { columnEditable: true })).toBe('calculated');
    expect(resolveGlideCellRole(calculated, { columnEditable: false, gridReadOnly: true })).toBe('calculated');
    const editable = textCell('1200') as any;
    expect(resolveGlideCellRole(editable, { columnEditable: true })).toBe('editable');
    expect(resolveGlideCellRole(editable, { columnEditable: true, gridReadOnly: true })).toBe('read-only');
    expect((infoGlyphCell({ label: 'Info' }) as any).glideRole).toBe('action');
    const disclosure = disclosureGlyphCell({ expanded: false, label: 'Expand 1000 Above the Line' }) as any;
    expect(disclosure.glideRole).toBe('action');
    // Hidden ARIA mirror for Custom cells reads copyData — expose the label.
    expect(disclosure.copyData).toBe('Expand 1000 Above the Line');
    expect((stampGlideCellRole(editable, { columnEditable: true }) as any).glideRole).toBe('editable');
    // R1 #5: explicit non-editable roles win before any writable check.
    const explicitReadOnly = textCell('locked', { role: 'read-only' }) as any;
    expect(resolveGlideCellRole(explicitReadOnly, { columnEditable: true })).toBe('read-only');
    expect(isGlideCellEditable(explicitReadOnly, { columnEditable: true })).toBe(false);
    // Formula/override cells are readonly cells in an editable column.
    const formulaRate = textCell('100', { readonly: true }) as any;
    expect(resolveGlideCellRole(formulaRate, { columnEditable: true })).toBe('read-only');
    expect(isGlideCellEditable(formulaRate, { columnEditable: true })).toBe(false);
  });

  it('defaults hover to cell and honours off/row opt-ins', () => {
    expect(DEFAULT_GLIDE_HOVER_MODE).toBe('cell');
    expect(isGlideCellHovered('row', [1, 2], 4, 2)).toBe(true);
    expect(isGlideCellHovered('cell', [1, 2], 4, 2)).toBe(false);
    expect(isGlideCellHovered('none', [1, 2], 1, 2)).toBe(false);
    expect(isGlideCellHovered(undefined, [1, 2], 1, 2)).toBe(true);
    expect(isGlideCellHovered(undefined, [1, 2], 1, 3)).toBe(false);
    expect((applyGlideHoverMode(createGlideTheme(12), 'none') as any).glideHoverMode).toBe('none');
    expect((applyGlideHoverMode(createGlideTheme(12), undefined) as any).glideHoverMode).toBe('cell');
  });

  it('computes hover damage for cell/row opt-ins and nothing for none', () => {
    expect(glideHoverDamageCells({ col: 1, row: 0 }, { col: 2, row: 0 }, 'cell', 4))
      .toEqual([[1, 0], [2, 0]]);
    expect(glideHoverDamageCells({ col: 1, row: 0 }, { col: 2, row: 1 }, 'row', 3))
      .toEqual(expect.arrayContaining([[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]]));
    expect(glideHoverDamageCells({ col: 1, row: 0 }, { col: 2, row: 1 }, 'none', 3)).toEqual([]);
    expect(glideHoverDamageCells({ col: 1, row: 0 }, null, 'cell', 3)).toEqual([[1, 0]]);
    // Layout-change reset damages only the previously hovered cell/row, clipped
    // to the new bounds — never a full rows × cols allocation.
    expect(glideHoverResetCells({ col: 1, row: 2 }, 'cell', 4, 3)).toEqual([[1, 2]]);
    expect(glideHoverResetCells({ col: 1, row: 2 }, 'cell', 2, 3)).toEqual([]);
    expect(glideHoverResetCells({ col: 1, row: 1 }, 'row', 4, 2)).toEqual([[0, 1], [1, 1]]);
    expect(glideHoverResetCells(null, 'cell', 10, 10)).toEqual([]);
  });

  it('supports wrapped description text cells only when requested', () => {
    expect((textCell('line') as any).allowWrapping).toBeUndefined();
    expect((textCell('line', { allowWrapping: true }) as any).allowWrapping).toBe(true);
  });

  it('keeps selected/range headers quiet and high contrast in light and dark', () => {
    for (const theme of [createGlideTheme(12), createDayTimesTheme(12, 'light'), createDayTimesTheme(12, 'dark')]) {
      expect(theme.bgHeaderHasFocus).not.toBe(theme.bgHeader);
      expect(theme.bgHeaderHasFocus).not.toBe(theme.accentColor);
      expect(theme.textHeaderSelected).toBe('#ffffff');
    }
  });
});


describe('multi-action editable field cell (roadmap 421)', () => {
  it('keeps the value as clipboard/a11y text while exposing state and action labels', () => {
    const opened: string[] = [];
    const cell = multiActionFieldCell({
      value: '30',
      align: 'center',
      state: { icon: 'link', label: 'Following schedule' },
      actions: [{ icon: 'open', label: 'Open schedule for Shoot days', onActivate: () => opened.push('open') }],
    });
    expect(isMultiActionFieldCell(cell)).toBe(true);
    expect(cell.data.kind).toBe('lemon-multi-action-field');
    expect(cell.copyData).toBe('30');
    expect((cell as any).glideActionLabel).toBe('Following schedule / Open schedule for Shoot days');
    expect(cell.data.state).toEqual({ icon: 'link', label: 'Following schedule' });
    expect(cell.allowOverlay).toBe(true);
    expect(cell.readonly).toBe(false);
    expect(multiActionFieldCellText(cell)).toBe('30');

    // Lane activation selects the cell first (shared select-then-act contract)
    // and leaves the original cell untouched.
    const order: string[] = [];
    const wrapped = wrapMultiActionFieldActivation(cell, () => order.push('select'));
    wrapped.data.actions[0].onActivate?.();
    expect(order).toEqual(['select']);
    expect(opened).toEqual(['open']);
    cell.data.actions[0].onActivate?.();
    expect(opened).toEqual(['open', 'open']);
    expect(wrapped.data.actions[0].onActivate).not.toBe(cell.data.actions[0].onActivate);
  });

  it('separates calculated formula cells, read-only cells and Delete clearing', () => {
    const formula = multiActionFieldCell({
      value: '#REF!', displayValue: '#REF!', readonly: false, allowOverlay: true, role: 'calculated',
      state: { icon: 'formula', label: 'Qty formula', tone: 'danger' },
      actions: [{ icon: 'open', label: 'Open schedule' }],
    });
    expect(formula.glideRole).toBe('calculated');
    expect(formula.copyData).toBe('#REF!');
    expect((formula as any).glideActionLabel).toBe('Qty formula / Open schedule');
    expect(resolveGlideCellRole(formula, { columnEditable: true, gridReadOnly: false })).toBe('calculated');
    expect(isGlideCellEditable(formula, { columnEditable: true, gridReadOnly: false })).toBe(false);

    const locked = multiActionFieldCell({
      value: '12', readonly: true, allowOverlay: false,
      state: { icon: 'pin', label: 'Pinned at 12' },
      actions: [{ icon: 'open', label: 'Open schedule' }],
    });
    expect(resolveGlideCellRole(locked, { columnEditable: true, gridReadOnly: true })).toBe('read-only');
    expect(locked.allowOverlay).toBe(false);

    const cleared = clearMultiActionFieldCell(formula);
    expect(cleared.copyData).toBe('');
    expect(cleared.data.value).toBe('');
    expect(cleared.data.displayValue).toBe('');
    expect(cleared.data.actions).toEqual(formula.data.actions);
    expect(cleared.data.state).toEqual(formula.data.state);
  });
});
