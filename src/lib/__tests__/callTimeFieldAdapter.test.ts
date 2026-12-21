import { describe, it, expect } from 'vitest';
import type { FormulaSuggestionProvider } from '@gabriel/ui-kit';
import {
  CALL_FIELD_CATALOG_CATEGORY,
  CALL_FIELD_GROUP_KEY,
  CALL_FIELD_GROUP_LABEL,
  CALL_FIELD_INVALID_MESSAGE,
  CALL_FIELD_TOKEN_BACKGROUND,
  CALL_FIELD_TOKEN_CLASS,
  CALL_FIELD_TOKEN_COLOR,
  callFieldCatalog,
  callFieldCommit,
  callFieldDayOffsetText,
  callFieldDayOffsetTitle,
  callFieldDecorate,
  callFieldEditText,
  callFieldInvalidMessage,
  callFieldPreview,
  callFieldRestDisplay,
  callFieldRestState,
  callFieldSerialize,
  callFieldSuggestions,
} from '../callTimeFieldAdapter';
import {
  INVALID_CALL_DRAFT_MESSAGE,
  callRefKey,
  callRefOptions,
  deptCallToken,
  findCallRefTokens,
  resolveCallDraft,
  resolveCallTimeExpression,
  type CallRefContext,
  type CallRefOption,
} from '../callTimes';

const DEPTS = ['Camera', 'Camera & Lighting / Grip-1'] as const;
const refOptions = callRefOptions([...DEPTS]);
const [dayOption, cameraOption, gripOption] = refOptions as [
  CallRefOption,
  CallRefOption,
  CallRefOption,
];
const cameraToken = deptCallToken('Camera');
const gripToken = deptCallToken('Camera & Lighting / Grip-1');

const dayContext: CallRefContext = {
  dayCall: '08:00',
  precalls: {
    Camera: '@day - 30m',
    'Camera & Lighting / Grip-1': '@day + 15m',
  },
  departments: [...DEPTS],
};

const cyclicContext: CallRefContext = {
  dayCall: '07:00',
  precalls: {
    Camera: '@dept:Sound - 30m',
    Sound: '@dept:Camera - 30m',
  },
  departments: ['Camera', 'Sound'],
};

function expectFailure(result: { ok: boolean }): {
  ok: false;
  error: string;
  issue?: { code: string; message: string };
} {
  if (result.ok) throw new Error('Expected a failed call-field result');
  return result as { ok: false; error: string; issue?: { code: string; message: string } };
}

function suggest(provider: ReturnType<typeof callFieldSuggestions>, draft: string, caret = draft.length) {
  return provider({
    draft,
    caret,
    fragment: { start: 0, end: caret, text: '' },
    empty: draft.length === 0,
  });
}

describe('callFieldRestDisplay / rest state', () => {
  it('prefers the resolved clock, then readable labels, then raw value', () => {
    expect(callFieldRestDisplay({
      value: '@day - 30m',
      resolvedTime: '07:30',
      refOptions,
      expressionEnabled: true,
    })).toBe('07:30');
    expect(callFieldRestDisplay({
      value: '@day - 30m',
      refOptions,
      expressionEnabled: true,
    })).toBe('[Crew call] - 30m');
    expect(callFieldRestDisplay({
      value: `${cameraToken} - 10m`,
      refOptions,
      expressionEnabled: true,
    })).toBe('[Camera · Call time] - 10m');
    expect(callFieldRestDisplay({
      value: '@day - 30m',
      refOptions,
      expressionEnabled: false,
    })).toBe('@day - 30m');
    expect(callFieldRestDisplay({ value: '' })).toBe('');
    expect(callFieldEditText(`${cameraToken}`, refOptions, true)).toBe('[Camera · Call time]');
    expect(callFieldEditText(`${cameraToken}`, refOptions, false)).toBe(cameraToken);
  });

  it('maps unknown department tokens to the engine fallback label when expressions are on', () => {
    expect(callFieldRestDisplay({
      value: '@dept:Unknown',
      refOptions: [],
      expressionEnabled: true,
    })).toBe('[Unknown call]');
  });

  it('formats midnight day-offset labels and titles', () => {
    expect(callFieldDayOffsetText(1)).toBe('+1d');
    expect(callFieldDayOffsetText(-2)).toBe('-2d');
    expect(callFieldDayOffsetText(0)).toBe('');
    expect(callFieldDayOffsetText(undefined)).toBe('');
    expect(callFieldDayOffsetTitle(1)).toBe('Next day');
    expect(callFieldDayOffsetTitle(-1)).toBe('Previous day');
    expect(callFieldDayOffsetTitle(0)).toBeUndefined();
    expect(callFieldDayOffsetTitle(undefined)).toBeUndefined();
    expect(callFieldInvalidMessage()).toBe(CALL_FIELD_INVALID_MESSAGE);
    expect(CALL_FIELD_INVALID_MESSAGE).toBe(INVALID_CALL_DRAFT_MESSAGE);
  });

  it('derives override, formula cue and day offset for the resting field', () => {
    const rest = callFieldRestState({
      value: '@day - 30m',
      resolvedTime: '23:45',
      refOptions,
      expressionEnabled: true,
      expressionContext: { dayCall: '00:15', precalls: {}, departments: [] },
    });
    expect(rest).toEqual({
      display: '23:45',
      editText: '[Crew call] - 30m',
      hasOverride: true,
      formulaCue: true,
      dayOffset: -1,
      dayOffsetText: '-1d',
      dayOffsetTitle: 'Previous day',
    });

    const explicit = callFieldRestState({
      value: '08:00',
      refOptions,
      expressionEnabled: true,
      resolvedDayOffset: 1,
    });
    expect(explicit.formulaCue).toBe(false);
    expect(explicit.hasOverride).toBe(true);
    expect(explicit.dayOffset).toBe(1);
    expect(explicit.dayOffsetText).toBe('+1d');
    expect(explicit.dayOffsetTitle).toBe('Next day');

    const empty = callFieldRestState({ value: '', refOptions });
    expect(empty.display).toBe('');
    expect(empty.editText).toBe('');
    expect(empty.hasOverride).toBe(false);
    expect(empty.formulaCue).toBe(false);
    expect(empty.dayOffset).toBe(0);
    expect(empty.dayOffsetText).toBe('');
    expect(empty.dayOffsetTitle).toBeUndefined();
  });
});

describe('callFieldSuggestions', () => {
  it('filters after `[` and replaces the typed bracket query with the readable label', () => {
    const provider = callFieldSuggestions({ refOptions });
    const draft = '[grip';
    const result = suggest(provider, draft);
    expect(result).not.toBeNull();
    expect(result!.items).toEqual([{
      id: callRefKey(gripOption.ref),
      label: 'Camera & Lighting / Grip-1 · Call time',
      insert: '[Camera & Lighting / Grip-1 · Call time] ',
      replaceRange: { start: 0, end: draft.length },
      group: CALL_FIELD_GROUP_KEY,
    }]);
    expect(result!.groups).toEqual([{ key: CALL_FIELD_GROUP_KEY, label: CALL_FIELD_GROUP_LABEL }]);
    expect(result!.browseAll).toBe(false);
    expect(result!.highlightOnOpen).toBe(true);
    expect(result!.query).toBe('');

    // Mid-draft: only the token before the caret is replaced.
    const midDraft = '@grip - 30m';
    const mid = suggest(provider, midDraft, 5);
    expect(mid!.items.map(item => item.id)).toEqual([callRefKey(gripOption.ref)]);
    expect(mid!.items[0].replaceRange).toEqual({ start: 0, end: 5 });
    expect(mid!.items[0].insert).toBe('[Camera & Lighting / Grip-1 · Call time] ');
  });

  it('filters after `@` with the same token semantics as TimeField', () => {
    const provider = callFieldSuggestions({ refOptions });
    const result = suggest(provider, '@crew');
    expect(result!.items).toEqual([{
      id: 'day',
      label: 'Crew call',
      insert: '[Crew call] ',
      replaceRange: { start: 0, end: 5 },
      group: CALL_FIELD_GROUP_KEY,
    }]);
    expect(result!.browseAll).toBe(false);
    expect(result!.highlightOnOpen).toBe(true);

    // Bare `@` → all options, browse state.
    const bare = suggest(provider, '@');
    expect(bare!.items).toHaveLength(refOptions.length);
    expect(bare!.browseAll).toBe(true);
    expect(bare!.highlightOnOpen).toBe(false);
    expect(bare!.items.every(item => item.replaceRange?.start === 0 && item.replaceRange?.end === 1)).toBe(true);

    // No matching label → no menu.
    expect(suggest(provider, '@zzz')).toBeNull();
  });

  it('browses all options grouped on an empty draft', () => {
    const provider = callFieldSuggestions({ refOptions });
    const result = suggest(provider, '');
    expect(result).not.toBeNull();
    expect(result!.items).toHaveLength(refOptions.length);
    expect(result!.items.map(item => item.id)).toEqual(['day', 'dept:Camera', 'dept:Camera & Lighting / Grip-1']);
    expect(result!.items.every(item => item.group === CALL_FIELD_GROUP_KEY)).toBe(true);
    expect(result!.items.every(item => item.replaceRange?.start === 0 && item.replaceRange?.end === 0)).toBe(true);
    expect(result!.items[0].insert).toBe('[Crew call] ');
    expect(result!.groups).toEqual([{ key: CALL_FIELD_GROUP_KEY, label: CALL_FIELD_GROUP_LABEL }]);
    expect(result!.browseAll).toBe(true);
    expect(result!.browseExpanded).toBe(true);
    expect(result!.highlightOnOpen).toBe(false);
  });

  it('is assignable to the kit FormulaSuggestionProvider shape', () => {
    const kitProvider: FormulaSuggestionProvider = callFieldSuggestions({ refOptions });
    const result = kitProvider({
      draft: '',
      caret: 0,
      fragment: { start: 0, end: 0, text: '' },
      empty: true,
    });
    expect(result?.items.map(item => item.id)).toEqual(['day', 'dept:Camera', 'dept:Camera & Lighting / Grip-1']);
  });

  it('stays closed outside token/empty contexts and with no options', () => {
    const provider = callFieldSuggestions({ refOptions });
    expect(suggest(provider, 'hello')).toBeNull();
    expect(suggest(provider, '08:00')).toBeNull();
    expect(suggest(provider, '7:30 - 30m')).toBeNull();
    expect(callFieldSuggestions({ refOptions: [] })({
      draft: '',
      caret: 0,
      fragment: { start: 0, end: 0, text: '' },
      empty: true,
    })).toBeNull();
  });
});

describe('callFieldPreview', () => {
  it('returns null for empty drafts and the leading `=` marker alone', () => {
    const preview = callFieldPreview({ refOptions, expressionContext: dayContext });
    expect(preview('')).toBeNull();
    expect(preview('   ')).toBeNull();
    expect(preview('=')).toBeNull();
    expect(preview('  =  ')).toBeNull();
  });

  it('previews resolved clocks through readable labels and canonical tokens', () => {
    const preview = callFieldPreview({ refOptions, expressionContext: dayContext });
    expect(preview('@day - 30m')).toEqual({ result: '→ 07:30' });
    expect(preview('[Camera · Call time] - 10m')).toEqual({ result: '→ 07:20' });
    expect(preview(`[${gripOption.label}] + 5m`)).toEqual({ result: '→ 08:20' });
    expect(preview('=[Crew call] - 30m')).toEqual({ result: '→ 07:30' });
    expect(preview('7:30')).toEqual({ result: '→ 07:30' });
    expect(preview('-15m')).toEqual({ result: '→ 07:45' });
  });

  it('annotates midnight carries with ±Nd in the preview text', () => {
    const prev = callFieldPreview({
      refOptions,
      expressionContext: { dayCall: '00:15', precalls: {}, departments: [] },
    });
    expect(prev('@day - 30m')).toEqual({ result: '→ 23:45 -1d' });
    const next = callFieldPreview({
      refOptions,
      expressionContext: { dayCall: '23:45', precalls: {}, departments: [] },
    });
    expect(next('@day + 30m')).toEqual({ result: '→ 00:15 +1d' });
  });

  it('returns the issue message as both result and error for cycles, missing sources, two clocks and unknown labels', () => {
    const cyclic = callFieldPreview({ refOptions, expressionContext: cyclicContext });
    const cycle = cyclic('@dept:Camera');
    expect(cycle).not.toBeNull();
    expect(cycle!.result).toBe(cycle!.error);
    expect(cycle!.error).toContain('Camera → Sound → Camera');
    expect((cycle as { result: string }).result).toContain('Call reference cycle');

    const missing = callFieldPreview({
      refOptions,
      expressionContext: { dayCall: '07:00', precalls: {}, departments: ['Camera'] },
    })('@dept:Unknown - 20m');
    expect(missing!.result).toBe(missing!.error);
    expect(missing!.error).toContain('Unknown');

    const twoClocks = callFieldPreview({ refOptions, expressionContext: dayContext })('7:30 + 8:00');
    expect(twoClocks!.result).toBe(twoClocks!.error);
    expect(twoClocks!.error).toContain('one clock source');

    const unknownLabel = callFieldPreview({ refOptions, expressionContext: dayContext })('[Nope · Call time] - 30m');
    expect(unknownLabel).toEqual({
      result: 'Unknown call reference “[Nope · Call time]”.',
      error: 'Unknown call reference “[Nope · Call time]”.',
    });
  });

  it('uses resolveExpression when provided and receives canonical raw text', () => {
    const seen: string[] = [];
    const preview = callFieldPreview({
      refOptions,
      expressionContext: dayContext,
      resolveExpression: raw => {
        seen.push(raw);
        return raw === `${cameraToken} - 10m`
          ? { status: 'clock', time: '06:00' }
          : { status: 'error', issue: { code: 'invalid-expression', message: 'Custom issue' } };
      },
    });
    expect(preview('=[Camera · Call time] - 10m')).toEqual({ result: '→ 06:00' });
    expect(seen).toEqual([`${cameraToken} - 10m`]);
    expect(preview('08:00')).toEqual({ result: 'Custom issue', error: 'Custom issue' });
  });

  it('supports neutral/template resolvers and relative/empty results', () => {
    const neutral = callFieldPreview({
      refOptions,
      resolveExpression: () => ({ status: 'clock' }),
    });
    expect(neutral('[Crew call] - 30m')).toBeNull();

    const relative = callFieldPreview({
      refOptions,
      resolveExpression: () => ({ status: 'relative', minutes: -30 }),
    });
    expect(relative('-30m')).toBeNull();

    const empty = callFieldPreview({
      refOptions,
      resolveExpression: () => ({ status: 'empty' }),
    });
    expect(empty('7:30')).toBeNull();

    // No host resolver or context → valid drafts preview nothing; label
    // errors are still surfaced from serialization.
    const noContext = callFieldPreview({ refOptions });
    expect(noContext('@day - 30m')).toBeNull();
    expect(noContext('[Nope]')).toEqual({
      result: 'Unknown call reference “[Nope]”.',
      error: 'Unknown call reference “[Nope]”.',
    });
  });
});

describe('callFieldDecorate', () => {
  it('decorates readable label tokens known to refOptions', () => {
    const draft = '[Camera · Call time] - 30m';
    const decorate = callFieldDecorate({ refOptions });
    const token = '[Camera · Call time]';
    expect(decorate(draft)).toEqual([{
      start: 0,
      end: token.length,
      id: 'dept:Camera',
      className: CALL_FIELD_TOKEN_CLASS,
      color: CALL_FIELD_TOKEN_COLOR,
      backgroundColor: CALL_FIELD_TOKEN_BACKGROUND,
      title: cameraToken,
    }]);
    // Case-insensitive label match + day aliases.
    expect(decorate('[crew call] - 30m')[0]).toMatchObject({ id: 'day', title: '@day' });
    expect(decorate('[Day call] - 30m')[0]).toMatchObject({ id: 'day', title: '@day' });
  });

  it('decorates raw @day and @dept: tokens including encoded department ids', () => {
    const draft = '@day - @dept:Camera + 10m';
    const decorate = callFieldDecorate({ refOptions });
    const tokenStart = draft.indexOf('@dept:Camera');
    expect(decorate(draft)).toEqual([
      {
        start: 0,
        end: 4,
        id: 'day',
        className: CALL_FIELD_TOKEN_CLASS,
        color: CALL_FIELD_TOKEN_COLOR,
        backgroundColor: CALL_FIELD_TOKEN_BACKGROUND,
        title: 'Crew call',
      },
      {
        start: tokenStart,
        end: tokenStart + '@dept:Camera'.length,
        id: 'dept:Camera',
        className: CALL_FIELD_TOKEN_CLASS,
        color: CALL_FIELD_TOKEN_COLOR,
        backgroundColor: CALL_FIELD_TOKEN_BACKGROUND,
        title: cameraOption.label,
      },
    ]);

    const gripDraft = `${gripToken} - 30m`;
    expect(decorate(gripDraft)).toEqual([{
      start: 0,
      end: gripToken.length,
      id: callRefKey(gripOption.ref),
      className: CALL_FIELD_TOKEN_CLASS,
      color: CALL_FIELD_TOKEN_COLOR,
      backgroundColor: CALL_FIELD_TOKEN_BACKGROUND,
      title: gripOption.label,
    }]);
    expect(gripToken).not.toMatch(/[ -]/);
  });

  it('leaves unknown [Label] text undecorated and decorates mixed readable+raw tokens deterministically', () => {
    const decorate = callFieldDecorate({ refOptions });
    expect(decorate('[Nope] - 30m')).toEqual([]);
    expect(decorate('')).toEqual([]);
    expect(decorate('7:30 - 30m')).toEqual([]);

    const mixed = '[Crew call] - @day';
    const dayStart = mixed.indexOf('@day');
    const ranges = decorate(mixed).map(decoration => ({
      start: decoration.start,
      end: decoration.end,
      id: decoration.id,
    }));
    expect(ranges).toEqual([
      { start: 0, end: '[Crew call]'.length, id: 'day' },
      { start: dayStart, end: dayStart + 4, id: 'day' },
    ]);

    // Raw tokens still decorate even when their department is not in refOptions.
    const unknown = decorate('@dept:Unknown - 10m');
    expect(unknown).toHaveLength(1);
    expect(unknown[0]).toMatchObject({
      start: 0,
      end: '@dept:Unknown'.length,
      id: 'dept:Unknown',
      title: 'Unknown call reference',
    });
    // `@daylight` is not a token (word boundary shared with the engine).
    expect(decorate('@daylight')).toEqual([]);
  });
});

describe('callFieldCatalog', () => {
  it('maps call references to grouped browser catalog entries with readable inserts', () => {
    const entries = callFieldCatalog({ refOptions });
    expect(entries).toHaveLength(3);
    expect(entries[0]).toEqual({
      key: 'day',
      kind: 'reference',
      label: 'Crew call',
      category: CALL_FIELD_CATALOG_CATEGORY,
      detail: 'Day general call',
      insert: '[Crew call] ',
      keywords: 'call time crew call day general call @day',
    });
    expect(entries[1]).toMatchObject({
      key: 'dept:Camera',
      kind: 'reference',
      label: 'Camera · Call time',
      category: 'Call references',
      detail: 'Department call',
      insert: '[Camera · Call time] ',
    });
    expect(entries[1].keywords).toContain('Camera');
    expect(entries[1].keywords).toContain(cameraToken);
    expect(entries[2].key).toBe('dept:Camera & Lighting / Grip-1');
    expect(entries[2].insert).toBe('[Camera & Lighting / Grip-1 · Call time] ');
    expect(entries[2].keywords).toContain(gripToken);
    expect(callFieldCatalog({ refOptions: [] })).toEqual([]);
  });
});

describe('callFieldSerialize / callFieldCommit', () => {
  it('serializes readable labels to canonical tokens and strips `=` without storing labels', () => {
    expect(callFieldSerialize('  [Crew call] - 30m  ', refOptions)).toEqual({ ok: true, raw: '@day - 30m' });
    expect(callFieldSerialize('=[Camera · Call time] - 10m', refOptions)).toEqual({
      ok: true,
      raw: `${cameraToken} - 10m`,
    });
    const serialized = callFieldSerialize('[Camera & Lighting / Grip-1 · Call time] + 5m', refOptions);
    expect(serialized).toEqual({ ok: true, raw: `${gripToken} + 5m` });
    if (serialized.ok) {
      expect(serialized.raw).not.toContain('[');
      expect(serialized.raw).not.toContain('Call time');
    }
    // Legacy clocks/offsets and canonical raw tokens stay byte-compatible.
    expect(callFieldSerialize('7:30', refOptions)).toEqual({ ok: true, raw: '7:30' });
    expect(callFieldSerialize('=730', refOptions)).toEqual({ ok: true, raw: '730' });
    expect(callFieldSerialize('-30m', refOptions)).toEqual({ ok: true, raw: '-30m' });
    expect(callFieldSerialize('7:30 - 30m', refOptions)).toEqual({ ok: true, raw: '7:30 - 30m' });
    expect(callFieldSerialize('@day - 30m', refOptions)).toEqual({ ok: true, raw: '@day - 30m' });
    expect(callFieldSerialize('   ', refOptions)).toEqual({ ok: true, raw: '' });
  });

  it('rejects unknown bracket labels instead of storing them', () => {
    const result = callFieldSerialize('[Nope · Call time] - 30m', refOptions);
    expect(result).toEqual({
      ok: false,
      error: 'Unknown call reference “[Nope · Call time]”.',
      issue: { code: 'unknown-token', message: 'Unknown call reference “[Nope · Call time]”.' },
    });
    expect(result).not.toHaveProperty('raw');
  });

  it('commits valid label drafts through the expression context and reports changed', () => {
    const opts = { refOptions, expressionContext: dayContext };
    expect(callFieldCommit('  [Crew call] - 30m ', { ...opts, value: '@day - 30m' })).toEqual({
      ok: true,
      raw: '@day - 30m',
      changed: false,
    });
    expect(callFieldCommit('[Camera · Call time] - 10m', { ...opts, value: '@day - 30m' })).toEqual({
      ok: true,
      raw: `${cameraToken} - 10m`,
      changed: true,
    });
    expect(callFieldCommit('=[Crew call] - 30m', opts)).toEqual({
      ok: true,
      raw: '@day - 30m',
      changed: true,
    });
    expect(callFieldCommit('', { ...opts, value: '@day - 30m' })).toEqual({
      ok: true,
      raw: '',
      changed: true,
    });
    expect(callFieldCommit('', { ...opts, value: '' })).toEqual({
      ok: true,
      raw: '',
      changed: false,
    });
  });

  it('rejects invalid drafts, unknown labels and graph errors without committing', () => {
    const opts = { refOptions, expressionContext: dayContext, value: '@day - 30m' };
    const unknown = callFieldCommit('[Nope] - 30m', opts);
    expect(unknown).toMatchObject({ ok: false, error: 'Unknown call reference “[Nope]”.' });
    expect(unknown).not.toHaveProperty('raw');

    const cyclic = callFieldCommit('@dept:Camera', {
      refOptions,
      expressionContext: cyclicContext,
      value: '07:00',
    });
    const cyclicFailure = expectFailure(cyclic);
    expect(cyclicFailure.error).toContain('Camera → Sound → Camera');
    expect(cyclicFailure.issue?.code).toBe('cycle');

    const missing = callFieldCommit('@dept:Unknown - 20m', {
      refOptions,
      expressionContext: { dayCall: '07:00', precalls: {}, departments: ['Camera'] },
    });
    expect(expectFailure(missing).error).toContain('Unknown');

    const twoClocks = callFieldCommit('7:30 + 8:00', { refOptions, expressionContext: dayContext });
    expect(expectFailure(twoClocks).issue?.code).toBe('two-clocks');
  });

  it('prefers resolveExpression over the default engine and blocks host errors', () => {
    const seen: string[] = [];
    const ok = callFieldCommit('[Crew call] - 30m', {
      refOptions,
      expressionContext: cyclicContext,
      resolveExpression: raw => {
        seen.push(raw);
        return { status: 'clock', time: '09:00' };
      },
      value: '',
    });
    expect(ok).toEqual({ ok: true, raw: '@day - 30m', changed: true });
    expect(seen).toEqual(['@day - 30m']);

    const hostError = callFieldCommit('7:30', {
      refOptions,
      resolveExpression: () => ({
        status: 'error',
        issue: { code: 'invalid-expression', message: 'Host says no' },
      }),
    });
    expect(hostError).toEqual({
      ok: false,
      error: 'Host says no',
      issue: { code: 'invalid-expression', message: 'Host says no' },
    });

    // Neutral/template resolvers validate structurally (clock with no time) without blocking.
    expect(callFieldCommit('@day - 30m', {
      refOptions,
      resolveExpression: () => ({ status: 'clock' }),
    })).toEqual({ ok: true, raw: '@day - 30m', changed: true });
  });

  it('falls back to isValidTimeExpression when no resolver/context is configured', () => {
    expect(callFieldCommit('7:30', { refOptions, value: '08:00' })).toEqual({
      ok: true,
      raw: '7:30',
      changed: true,
    });
    expect(callFieldCommit('-30m', { refOptions })).toEqual({
      ok: true,
      raw: '-30m',
      changed: true,
    });
    expect(callFieldCommit('@day - 30m', { refOptions })).toEqual({
      ok: true,
      raw: '@day - 30m',
      changed: true,
    });
    expect(callFieldCommit('garbage', { refOptions })).toEqual({
      ok: false,
      error: CALL_FIELD_INVALID_MESSAGE,
      issue: { code: 'invalid-expression', message: CALL_FIELD_INVALID_MESSAGE },
    });
    // Unresolved bracket label still fails before syntax validation.
    expect(callFieldCommit('[Nope]', { refOptions }).ok).toBe(false);
  });

  it('keeps the plain non-expression field path on explicit expressionEnabled=false', () => {
    expect(callFieldCommit('  hello  ', {
      refOptions,
      expressionEnabled: false,
      value: 'hello',
    })).toEqual({ ok: true, raw: 'hello', changed: false });
    expect(callFieldCommit('  bye  ', {
      refOptions,
      expressionEnabled: false,
      value: 'hello',
    })).toEqual({ ok: true, raw: 'bye', changed: true });
  });
});

describe('callTimes shared helpers (resolveCallDraft / findCallRefTokens)', () => {
  it('findCallRefTokens reports ordered raw token ranges with decoded refs', () => {
    const draft = `@day - ${cameraToken} + 10m`;
    expect(findCallRefTokens(draft)).toEqual([
      { start: 0, end: 4, token: '@day', ref: { kind: 'day' } },
      {
        start: draft.indexOf(cameraToken),
        end: draft.indexOf(cameraToken) + cameraToken.length,
        token: cameraToken,
        ref: { kind: 'dept', dept: 'Camera' },
      },
    ]);
    expect(findCallRefTokens(`${gripToken} + 1h`)).toEqual([{
      start: 0,
      end: gripToken.length,
      token: gripToken,
      ref: { kind: 'dept', dept: 'Camera & Lighting / Grip-1' },
    }]);
    expect(findCallRefTokens('@daylight - 30m')).toEqual([]);
    expect(findCallRefTokens('@dept:%E0%A4%A')).toEqual([]);
    expect(findCallRefTokens('')).toEqual([]);
    // Repeated calls are deterministic (no shared lastIndex leak).
    expect(findCallRefTokens('@day')).toEqual(findCallRefTokens('@day'));
  });

  it('resolveCallDraft centralizes empty/invalid/graph validation', () => {
    expect(resolveCallDraft('')).toEqual({ status: 'empty' });
    expect(resolveCallDraft('   ')).toEqual({ status: 'empty' });
    expect(resolveCallDraft('-', { emptyValues: ['-'] })).toEqual({ status: 'empty' });
    expect(resolveCallDraft('garbage', { anchor: '08:00' })).toEqual({
      status: 'error',
      issue: { code: 'invalid-expression', message: INVALID_CALL_DRAFT_MESSAGE },
    });
    expect(resolveCallDraft('-30m', { anchor: '08:00' })).toMatchObject({ status: 'clock', time: '07:30' });
    expect(resolveCallDraft('@day - 30m', {
      anchor: '08:00',
      context: { dayCall: '08:00', precalls: {}, departments: [] },
    })).toMatchObject({ status: 'clock', time: '07:30' });

    // Host resolver errors flow through untouched.
    expect(resolveCallDraft('@dept:Camera', {
      resolve: () => ({ status: 'clock', time: '06:00' }),
    })).toEqual({ status: 'clock', time: '06:00' });
    expect(resolveCallDraft('@dept:Camera', {
      resolve: () => ({ status: 'error', issue: { code: 'cycle', message: 'Call reference cycle: A → B → A.' } }),
    })).toEqual({
      status: 'error',
      issue: { code: 'cycle', message: 'Call reference cycle: A → B → A.' },
    });
    // A resolved status with no clock becomes a missing-source error (never midnight).
    expect(resolveCallDraft('7:30', { resolve: () => ({ status: 'clock' }) })).toEqual({
      status: 'error',
      issue: { code: 'missing-source', message: 'The call time has no valid source.' },
    });
    expect(resolveCallDraft('7:30', {
      resolve: () => ({ status: 'relative', minutes: -30 }),
      missingMessage: 'Custom missing source.',
    })).toEqual({
      status: 'error',
      issue: { code: 'missing-source', message: 'Custom missing source.' },
    });
    // Default resolver with a relative draft and no anchor reports missing source.
    expect(resolveCallDraft('-30m')).toEqual({
      status: 'error',
      issue: { code: 'missing-source', message: 'The call time has no valid source.' },
    });
  });

  it('preserves engine resolution for reference tokens through resolveCallDraft', () => {
    const resolved = resolveCallDraft('@day - 30m', {
      anchor: '00:15',
      context: { dayCall: '00:15', precalls: {}, departments: [] },
    });
    expect(resolved).toMatchObject({ status: 'clock', time: '23:45', dayOffset: -1 });
    expect(resolveCallTimeExpression('@day - 30m', { dayCall: '00:15' })).toMatchObject({
      status: 'clock',
      time: '23:45',
      dayOffset: -1,
    });
  });
});
