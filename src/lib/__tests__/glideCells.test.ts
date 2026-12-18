import { describe, it, expect } from 'vitest';
import { isSeededNoop, seededTextCell, textCell, infoGlyphCell, disclosureGlyphCell, planGlideClear, planGlideCut, buildCopyText, buildCutPlan, multiActionFieldCell, multiActionFieldRenderer, isMultiActionFieldCell, isMultiActionFieldLaneHit, isMultiActionStateIconHit, multiActionFieldCellText, multiActionStatePlacement, multiActionStateTone, SOURCE_STATUS_TONES, sourceStatusTheme, clearMultiActionFieldCell, wrapMultiActionFieldActivation } from '../glideCells';
import { STATUS_PATHS, isSourceStatusIcon, multiToneColor, multiToneWash, sourceStatusTheme as sourceStatusThemeFromGlyphs } from '../glideCellGlyphs';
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

  it('uses per-cell override text for formula cells while keeping fallback values', () => {
    const rows = [
      { name: 'Camera A', qty: '6', actions: '' },
      { name: 'Camera B', qty: '2', actions: '' },
    ];
    const cols = [
      { key: 'name', label: 'Name', width: 100 },
      { key: 'qty', label: 'Qty', width: 80 },
      { key: 'actions', label: '', width: 36 },
    ];
    const text = buildCopyText(rows, cols, { x: 0, y: 0, width: 3, height: 2 }, undefined, (r, c, key) => (
      c === 1 && key === 'qty' && r === 0 ? '=SHOOT_DAYS + 2' : undefined
    ));
    expect(text).toBe('Camera A\t=SHOOT_DAYS + 2\nCamera B\t2');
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
      actions: [{ icon: 'link', label: 'Following schedule / Open schedule for Shoot days', onActivate: () => opened.push('open') }],
    });
    expect(isMultiActionFieldCell(cell)).toBe(true);
    expect(cell.data.kind).toBe('lemon-multi-action-field');
    expect(cell.copyData).toBe('30');
    expect((cell as any).glideActionLabel).toBe('Following schedule / Open schedule for Shoot days');
    expect(cell.data.actions.map(action => action.icon)).toEqual(['link']);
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
      actions: [{ icon: 'formula', label: 'Qty formula / Open formulas', tone: 'danger' }],
    });
    expect(formula.glideRole).toBe('calculated');
    expect(formula.copyData).toBe('#REF!');
    expect((formula as any).glideActionLabel).toBe('Qty formula / Open formulas');
    expect(resolveGlideCellRole(formula, { columnEditable: true, gridReadOnly: false })).toBe('calculated');
    expect(isGlideCellEditable(formula, { columnEditable: true, gridReadOnly: false })).toBe(false);

    const locked = multiActionFieldCell({
      value: '12', readonly: true, allowOverlay: false,
      actions: [{ icon: 'pin', label: 'Pinned at 12 / Open schedule' }],
    });
    expect(resolveGlideCellRole(locked, { columnEditable: true, gridReadOnly: true })).toBe('read-only');
    expect(locked.allowOverlay).toBe(false);

    const cleared = clearMultiActionFieldCell(formula);
    expect(cleared.copyData).toBe('');
    expect(cleared.data.value).toBe('');
    expect(cleared.data.displayValue).toBe('');
    expect(cleared.data.actions).toEqual(formula.data.actions);
  });

  it('hit-tests only the trailing action lane, never the cell text', () => {
    const cell = multiActionFieldCell({
      value: 'Custom 08:30',
      actions: [{ icon: 'pin', label: 'Reset custom value' }],
    });
    // 80px cell, one 24px lane at the right edge: [56, 80].
    expect(isMultiActionFieldLaneHit(cell, 20, 80)).toBe(false);
    expect(isMultiActionFieldLaneHit(cell, 55, 80)).toBe(false);
    expect(isMultiActionFieldLaneHit(cell, 56, 80)).toBe(true);
    expect(isMultiActionFieldLaneHit(cell, 70, 80)).toBe(true);
    expect(isMultiActionFieldLaneHit(cell, 80, 80)).toBe(true);
    expect(isMultiActionFieldLaneHit(cell, 81, 80)).toBe(false);
    expect(isMultiActionFieldLaneHit(cell, Number.NaN, 80)).toBe(false);

    const twoActions = multiActionFieldCell({
      value: '30',
      placement: 'trailing',
      actions: [{ icon: 'open', label: 'Open' }, { icon: 'link', label: 'Link' }],
    });
    // Narrow saved width: the action lanes are capped at 40% of the cell
    // (16px lanes → [48, 80]) so the middle of the value stays editable.
    expect(isMultiActionFieldLaneHit(twoActions, 31, 80)).toBe(false);
    expect(isMultiActionFieldLaneHit(twoActions, 47, 80)).toBe(false);
    expect(isMultiActionFieldLaneHit(twoActions, 48, 80)).toBe(true);
    expect(isMultiActionFieldLaneHit(twoActions, 80, 80)).toBe(true);
    expect(isMultiActionFieldLaneHit(twoActions, 81, 80)).toBe(false);
  });

  it('matches after-text lane placement and treats cells without actions as no lane', () => {
    const cell = multiActionFieldCell({
      value: 'Shoot days',
      role: 'structural',
      actions: [{ icon: 'info', label: 'Details' }],
    });
    expect(cell.data.actionPlacement).toBe('after-text');
    // padding 8 + text 30 + gap 4 = laneStart 42, lane 24 → [42, 66].
    expect(isMultiActionFieldLaneHit(cell, 41, 80, { textWidth: 30, padding: 8 })).toBe(false);
    expect(isMultiActionFieldLaneHit(cell, 42, 80, { textWidth: 30, padding: 8 })).toBe(true);
    expect(isMultiActionFieldLaneHit(cell, 66, 80, { textWidth: 30, padding: 8 })).toBe(true);
    expect(isMultiActionFieldLaneHit(cell, 70, 80, { textWidth: 30, padding: 8 })).toBe(false);
    // Long labels clamp the lane back to the right edge.
    expect(isMultiActionFieldLaneHit(cell, 55, 80, { textWidth: 100, padding: 8 })).toBe(false);
    expect(isMultiActionFieldLaneHit(cell, 56, 80, { textWidth: 100, padding: 8 })).toBe(true);

    const noActions = multiActionFieldCell({ value: '30', state: { icon: 'pin', label: 'Pinned' } });
    expect(isMultiActionFieldLaneHit(noActions, 70, 80)).toBe(false);
  });

  it('hit-tests the state/status icon itself for leading and trailing placement', () => {
    const leading = multiActionFieldCell({
      value: '30',
      state: { icon: 'link', label: 'Following schedule' },
    });
    expect(leading.data.statePlacement).toBe('leading');
    expect(multiActionStatePlacement(leading)).toBe('leading');
    // 80×28, leading padLeft 4, icon size 11 → [4, 15].
    expect(isMultiActionStateIconHit(leading, 80, 28, 3)).toBe(false);
    expect(isMultiActionStateIconHit(leading, 80, 28, 4)).toBe(true);
    expect(isMultiActionStateIconHit(leading, 80, 28, 15)).toBe(true);
    expect(isMultiActionStateIconHit(leading, 80, 28, 16)).toBe(false);
    expect(isMultiActionStateIconHit(leading, 80, 28, 70)).toBe(false);

    const trailing = multiActionFieldCell({
      value: 'Department',
      state: { icon: 'department', label: 'Department default', tone: 'blue' },
      statePlacement: 'trailing',
    });
    expect(trailing.data.statePlacement).toBe('trailing');
    expect(multiActionStatePlacement(trailing)).toBe('trailing');
    // 80×28: right 24px lane [56, 80], size 11 centered → [62.5, 73.5].
    expect(isMultiActionStateIconHit(trailing, 80, 28, 50)).toBe(false);
    expect(isMultiActionStateIconHit(trailing, 80, 28, 62)).toBe(false);
    expect(isMultiActionStateIconHit(trailing, 80, 28, 63)).toBe(true);
    expect(isMultiActionStateIconHit(trailing, 80, 28, 73)).toBe(true);
    expect(isMultiActionStateIconHit(trailing, 80, 28, 74)).toBe(false);
    // Height changes the clamped icon size: 24px height → size 8 at [64, 72].
    expect(isMultiActionStateIconHit(trailing, 80, 24, 63)).toBe(false);
    expect(isMultiActionStateIconHit(trailing, 80, 24, 64)).toBe(true);
    expect(isMultiActionStateIconHit(trailing, 80, 24, 72)).toBe(true);
    expect(isMultiActionStateIconHit(trailing, 80, 24, 73)).toBe(false);
    expect(isMultiActionStateIconHit(trailing, 0, 28, 10)).toBe(false);
    expect(isMultiActionStateIconHit(trailing, 80, 28, Number.NaN)).toBe(false);

    // With actions present, trailing state falls back to leading so it never
    // collides with the action lanes.
    const mixed = multiActionFieldCell({
      value: '30',
      state: { icon: 'custom', label: 'Custom quantity' },
      statePlacement: 'trailing',
      actions: [{ icon: 'pin', label: 'Reset custom value' }],
    });
    expect(multiActionStatePlacement(mixed)).toBe('leading');
    expect(isMultiActionStateIconHit(mixed, 80, 28, 10)).toBe(true);
    expect(isMultiActionStateIconHit(mixed, 80, 28, 68)).toBe(false);
    expect(isMultiActionFieldLaneHit(mixed, 70, 80)).toBe(true);

    const noState = multiActionFieldCell({ value: '30' });
    expect(isMultiActionStateIconHit(noState, 80, 28, 10)).toBe(false);
  });

  it('draws trailing state icons on the right, reserves their lane for text and keeps the pointer default', () => {
    const cell = multiActionFieldCell({
      value: '08:30',
      align: 'left',
      state: { icon: 'day', label: 'Day default', tone: 'amber' },
      statePlacement: 'trailing',
    });
    expect((cell as any).glideActionLabel).toContain('Day default');
    expect(cell.copyData).toBe('08:30');

    const fills: { text: string; x: number; y: number }[] = [];
    const cursors: string[] = [];
    const ctx: any = {
      save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {},
      closePath() {}, stroke() {}, fillRect() {}, translate() {}, rotate() {},
      clip() {}, rect() {}, fillText(text: string, x: number, y: number) {
        fills.push({ text, x, y });
      },
      measureText() {
        return { width: 20, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 };
      },
    };
    const theme = createGlideTheme(12);
    const rect = { x: 100, y: 20, width: 80, height: 28 };
    multiActionFieldRenderer.draw({
      ctx, rect, theme, row: 0, col: 0, hoverX: 50, hoverY: 10,
      highlighted: false, frameTime: 0, requestAnimationFrame: () => {},
      overrideCursor: (cursor: string) => cursors.push(cursor),
      getCellRenderer: () => undefined,
    } as any, cell);
    // Text stays left of the reserved trailing lane (rect.x + 56 = 156).
    expect(fills.some(f => f.text === '08:30' && f.x > 100 && f.x < 156)).toBe(true);
    // Non-interactive: no pointer cursor and no click action.
    expect(cursors).toEqual(['default']);
    expect(multiActionFieldRenderer.onClick?.({
      cell, posX: 70, bounds: { ...rect, x: 0, width: 80 }, preventDefault() {}, location: [0, 0], theme,
    } as any)).toBeUndefined();
  });
});

describe('source/status icon glyphs and tones', () => {
  it('defines distinct Lucide-style paths and defaults for plan/department/day/custom/calculated', () => {
    expect(SOURCE_STATUS_TONES).toEqual({
      plan: 'neutral',
      department: 'blue',
      day: 'amber',
      custom: 'violet',
      calculated: 'neutral',
    });
    for (const icon of ['plan', 'department', 'day', 'custom', 'calculated'] as const) {
      expect(isSourceStatusIcon(icon)).toBe(true);
      expect(STATUS_PATHS[icon].length).toBeGreaterThan(0);
    }
    expect(isSourceStatusIcon('pin')).toBe(false);
    expect(isSourceStatusIcon('link')).toBe(false);
    expect(STATUS_PATHS.plan).not.toEqual(STATUS_PATHS.custom);
    expect(STATUS_PATHS.calculated).not.toEqual(STATUS_PATHS.department);

    expect(multiActionStateTone({ icon: 'plan', label: 'Plan' })).toBe('neutral');
    expect(multiActionStateTone({ icon: 'department', label: 'Dept' })).toBe('blue');
    expect(multiActionStateTone({ icon: 'day', label: 'Day' })).toBe('amber');
    expect(multiActionStateTone({ icon: 'custom', label: 'Custom' })).toBe('violet');
    expect(multiActionStateTone({ icon: 'calculated', label: 'Calculated' })).toBe('neutral');
    expect(multiActionStateTone({ icon: 'day', label: 'Day', tone: 'accent' })).toBe('accent');
    expect(multiActionStateTone({ icon: 'pin', label: 'Pinned' })).toBeUndefined();
  });

  it('tints only custom/override cells, with readable light/dark violet themes', () => {
    expect(sourceStatusTheme).toBe(sourceStatusThemeFromGlyphs);
    for (const kind of ['plan', 'department', 'day', 'calculated'] as const) {
      expect(sourceStatusTheme(kind, false)).toBeUndefined();
      expect(sourceStatusTheme(kind, true)).toBeUndefined();
    }
    const light = sourceStatusTheme('custom', false);
    const dark = sourceStatusTheme('custom', true);
    expect(light?.bgCell).toBe('#f5f3ff');
    expect(light?.bgCellMedium).toBe('#ede9fe');
    expect(light?.textDark).toBe('#18181b');
    expect(dark?.bgCell).toBe('#231d33');
    expect(dark?.bgCellMedium).toBe('#2a2340');
    expect(dark?.textDark).toBe('#f5f3ff');
    expect(light?.bgCell).not.toBe(dark?.bgCell);
  });

  it('color-codes blue/amber/violet with readable light/dark colors and subtle washes', () => {
    const light = createGlideTheme(12);
    const dark = createDayTimesTheme(12, 'dark');
    expect(multiToneColor('blue', light, false, false)).toBe('#2563eb');
    expect(multiToneColor('blue', dark, true, false)).toBe('#60a5fa');
    expect(multiToneColor('amber', light, false, false)).toBe('#b45309');
    expect(multiToneColor('amber', dark, true, false)).toBe('#fbbf24');
    expect(multiToneColor('violet', light, false, false)).toBe('#7c3aed');
    expect(multiToneColor('violet', dark, true, false)).toBe('#a78bfa');
    expect(multiToneWash('blue', light, false)).toBe('rgba(37,99,235,0.12)');
    expect(multiToneWash('amber', dark, true)).toBe('rgba(251,191,36,0.20)');
    expect(multiToneWash('violet', light, false)).toBe('rgba(124,58,237,0.12)');
    expect(multiToneWash('neutral', light, false)).toBe('rgba(0,0,0,0.055)');
  });
});
