import { describe, it, expect } from 'vitest';
import {
  buildFormulaLineRefLabels, formulaDisplayExpression, formulaSerializeExpression,
} from '../budget/formula';
import {
  buildFormulaBook, formulaBookKindLabel, searchFormulaBook,
} from '../budget/formulaBook';
import {
  bindFormulaLineRefsForDraft, buildFormulaLineRefTargets, formulaLineAccountGroupKey,
  formulaLineAccountGroupLabel, formulaLinePropertyQueryAt, formulaLinePropertySuggestions,
  formulaLinePropertyValue, formulaLineQueryAt, formulaLineRefAccountGroups,
  formulaLineRefBaseBindings, formulaLineRefBaseToken, formulaLineRefEntryMeta,
  formulaLineRefSuggestions, formulaLineRefToken, formulaLineRefTokenForId,
  insertFormulaLineToken, resolveTypedFormulaLineRefs, serializeFormulaLineDisplay,
  type FormulaLinePickerTarget,
} from '../budget/formulaLinePicker';

const targets: FormulaLinePickerTarget[] = [
  {
    id: 'dp-id', description: 'Director of Photography', accountNumber: '2101',
    accountName: 'Camera', qty: 20, rate: 500, mult: 1.5, total: 15000,
  },
  {
    id: 'cam-id', description: 'Camera', accountNumber: '2102',
    accountName: 'Camera', qty: 8, rate: 250, mult: 2,
  },
  {
    id: 'a-cam-punct', description: 'Camera (A-Cam) / Day', accountNumber: '2103',
    accountName: 'Camera', qty: 0,
  },
];
const labels = buildFormulaLineRefLabels(targets);

describe('line-reference display ↔ canonical storage', () => {
  it('round-trips canonical refs for all four properties through duplicate labels', () => {
    const dupTargets: FormulaLinePickerTarget[] = [
      { id: 'a', description: 'Camera', accountNumber: '2101', accountName: 'Camera' },
      { id: 'b', description: 'Camera', accountNumber: '2102', accountName: 'Camera' },
      { id: 'c', description: 'Director of Photography (A-Cam)', accountNumber: '2200', accountName: 'Camera' },
    ];
    const dupLabels = buildFormulaLineRefLabels(dupTargets);
    expect(dupLabels).toEqual({
      a: 'Camera (2101)',
      b: 'Camera (2102)',
      c: 'Director of Photography (A-Cam)',
    });
    const canonical = '@a.Qty + @b.Rate * 2 - @c.Mult + @a.Total';
    const display = formulaDisplayExpression(canonical, dupLabels);
    expect(display.display).toBe('@Camera (2101).Qty + @Camera (2102).Rate * 2 - @Director of Photography (A-Cam).Mult + @Camera (2101).Total');
    expect(display.bindings).toEqual({
      '@Camera (2101).Qty': 'a',
      '@Camera (2102).Rate': 'b',
      '@Director of Photography (A-Cam).Mult': 'c',
      '@Camera (2101).Total': 'a',
    });
    const serialized = serializeFormulaLineDisplay(display.display, display.bindings, Object.keys(dupLabels));
    expect(serialized).toEqual({ ok: true, expression: canonical });
  });

  it('accepts manual canonical refs for all properties and rejects unknown/incomplete properties', () => {
    for (const property of ['Qty', 'Rate', 'Mult', 'Total']) {
      expect(serializeFormulaLineDisplay(`@dp-id.${property} + 2`, {}, ['dp-id', 'cam-id']))
        .toEqual({ ok: true, expression: `@dp-id.${property} + 2` });
    }
    // Lowercase property suffix canonicalizes through the engine.
    expect(serializeFormulaLineDisplay('@dp-id.rate + @dp-id.total', {}, ['dp-id']))
      .toEqual({ ok: true, expression: '@dp-id.Rate + @dp-id.Total' });

    // Unknown id is an error, never silently accepted.
    const unknown = serializeFormulaLineDisplay('@not-a-line.Qty', {}, ['dp-id']);
    expect(unknown.ok).toBe(false);
    expect((unknown as { error?: string }).error).toMatch(/Unknown or edited line reference/i);

    const display = formulaDisplayExpression('@dp-id.Qty + 1', { 'dp-id': 'Director of Photography' });
    const edited = serializeFormulaLineDisplay('@Director of Photograpy.Qty + 1', display.bindings, ['dp-id']);
    expect(edited.ok).toBe(false);
    expect((edited as { error?: string }).error).toMatch(/Unknown or edited line reference/i);
    expect(formulaSerializeExpression(display.display, display.bindings)).toEqual({
      ok: true, expression: '@dp-id.Qty + 1',
    });
  });

  it('gives clear errors for incomplete and unknown line properties in drafts', () => {
    const display = formulaDisplayExpression('@dp-id.Qty', { 'dp-id': 'Director of Photography' });
    for (const incomplete of ['@Director of Photography.', '@dp-id.']) {
      const result = serializeFormulaLineDisplay(incomplete, display.bindings, ['dp-id']);
      expect(result.ok).toBe(false);
      expect((result as { error?: string }).error).toMatch(/Choose a property \(\.Qty, \.Rate, \.Mult or \.Total\)/);
    }
    for (const unknownProp of ['@Director of Photography.Foo', '@dp-id.Foo']) {
      const result = serializeFormulaLineDisplay(unknownProp, display.bindings, ['dp-id']);
      expect(result.ok).toBe(false);
      expect((result as { error?: string }).error).toBe(
        'Unknown line property .Foo — use Qty, Rate, Mult or Total (#REF!).',
      );
    }
    // Pending stage-1 base still resolves its line for direct `.Property` typing.
    expect(serializeFormulaLineDisplay('@Fresh Line.Rate', {}, [], {
      pendingBaseBinding: { base: '@Fresh Line', lineId: 'fresh-id' },
    })).toEqual({ ok: true, expression: '@fresh-id.Rate' });
  });

  it('edits an existing bound property without rebinding and rejects a repeated dot', () => {
    const display = formulaDisplayExpression('@dp-id.Qty + 2', { 'dp-id': 'Director of Photography' });
    // Property text changed in place: base binding identifies the same line id.
    expect(serializeFormulaLineDisplay('@Director of Photography.Rate + 2', display.bindings, ['dp-id']))
      .toEqual({ ok: true, expression: '@dp-id.Rate + 2' });
    // `@Label.Qty.` (reopened property list) is incomplete, never adds a second property.
    const repeated = serializeFormulaLineDisplay('@Director of Photography.Qty.', display.bindings, ['dp-id']);
    expect(repeated.ok).toBe(false);
    expect((repeated as { error?: string }).error).toMatch(/Choose a property/);
  });

  it('never overwrites an existing display binding with a same-shaped canonical id', () => {
    const bindings = { '@Camera.Qty': 'a' };
    const merged = bindFormulaLineRefsForDraft('@Camera.Qty + @Camera (2).Qty', bindings, ['a', 'Camera']);
    expect(merged['@Camera.Qty']).toBe('a');
    expect(merged['@Camera (2).Qty']).toBeUndefined();
    expect(bindFormulaLineRefsForDraft('@Camera.Rate', {}, ['Camera'])['@Camera.Rate']).toBe('Camera');
    expect(bindFormulaLineRefsForDraft('@Camera.Foo', {}, ['Camera'])['@Camera.Foo']).toBeUndefined();
    expect(formulaLineRefBaseBindings({ '@Camera (2).Rate': 'b', '@Camera.Qty': 'a' })).toEqual({
      '@Camera': 'a',
      '@Camera (2)': 'b',
    });
  });

  it('disambiguates insertion tokens across properties against existing bindings', () => {
    const cam: FormulaLinePickerTarget = { id: 'b', description: 'Camera' };
    const dupLabels = { a: 'Camera', b: 'Camera' };
    expect(formulaLineRefToken(cam, dupLabels)).toBe('@Camera.Qty');
    expect(formulaLineRefToken(cam, dupLabels, 'Rate')).toBe('@Camera.Rate');
    expect(formulaLineRefToken(cam, dupLabels, 'Mult', { '@Camera.Qty': 'a' })).toBe('@Camera (2).Mult');
    expect(formulaLineRefToken(cam, dupLabels, 'Total', { '@Camera.Qty': 'a', '@Camera (2).Qty': 'c' }))
      .toBe('@Camera (3).Total');
    // Reusing a token already bound to the same line is safe.
    expect(formulaLineRefToken(cam, dupLabels, 'Qty', { '@Camera.Qty': 'b' })).toBe('@Camera.Qty');
    expect(formulaLineRefTokenForId('a', [cam, { id: 'a', description: 'Camera' }], dupLabels, 'Rate', {
      '@Camera.Qty': 'b',
    })).toBe('@Camera (2).Rate');
    // Stage-1 base token carries no property and is unique across all properties.
    expect(formulaLineRefBaseToken('b', [cam], dupLabels))
      .toBe('@Camera');
    expect(formulaLineRefBaseToken('b', [cam], dupLabels, { '@Camera.Rate': 'a' }))
      .toBe('@Camera (2)');
  });
});

describe('line-reference query + caret insertion', () => {
  it('detects @ queries with spaces, punctuation and account text across properties', () => {
    expect(formulaLineQueryAt('@', 1)).toEqual({ start: 0, end: 1, query: '' });
    expect(formulaLineQueryAt('2 + @Cam', 8)).toEqual({ start: 4, end: 8, query: 'Cam' });
    expect(formulaLineQueryAt('@Director of Photography', 24))
      .toEqual({ start: 0, end: 24, query: 'Director of Photography' });
    expect(formulaLineQueryAt('@Camera (2101)', 14))
      .toEqual({ start: 0, end: 14, query: 'Camera (2101)' });
    expect(formulaLineQueryAt('@Camera (A-Cam) / Day', 21)?.query).toBe('Camera (A-Cam) / Day');
    // Completed tokens (any canonical property) no longer compose a line query.
    for (const property of ['Qty', 'Rate', 'Mult', 'Total']) {
      expect(formulaLineQueryAt(`@Camera.${property}`, 11 + property.length)).toBeNull();
      expect(formulaLineQueryAt(`@Camera.${property} + 2`, 15 + property.length)).toBeNull();
    }
    // Inside an existing token the replacement range includes its `.Property`.
    expect(formulaLineQueryAt('@Camera.Rate', 4)).toEqual({ start: 0, end: 12, query: 'Cam' });
    // Typing a property suffix is stage 2, not a line query.
    expect(formulaLineQueryAt('@Camera.Q', 9)).toBeNull();
    expect(formulaLineQueryAt('@Camera.R', 9)).toBeNull();
    expect(formulaLineQueryAt('@Camera.M', 9)).toBeNull();
    expect(formulaLineQueryAt('@Camera.T', 9)).toBeNull();
  });

  it('detects .Property completion ranges after a bound line token', () => {
    expect(formulaLinePropertyQueryAt('@Director of Photography.', 25)).toMatchObject({
      tokenStart: 0, start: 24, end: 25, base: '@Director of Photography', query: '', property: null,
    });
    expect(formulaLinePropertyQueryAt('@DP.Rate', 5)).toMatchObject({
      start: 3, end: 8, base: '@DP', query: 'R', property: null,
    });
    expect(formulaLinePropertyQueryAt('@DP.R', 5)).toMatchObject({
      start: 3, end: 5, base: '@DP', query: 'R', property: null,
    });
    expect(formulaLinePropertyQueryAt('@DP.Rate', 8)).toMatchObject({
      start: 3, end: 8, base: '@DP', query: 'Rate', property: 'Rate',
    });
    expect(formulaLinePropertyQueryAt('@DP.foo', 7)).toMatchObject({
      start: 3, end: 7, base: '@DP', query: 'foo', property: null,
    });
    // A repeated dot after a complete token replaces the prior property too.
    expect(formulaLinePropertyQueryAt('@DP.Qty.', 8)).toMatchObject({
      start: 3, end: 8, base: '@DP', query: '', property: null,
    });
    expect(formulaLinePropertyQueryAt('@DP.Qty.R', 9)).toMatchObject({
      start: 3, end: 9, base: '@DP', query: 'R', property: null,
    });
    // Not a property query without a dot / after the caret.
    expect(formulaLinePropertyQueryAt('@DP', 3)).toBeNull();
    expect(formulaLinePropertyQueryAt('hello', 5)).toBeNull();
  });

  it('filters property choices by q/r/m/t with Qty first and optional current values', () => {
    expect(formulaLinePropertySuggestions('').map(choice => choice.property))
      .toEqual(['Qty', 'Rate', 'Mult', 'Total']);
    expect(formulaLinePropertySuggestions('q', targets[0]).map(choice => choice.property)).toEqual(['Qty']);
    expect(formulaLinePropertySuggestions('R', targets[0]).map(choice => choice.property)).toEqual(['Rate']);
    expect(formulaLinePropertySuggestions('m', targets[0]).map(choice => choice.property)).toEqual(['Mult']);
    expect(formulaLinePropertySuggestions('t', targets[0]).map(choice => choice.property)).toEqual(['Total']);
    expect(formulaLinePropertySuggestions('zz', targets[0])).toEqual([]);
    expect(formulaLinePropertySuggestions('', targets[0]).map(choice => [choice.label, choice.detail])).toEqual([
      ['Qty', '= 20'],
      ['Rate', '= 500'],
      ['Mult', '= 1.5'],
      ['Total', '= 15000'],
    ]);
    const broken: FormulaLinePickerTarget = { id: 'x', description: 'Broken', rateError: '#REF!' };
    expect(formulaLinePropertyValue(broken, 'Rate')).toEqual({ error: '#REF!' });
    expect(formulaLinePropertySuggestions('r', broken)[0]).toMatchObject({ property: 'Rate', detail: '#REF!' });
    expect(formulaLinePropertySuggestions('', broken).find(choice => choice.property === 'Qty')?.detail).toBeUndefined();
  });

  it('inserts tokens at the caret, replacing the @ query, property or fragment', () => {
    expect(insertFormulaLineToken('2 + @Cam', 8, '@Camera.', { start: 4, end: 8 }))
      .toEqual({ next: '2 + @Camera.', caret: 12 });
    expect(insertFormulaLineToken('@', 1, '@Director of Photography.', { start: 0, end: 1 }))
      .toEqual({ next: '@Director of Photography.', caret: 25 });
    // Swapping a whole existing reference replaces only that token.
    const range = formulaLineQueryAt('@Camera.Rate + 1', 4);
    expect(insertFormulaLineToken('@Camera.Rate + 1', 4, '@Director of Photography.', range))
      .toEqual({ next: '@Director of Photography. + 1', caret: 25 });
    // Property pick replaces `.Q`/`.Qty.` with `.Qty`/`.Rate` via the range.
    const propRange = formulaLinePropertyQueryAt('@DP.Qty.', 9);
    expect(insertFormulaLineToken('@DP.Qty.', 9, '.Rate', propRange))
      .toEqual({ next: '@DP.Rate', caret: 8 });
    // Normal formula search: replace the identifier fragment under the caret.
    expect(insertFormulaLineToken('2 + Ca', 6, '@Camera.'))
      .toEqual({ next: '2 + @Camera.', caret: 12 });
  });
});

describe('line-reference suggestions + formula book registry', () => {
  it('lists all lines for an empty query and matches description, account, id, qty and properties', () => {
    const all = formulaLineRefSuggestions(targets, labels, '');
    expect(all.map(entry => entry.lineId)).toEqual(['dp-id', 'cam-id', 'a-cam-punct']);
    expect(all[0]).toMatchObject({
      kind: 'line',
      label: 'Director of Photography',
      detail: '2101 · Camera · Qty 20',
      insert: '@Director of Photography.',
      lineId: 'dp-id',
      account: '2101 · Camera',
      qty: 20,
    });
    expect(formulaLineRefSuggestions(targets, labels, 'photog').map(entry => entry.lineId)).toEqual(['dp-id']);
    expect(formulaLineRefSuggestions(targets, labels, '2102').map(entry => entry.lineId)).toEqual(['cam-id']);
    expect(formulaLineRefSuggestions(targets, labels, '2102 Camera').map(entry => entry.lineId)).toEqual(['cam-id']);
    expect(formulaLineRefSuggestions(targets, labels, 'Camera 2102').map(entry => entry.lineId)).toEqual(['cam-id']);
    expect(formulaLineRefSuggestions(targets, labels, 'A-Cam').map(entry => entry.lineId)).toEqual(['a-cam-punct']);
    expect(formulaLineRefSuggestions(targets, labels, 'qty 20').map(entry => entry.lineId)).toEqual(['dp-id']);
    expect(formulaLineRefSuggestions(targets, labels, '8').map(entry => entry.lineId)).toEqual(['cam-id']);
    expect(formulaLineRefSuggestions(targets, labels, 'dp-id').map(entry => entry.lineId)).toEqual(['dp-id']);
  });

  it('disambiguates duplicate descriptions with account context and falls back when qty is absent', () => {
    const dup: FormulaLinePickerTarget[] = [
      { id: 'a', description: 'Camera', accountNumber: '2101', accountName: 'Camera', qty: 4 },
      { id: 'b', description: 'Camera', accountNumber: '2102', accountName: 'Camera' },
    ];
    const dupLabels = buildFormulaLineRefLabels(dup);
    const entries = formulaLineRefSuggestions(dup, dupLabels, '');
    expect(entries.map(entry => entry.label)).toEqual(['Camera (2101)', 'Camera (2102)']);
    expect(entries.map(entry => entry.insert)).toEqual(['@Camera (2101).', '@Camera (2102).']);
    expect(entries[1].detail).toBe('2102 · Camera');
    expect(entries[1].qty).toBeUndefined();
    const clashing = formulaLineRefSuggestions(dup, { a: 'Camera', b: 'Camera' }, '');
    expect(new Set(clashing.map(entry => entry.key)).size).toBe(2);
    expect(formulaLineRefSuggestions([{ id: 'x', description: 'Loose' }], {}, '')[0].detail).toBe('Qty reference');
    expect(formulaLineRefSuggestions([{ id: 'x', description: 'Broken', qtyError: '#REF!' }], {}, '')[0].detail)
      .toBe('Qty #REF!');
  });

  it('exposes line entries through the shared searchable registry', () => {
    const entries = formulaLineRefSuggestions(targets, labels, '');
    expect(formulaBookKindLabel('line')).toBe('Lines');
    expect(searchFormulaBook(entries, '2101').map(entry => entry.lineId)).toEqual(['dp-id']);
    expect(searchFormulaBook(entries, 'Camera, 2102').map(entry => entry.lineId)).toEqual(['cam-id']);
    expect(searchFormulaBook(entries, 'director').map(entry => entry.lineId)).toEqual(['dp-id']);
    expect(searchFormulaBook(entries, '20').map(entry => entry.lineId)).toEqual(['dp-id']);
  });

  it('groups line entries by account context once, preserving order and skipping non-line entries', () => {
    const entries = formulaLineRefSuggestions([
      { id: 'a', description: 'Gaffer', accountNumber: '2400', accountName: 'Set Operations', qty: 4 },
      { id: 'b', description: 'Best Boy', accountNumber: '2400', accountName: 'Set Operations', qty: 6 },
      { id: 'c', description: 'Producer', accountNumber: '2100', accountName: 'Production Staff', qty: 10 },
      { id: 'd', description: 'Unassigned line', qty: 1 },
    ], {}, '');
    const book = buildFormulaBook({}, []);
    const grouped = formulaLineRefAccountGroups([...book, ...entries, ...entries]);
    expect(grouped.map(group => ({ key: group.key, label: group.label, ids: group.entries.map(entry => entry.lineId) })))
      .toEqual([
        { key: 'line-account:2400 · Set Operations', label: '2400 · Set Operations', ids: ['a', 'b'] },
        { key: 'line-account:2100 · Production Staff', label: '2100 · Production Staff', ids: ['c'] },
        { key: 'line-account:__none__', label: 'No account', ids: ['d'] },
      ]);
    const filtered = formulaLineRefSuggestions([
      { id: 'a', description: 'Gaffer', accountNumber: '2400', accountName: 'Set Operations', qty: 4 },
      { id: 'b', description: 'Best Boy', accountNumber: '2400', accountName: 'Set Operations', qty: 6 },
      { id: 'c', description: 'Producer', accountNumber: '2100', accountName: 'Production Staff', qty: 10 },
    ], {}, 'best');
    const filteredGroups = formulaLineRefAccountGroups(filtered);
    expect(filteredGroups).toHaveLength(1);
    expect(filteredGroups[0].entries.map(entry => entry.lineId)).toEqual(['b']);
    expect(formulaLineAccountGroupKey(undefined)).toBe('line-account:__none__');
    expect(formulaLineAccountGroupLabel('  ')).toBe('No account');
  });

  it('builds compact row metadata for account-grouped rows without repeated account context', () => {
    const withAccount = formulaLineRefSuggestions(
      [{ id: 'a', description: 'Gaffer', accountNumber: '2400', accountName: 'Set Operations', qty: 4 }],
      {}, '',
    )[0];
    expect(formulaLineRefEntryMeta(withAccount)).toBe('Qty 4');
    const noQty = formulaLineRefSuggestions(
      [{ id: 'a', description: 'Gaffer', accountNumber: '2400', accountName: 'Set Operations' }],
      {}, '',
    )[0];
    expect(formulaLineRefEntryMeta(noQty)).toBe('');
    const errored = formulaLineRefSuggestions(
      [{ id: 'a', description: 'Gaffer', accountNumber: '2400', accountName: 'Set Operations', qtyError: '#REF!' }],
      {}, '',
    )[0];
    expect(formulaLineRefEntryMeta(errored)).toBe('Qty #REF!');
    const noAccount = formulaLineRefSuggestions(
      [{ id: 'a', description: 'Loose', qty: 2 }],
      {}, '',
    )[0];
    expect(formulaLineRefEntryMeta(noAccount)).toBe('Qty 2');
  });

  it('builds targets from version lines, accounts and all computed property values', () => {
    const lines = [
      { id: 'l1', description: 'Camera A', accountId: 'acc1' },
      { id: 'l2', description: 'Camera B', accountId: 'acc2' },
    ];
    const accounts = new Map([['acc1', { number: '2101', name: 'Camera' }]]);
    const built = buildFormulaLineRefTargets(
      lines,
      accounts,
      new Map<string, number | { qty?: number; error?: string }>([
        ['l1', { qty: 12 }],
        ['l2', { error: '#CYCLE!' }],
      ]),
    );
    expect(built[0]).toEqual({
      id: 'l1', description: 'Camera A', accountNumber: '2101', accountName: 'Camera', qty: 12,
    });
    expect(built[1]).toMatchObject({ id: 'l2', description: 'Camera B', qtyError: '#CYCLE!' });
    expect(built[1].qty).toBeUndefined();

    const full = buildFormulaLineRefTargets(
      [lines[0]],
      accounts,
      new Map([['l1', {
        qty: 3, rate: 500, mult: 1.5, total: 2250,
        errors: { rate: '#DIV/0!' },
      }]]),
    );
    expect(full[0]).toMatchObject({
      qty: 3, rate: 500, mult: 1.5, total: 2250, rateError: '#DIV/0!',
    });
    const numberOnly = buildFormulaLineRefTargets([lines[0]], accounts, new Map([['l1', 7]]));
    expect(numberOnly[0]).toMatchObject({ qty: 7 });
  });
});


describe('resolveTypedFormulaLineRefs (RM-433 auto-tokenisation)', () => {
  it('resolves a complete unambiguous typed label only at a delimiter or valid commit', () => {
    // No trailing delimiter / not a commit: leave the draft untouched.
    expect(resolveTypedFormulaLineRefs('@Camera.Qty', {}, targets, labels)).toEqual({
      display: '@Camera.Qty', bindings: {}, changed: false, caret: 11,
    });
    // Delimiter resolves and canonicalises label + property casing without touching spacing.
    const delimiter = resolveTypedFormulaLineRefs('  @camera.qty  +  2 ', {}, targets, labels, { includeTrailing: false });
    expect(delimiter.display).toBe('  @Camera.Qty  +  2 ');
    expect(delimiter.bindings).toEqual({ '@Camera.Qty': 'cam-id' });
    expect(delimiter.changed).toBe(true);
    expect(delimiter.caret).toBe('  @Camera.Qty  +  2 '.length);
    // Valid commit/preview resolves a trailing complete token too.
    const trailing = resolveTypedFormulaLineRefs('@Director of Photography.Rate + 1', {}, targets, labels, { includeTrailing: true });
    expect(trailing.display).toBe('@Director of Photography.Rate + 1');
    expect(trailing.bindings).toEqual({ '@Director of Photography.Rate': 'dp-id' });
  });

  it('never resolves partial tokens, unknown properties, non-delimiter suffix or ambiguous labels', () => {
    for (const draft of [
      '@Camera.', '@Camera.Qt', '@Camera.Qtyx', '@Camera.Foo', '@Cam',
      '@Camera.Qty@Camera.Rate',
    ]) {
      const result = resolveTypedFormulaLineRefs(draft, {}, targets, labels, { includeTrailing: true });
      expect(result.changed, draft).toBe(false);
      expect(result.display, draft).toBe(draft);
      expect(result.bindings, draft).toEqual({});
    }
    const dupTargets: FormulaLinePickerTarget[] = [
      { id: 'a', description: 'Camera', qty: 1 },
      { id: 'b', description: 'Camera', qty: 2 },
    ];
    const ambiguous = resolveTypedFormulaLineRefs('@Camera.Qty', {}, dupTargets, { a: 'Camera', b: 'Camera' }, { includeTrailing: true });
    expect(ambiguous.changed).toBe(false);
    expect(ambiguous.bindings).toEqual({});
  });

  it('keeps existing display bindings and typed raw canonical ids untouched', () => {
    const existing = resolveTypedFormulaLineRefs('@Camera.Qty + 1', { '@Camera.Qty': 'dp-id' }, targets, labels, { includeTrailing: true });
    expect(existing.changed).toBe(false);
    expect(existing.bindings).toEqual({ '@Camera.Qty': 'dp-id' });
    expect(existing.display).toBe('@Camera.Qty + 1');

    const rawId = resolveTypedFormulaLineRefs('@cam-id.qty + 1', {}, targets, labels, { includeTrailing: true });
    expect(rawId.changed).toBe(false);
    expect(rawId.bindings).toEqual({});
    expect(serializeFormulaLineDisplay('@cam-id.qty + 1', rawId.bindings, targets.map(t => t.id))).toEqual({
      ok: true, expression: '@cam-id.Qty + 1',
    });
  });

  it('resolves repeated references and maps the caret through canonical display text', () => {
    const draft = '@camera.qty + @Camera.Total * 2';
    const result = resolveTypedFormulaLineRefs(draft, {}, targets, labels, { includeTrailing: true, caret: draft.length });
    expect(result.display).toBe('@Camera.Qty + @Camera.Total * 2');
    expect(result.bindings).toEqual({ '@Camera.Qty': 'cam-id', '@Camera.Total': 'cam-id' });
    expect(result.caret).toBe(result.display.length);
    const serialized = serializeFormulaLineDisplay(result.display, result.bindings, targets.map(t => t.id));
    expect(serialized).toEqual({ ok: true, expression: '@cam-id.Qty + @cam-id.Total * 2' });
  });
});
