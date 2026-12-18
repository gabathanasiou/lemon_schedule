import { describe, it, expect } from 'vitest';
import {
  parseTimeExpression,
  isValidTimeExpression,
  resolveCallExpression,
  resolveCrewCall,
  computeElementCallChain,
  describeCalculatedCallStage,
  describeCallStageOverride,
  DEFAULT_CALL_STAGES,
  DEFAULT_CATEGORY_STAGES,
  getCallTimeSettings,
  setElementCall,
} from '../callTimes';
import type { Project } from '../../types';

describe('parseTimeExpression', () => {
  it('parses absolute times', () => {
    expect(parseTimeExpression('7:30')).toEqual({ kind: 'absolute', time: '07:30' });
    expect(parseTimeExpression('730')).toEqual({ kind: 'absolute', time: '07:30' });
  });
  it('parses relative offsets with sign', () => {
    expect(parseTimeExpression('-1h')).toEqual({ kind: 'relative', minutes: -60 });
    expect(parseTimeExpression('+30m')).toEqual({ kind: 'relative', minutes: 30 });
  });
  it('is empty for blank / invalid / zero offsets', () => {
    for (const bad of ['', '   ', 'abc', '-0m', '+0m']) {
      expect(parseTimeExpression(bad)).toEqual({ kind: 'empty' });
    }
  });
  it('isValidTimeExpression mirrors emptiness', () => {
    expect(isValidTimeExpression('7:30')).toBe(true);
    expect(isValidTimeExpression('-45m')).toBe(true);
    expect(isValidTimeExpression('nope')).toBe(false);
    expect(isValidTimeExpression('')).toBe(false);
  });
});

describe('resolveCallExpression', () => {
  it('returns absolute times as-is', () => {
    expect(resolveCallExpression('7:30', '08:00')).toBe('07:30');
  });
  it('resolves relatives against the anchor', () => {
    expect(resolveCallExpression('-1h', '08:00')).toBe('07:00');
    expect(resolveCallExpression('+30m', '08:00')).toBe('08:30');
  });
  it('returns empty for missing/invalid', () => {
    expect(resolveCallExpression('', '08:00')).toBe('');
    expect(resolveCallExpression(undefined, '08:00')).toBe('');
    expect(resolveCallExpression('abc', '08:00')).toBe('');
  });
});

describe('resolveCrewCall', () => {
  it('override anchors on the department call (precall resolved on the day call)', () => {
    // day 08:00 → dept -15m = 07:45 → override -30m = 07:15
    expect(resolveCrewCall('-30m', '-15m', '08:00')).toBe('07:15');
    expect(resolveCrewCall('07:00', '-15m', '08:00')).toBe('07:00');
  });
  it('falls back to the department precall', () => {
    expect(resolveCrewCall(null, '-15m', '08:00')).toBe('07:45');
    expect(resolveCrewCall('', '-15m', '08:00')).toBe('07:45');
  });
  it('falls back to the day call', () => {
    expect(resolveCrewCall(null, null, '08:00')).toBe('08:00');
    expect(resolveCrewCall('garbage', 'garbage', '08:00')).toBe('08:00');
  });
});

describe('computeElementCallChain', () => {
  const keys = DEFAULT_CATEGORY_STAGES.cast; // pickup, arrive, hmua, costume, onSet

  it('walks backwards from the On Set anchor using each stage lead', () => {
    const out = computeElementCallChain(DEFAULT_CALL_STAGES, keys, '08:00');
    expect(out.onSet).toEqual({ time: '08:00', source: 'computed' });
    expect(out.costume.time).toBe('07:30');
    expect(out.hmua.time).toBe('06:30');
    expect(out.arrive.time).toBe('06:00');
    expect(out.pickup.time).toBe('05:00');
  });

  it('an absolute override pins that stage and re-bases earlier stages', () => {
    const out = computeElementCallChain(DEFAULT_CALL_STAGES, keys, '08:00', { hmua: '06:45' });
    expect(out.hmua).toEqual({ time: '06:45', source: 'override', expr: '06:45' });
    expect(out.arrive.time).toBe('06:15');
    expect(out.pickup.time).toBe('05:15');
    // stages after the override (toward the anchor) are unaffected
    expect(out.costume.time).toBe('07:30');
  });

  it('an absolute override on the anchor pins it and re-bases earlier stages', () => {
    const out = computeElementCallChain(DEFAULT_CALL_STAGES, keys, '08:00', { onSet: '09:15' });
    expect(out.onSet).toEqual({ time: '09:15', source: 'override', expr: '09:15' });
    expect(out.costume.time).toBe('08:45');
    expect(out.hmua.time).toBe('07:45');
    expect(out.arrive.time).toBe('07:15');
    expect(out.pickup.time).toBe('06:15');
  });

  it('a relative override on the anchor measures from the first-scene call and re-bases earlier stages', () => {
    const out = computeElementCallChain(DEFAULT_CALL_STAGES, keys, '08:00', { onSet: '+30m' });
    expect(out.onSet).toEqual({ time: '08:30', source: 'override', expr: '+30m' });
    expect(out.costume.time).toBe('08:00');
    expect(out.hmua.time).toBe('07:00');
    expect(out.arrive.time).toBe('06:30');
    expect(out.pickup.time).toBe('05:30');
  });

  it('an unparseable anchor override falls back to the first-scene call', () => {
    const out = computeElementCallChain(DEFAULT_CALL_STAGES, keys, '08:00', { onSet: 'banana' });
    expect(out.onSet).toEqual({ time: '08:00', source: 'computed' });
    expect(out.pickup.time).toBe('05:00');
  });

  it('returns {} when the category has no configured stages', () => {
    expect(computeElementCallChain(DEFAULT_CALL_STAGES, [], '08:00')).toEqual({});
  });

  it('a middle-stage relative override shifts that stage and all earlier stages via their leads', () => {
    const out = computeElementCallChain(DEFAULT_CALL_STAGES, keys, '08:00', { costume: '+2h' });
    expect(out.onSet).toEqual({ time: '08:00', source: 'computed' });
    expect(out.costume).toEqual({ time: '10:00', source: 'override', expr: '+2h' });
    expect(out.hmua).toEqual({ time: '09:00', source: 'computed', expr: undefined });
    expect(out.arrive).toEqual({ time: '08:30', source: 'computed', expr: undefined });
    expect(out.pickup).toEqual({ time: '07:30', source: 'computed', expr: undefined });
  });
});

describe('getCallTimeSettings', () => {
  it('falls back to the built-in stages/category map', () => {
    const s = getCallTimeSettings({} as Project);
    expect(s.stages).toEqual(DEFAULT_CALL_STAGES);
    expect(s.categoryStages.cast).toEqual(DEFAULT_CATEGORY_STAGES.cast);
  });
});

describe('setElementCall', () => {
  it('sets, then clears back to undefined', () => {
    const set = setElementCall(undefined, 'cast', '1', 'hmua', '06:45');
    expect(set).toEqual({ cast: { '1': { hmua: '06:45' } } });
    const cleared = setElementCall(set, 'cast', '1', 'hmua', '');
    expect(cleared).toBeUndefined();
  });
  it('stores a middle-stage relative override and recomputes back to defaults when cleared', () => {
    const set = setElementCall(undefined, 'cast', '1', 'costume', '+2h');
    expect(set).toEqual({ cast: { '1': { costume: '+2h' } } });
    const overridden = computeElementCallChain(DEFAULT_CALL_STAGES, DEFAULT_CATEGORY_STAGES.cast, '08:00', set!.cast['1']);
    expect(overridden.costume).toEqual({ time: '10:00', source: 'override', expr: '+2h' });
    expect(overridden.pickup.time).toBe('07:30');

    const cleared = setElementCall(set, 'cast', '1', 'costume', '');
    expect(cleared).toBeUndefined();
    const defaults = computeElementCallChain(DEFAULT_CALL_STAGES, DEFAULT_CATEGORY_STAGES.cast, '08:00', cleared?.cast['1']);
    expect(defaults.costume).toEqual({ time: '07:30', source: 'computed', expr: undefined });
    expect(defaults.pickup.time).toBe('05:00');
  });
  it('keeps other stages when clearing one', () => {
    const set = setElementCall(undefined, 'cast', '1', 'hmua', '06:45');
    const withArrive = setElementCall(set, 'cast', '1', 'arrive', '06:15');
    const cleared = setElementCall(withArrive, 'cast', '1', 'hmua', '');
    expect(cleared).toEqual({ cast: { '1': { arrive: '06:15' } } });
  });
  it('never stores an unparseable expression (clears like a blank)', () => {
    expect(setElementCall(undefined, 'cast', '1', 'onSet', 'banana')).toBeUndefined();
    const set = setElementCall(undefined, 'cast', '1', 'onSet', '+30m');
    expect(set).toEqual({ cast: { '1': { onSet: '+30m' } } });
    expect(setElementCall(set, 'cast', '1', 'onSet', 'banana')).toBeUndefined();
  });
});

describe('describeCalculatedCallStage', () => {
  const keys = DEFAULT_CATEGORY_STAGES.cast;

  it('describes the default stage chain leads in plain words', () => {
    expect(describeCalculatedCallStage(DEFAULT_CALL_STAGES, keys, 'pickup')).toBe('1h before Arrive');
    expect(describeCalculatedCallStage(DEFAULT_CALL_STAGES, keys, 'arrive')).toBe('30m before HMU');
    expect(describeCalculatedCallStage(DEFAULT_CALL_STAGES, keys, 'hmua')).toBe('1h before Costume');
    expect(describeCalculatedCallStage(DEFAULT_CALL_STAGES, keys, 'costume')).toBe('30m before On Set');
    expect(describeCalculatedCallStage(DEFAULT_CALL_STAGES, keys, 'onSet')).toBe('First scene call');
  });

  it('describes positive leads and multi-part durations', () => {
    const stages = [
      { key: 'early', label: 'Early', abbrev: 'E', lead: '+30m' },
      { key: 'magic', label: 'Magic Hour', abbrev: 'MH', lead: '-1h 30m' },
      { key: 'anchor', label: 'Camera', abbrev: 'Cam' },
    ];
    expect(describeCalculatedCallStage(stages, ['early', 'magic', 'anchor'], 'early')).toBe('30m after Magic Hour');
    expect(describeCalculatedCallStage(stages, ['early', 'magic', 'anchor'], 'magic')).toBe('1h 30m before Camera');
  });

  it('describes a stage with no lead as the same time as the next stage', () => {
    const stages = [
      { key: 'noLead', label: 'No Lead', abbrev: 'NL' },
      { key: 'anchor', label: 'On Set', abbrev: 'OnSet' },
    ];
    expect(describeCalculatedCallStage(stages, ['noLead', 'anchor'], 'noLead')).toBe('Same as On Set');
  });

  it('follows configured stage order, not the category key order', () => {
    const stages = [
      { key: 'a', label: 'A Team', abbrev: 'A', lead: '-20m' },
      { key: 'b', label: 'B Team', abbrev: 'B', lead: '-10m' },
      { key: 'c', label: 'C Team', abbrev: 'C' },
    ];
    // Configured order is a → b → c regardless of stageKeys ordering.
    expect(describeCalculatedCallStage(stages, ['c', 'a', 'b'], 'a')).toBe('20m before B Team');
    expect(describeCalculatedCallStage(stages, ['c', 'a', 'b'], 'b')).toBe('10m before C Team');
    expect(describeCalculatedCallStage(stages, ['c', 'a', 'b'], 'c')).toBe('First scene call');
  });

  it('uses a neutral fallback for unknown stages and unparseable leads', () => {
    expect(describeCalculatedCallStage(DEFAULT_CALL_STAGES, keys, 'unknown')).toBe('Calculated');
    const badLead = [
      { key: 'x', label: 'X', abbrev: 'X', lead: 'soon' },
      { key: 'anchor', label: 'On Set', abbrev: 'OnSet' },
    ];
    expect(describeCalculatedCallStage(badLead, ['x', 'anchor'], 'x')).toBe('Calculated');
  });
});

describe('bare duration expressions', () => {
  it('bare durations with h/m units mean before (negative relative)', () => {
    expect(parseTimeExpression('2h')).toEqual({ kind: 'relative', minutes: -120 });
    expect(parseTimeExpression('2h30')).toEqual({ kind: 'relative', minutes: -150 });
    expect(parseTimeExpression('2h 30m')).toEqual({ kind: 'relative', minutes: -150 });
    expect(parseTimeExpression('30m')).toEqual({ kind: 'relative', minutes: -30 });
    expect(parseTimeExpression('1h 30m')).toEqual({ kind: 'relative', minutes: -90 });
  });

  it('keeps explicit signs signed', () => {
    expect(parseTimeExpression('+2h')).toEqual({ kind: 'relative', minutes: 120 });
    expect(parseTimeExpression('-2h')).toEqual({ kind: 'relative', minutes: -120 });
    expect(parseTimeExpression('+30m')).toEqual({ kind: 'relative', minutes: 30 });
  });

  it('keeps absolute clock formats absolute', () => {
    expect(parseTimeExpression('12.30')).toEqual({ kind: 'absolute', time: '12:30' });
    expect(parseTimeExpression('12:30')).toEqual({ kind: 'absolute', time: '12:30' });
    expect(parseTimeExpression('1230')).toEqual({ kind: 'absolute', time: '12:30' });
    expect(parseTimeExpression('7:30am')).toEqual({ kind: 'absolute', time: '07:30' });
  });

  it('zero and invalid bare expressions remain empty', () => {
    for (const bad of ['0m', '0h', '0h 0m', 'hm', 'abc']) {
      expect(parseTimeExpression(bad)).toEqual({ kind: 'empty' });
    }
  });

  it('resolves bare durations before the anchor', () => {
    expect(resolveCallExpression('2h', '08:00')).toBe('06:00');
    expect(resolveCallExpression('30m', '08:00')).toBe('07:30');
    expect(resolveCallExpression('+30m', '08:00')).toBe('08:30');
    expect(resolveCallExpression('12.30', '08:00')).toBe('12:30');
  });

  it('a bare stage override shifts earlier stages while the anchor is unchanged', () => {
    const keys = DEFAULT_CATEGORY_STAGES.cast;
    const out = computeElementCallChain(DEFAULT_CALL_STAGES, keys, '08:00', { costume: '2h' });
    expect(out.onSet).toEqual({ time: '08:00', source: 'computed' });
    expect(out.costume).toEqual({ time: '06:00', source: 'override', expr: '2h' });
    expect(out.hmua.time).toBe('05:00');
    expect(out.arrive.time).toBe('04:30');
    expect(out.pickup.time).toBe('03:30');
  });

  it('a bare anchor override measures before the first scene call and re-bases earlier stages', () => {
    const keys = DEFAULT_CATEGORY_STAGES.cast;
    const out = computeElementCallChain(DEFAULT_CALL_STAGES, keys, '08:00', { onSet: '30m' });
    expect(out.onSet).toEqual({ time: '07:30', source: 'override', expr: '30m' });
    expect(out.costume.time).toBe('07:00');
    expect(out.pickup.time).toBe('04:30');
  });

  it('setElementCall accepts a bare duration raw and clears it', () => {
    const set = setElementCall(undefined, 'cast', '1', 'costume', '2h');
    expect(set).toEqual({ cast: { '1': { costume: '2h' } } });
    expect(setElementCall(set, 'cast', '1', 'costume', '')).toBeUndefined();
    expect(setElementCall(undefined, 'cast', '1', 'costume', '0m')).toBeUndefined();
  });
});

describe('describeCallStageOverride', () => {
  const keys = DEFAULT_CATEGORY_STAGES.cast;

  it('describes relative overrides in plain words before/after the next stage', () => {
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', '2h')).toBe('2h before On Set');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'hmua', '-30m')).toBe('30m before Costume');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', '+30m')).toBe('30m after On Set');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'hmua', '2h30')).toBe('2h 30m before Costume');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'hmua', '+1h 30m')).toBe('1h 30m after Costume');
  });

  it('describes anchor-stage overrides relative to the first scene call', () => {
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'onSet', '+30m')).toBe('30m after first scene call');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'onSet', '30m')).toBe('30m before first scene call');
  });

  it('follows configured stage order', () => {
    const stages = [
      { key: 'a', label: 'A Team', abbrev: 'A' },
      { key: 'b', label: 'B Team', abbrev: 'B' },
      { key: 'c', label: 'C Team', abbrev: 'C' },
    ];
    expect(describeCallStageOverride(stages, ['c', 'a', 'b'], 'a', '20m')).toBe('20m before B Team');
    expect(describeCallStageOverride(stages, ['c', 'a', 'b'], 'b', '+10m')).toBe('10m after C Team');
    expect(describeCallStageOverride(stages, ['c', 'a', 'b'], 'c', '10m')).toBe('10m before first scene call');
  });

  it('only an actual absolute clock override is a Custom value', () => {
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', '12.30')).toBe('Custom value');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', '7:30am')).toBe('Custom value');
  });

  it('falls back for unknown/invalid, and to the calculated description for blank/zero', () => {
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'unknown', '2h')).toBe('Custom value');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', 'banana')).toBe('Custom value');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', '')).toBe('30m before On Set');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', '0m')).toBe('30m before On Set');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'onSet', '')).toBe('First scene call');
  });

  it('treats absolute midnight clocks 0/00 as Custom value overrides', () => {
    expect(parseTimeExpression('0')).toEqual({ kind: 'absolute', time: '00:00' });
    expect(parseTimeExpression('00')).toEqual({ kind: 'absolute', time: '00:00' });
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', '0')).toBe('Custom value');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', '00')).toBe('Custom value');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'onSet', '0')).toBe('Custom value');
  });

  it('keeps zero-offset relative forms as calculated fallbacks', () => {
    for (const zero of ['0m', '0h', '+0m', '-0m', '0h 0m']) {
      expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'costume', zero)).toBe('30m before On Set');
      expect(describeCallStageOverride(DEFAULT_CALL_STAGES, keys, 'onSet', zero)).toBe('First scene call');
    }
  });
});

describe('live call expressions (roadmap 479)', () => {
  it('resolves a department call against the day call and an element stage against a department', async () => {
    // Imported here so the legacy describe blocks above stay untouched.
    const {
      DAY_CALL_TOKEN, deptCallToken, resolveCallTimeExpression, resolveDepartmentCalls,
      resolveCrewCall, formatCallExpressionDisplay, serializeCallExpressionDisplay, callRefOptions,
      isValidTimeExpression, isCallFormulaExpression,
    } = await import('../callTimes');
    expect(DAY_CALL_TOKEN).toBe('@day');
    const cameraToken = deptCallToken('Camera');
    expect(cameraToken).not.toContain(' ');
    expect(resolveCallTimeExpression(`${cameraToken} - 20m`, {
      context: { dayCall: '07:00', precalls: { Camera: '@day - 30m' }, departments: ['Camera'] },
    })).toMatchObject({ status: 'clock', time: '06:10' });
    expect(resolveCallTimeExpression(`${cameraToken} - 20m`, {
      context: { dayCall: '08:00', precalls: { Camera: '@day - 30m' }, departments: ['Camera'] },
    })).toMatchObject({ status: 'clock', time: '07:10' });

    const context = (dayCall: string) => ({
      dayCall,
      precalls: { Camera: '@day - 30m' },
      departments: ['Camera'],
    });
    const at7 = computeElementCallChain(
      DEFAULT_CALL_STAGES,
      ['pickup', 'onSet'],
      '09:00',
      { pickup: `${cameraToken} - 20m` },
      context('07:00'),
    );
    expect(at7.onSet.time).toBe('09:00');
    expect(at7.pickup).toEqual({ time: '06:10', source: 'override', expr: `${cameraToken} - 20m` });
    const at8 = computeElementCallChain(
      DEFAULT_CALL_STAGES,
      ['pickup', 'onSet'],
      '09:00',
      { pickup: `${cameraToken} - 20m` },
      context('08:00'),
    );
    expect(at8.pickup.time).toBe('07:10');

    // Legacy relative offsets inside the same helper still anchor on the parent stage.
    expect(resolveCrewCall('-30m', '@day - 30m', '07:00', context('07:00'))).toBe('06:00');
    expect(resolveDepartmentCalls({ Camera: '@day - 30m', Sound: `${cameraToken} + 15m` }, '07:00', ['Camera', 'Sound']).Sound.time).toBe('06:45');
  });

  it('reports cycles with the offending path and never invents midnight for a missing source', async () => {
    const {
      resolveDepartmentCalls, resolveCallTimeExpression, resolveCrewCall, deptCallToken,
    } = await import('../callTimes');
    const resolved = resolveDepartmentCalls(
      { Camera: '@dept:Lighting - 30m', Lighting: '@dept:Camera - 30m' },
      '07:00',
      ['Camera', 'Lighting'],
    );
    expect(resolved.Camera.time).toBe('');
    expect(resolved.Camera.issue?.code).toBe('cycle');
    expect(resolved.Camera.issue?.path).toEqual(['Camera', 'Lighting', 'Camera']);
    expect(resolved.Camera.issue?.message).toContain('Camera → Lighting → Camera');

    const missing = resolveCallTimeExpression('@dept:Unknown - 30m', {
      context: { dayCall: '07:00', precalls: {}, departments: ['Camera'] },
    });
    expect(missing.status).toBe('error');
    expect(missing.issue?.code).toBe('missing-source');
    expect(missing.issue?.message).toContain('Unknown');
    expect(missing.time).toBeUndefined();

    const missingDay = resolveCallTimeExpression('@day - 30m', { context: { dayCall: '', precalls: {}, departments: [] } });
    expect(missingDay.status).toBe('error');
    expect(missingDay.issue?.code).toBe('missing-source');
    expect(missingDay.time).toBeUndefined();

    // A structured reference failure must not silently fall back to the day call.
    expect(resolveCrewCall(`${deptCallToken('Unknown')} - 30m`, '', '07:00', { dayCall: '07:00', precalls: {}, departments: [] })).toBe('');
    expect(resolveCrewCall('@dept:Unknown - 30m', '', '07:00', { dayCall: '07:00', precalls: {}, departments: [] })).toBe('');
  });

  it('applies clock ± duration and rejects two clocks', async () => {
    const { resolveCallTimeExpression, resolveCallExpression } = await import('../callTimes');
    expect(resolveCallExpression('@day - 30m', '08:00', { dayCall: '08:00', precalls: {}, departments: [] })).toBe('07:30');
    expect(resolveCallTimeExpression('7:30 - 30m')).toMatchObject({ status: 'clock', time: '07:00' });
    expect(resolveCallTimeExpression('7:30 + 1h 15m')).toMatchObject({ status: 'clock', time: '08:45' });
    const twoClocks = resolveCallTimeExpression('7:30 + 8:00');
    expect(twoClocks.status).toBe('error');
    expect(twoClocks.issue?.code).toBe('two-clocks');
    const refClock = resolveCallTimeExpression('@day - 7:30', { dayCall: '08:00' });
    expect(refClock.status).toBe('error');
    expect(refClock.issue?.code).toBe('two-clocks');
  });

  it('tracks next/previous day offsets across midnight for clocks and stage chains', async () => {
    const { resolveCallTimeExpression, computeElementCallChain, resolveDepartmentCalls } = await import('../callTimes');
    const prev = resolveCallTimeExpression('@day - 30m', { dayCall: '00:15', precalls: {}, departments: [] });
    expect(prev).toMatchObject({ status: 'clock', time: '23:45', dayOffset: -1 });
    const next = resolveCallTimeExpression('@day + 30m', { dayCall: '23:45', precalls: {}, departments: [] });
    expect(next).toMatchObject({ status: 'clock', time: '00:15', dayOffset: 1 });

    const chain = computeElementCallChain(
      DEFAULT_CALL_STAGES,
      ['hmua', 'onSet'],
      '00:15',
      { hmua: '-1h' },
    );
    expect(chain.onSet.time).toBe('00:15');
    expect(chain.hmua).toMatchObject({ time: '23:15', source: 'override', dayOffset: -1 });

    const dept = resolveDepartmentCalls({ Camera: '@day - 30m' }, '00:15', ['Camera']);
    expect(dept.Camera).toMatchObject({ time: '23:45', dayOffset: -1 });
  });

  it('formats readable edit labels and round-trips them to stable tokens', async () => {
    const {
      deptCallToken, formatCallExpressionDisplay, serializeCallExpressionDisplay, callRefOptions,
      resolveCallTimeExpression, isValidTimeExpression, isCallFormulaExpression,
    } = await import('../callTimes');
    const dept = 'Camera & Lighting / Grip-1';
    const token = deptCallToken(dept);
    expect(token).not.toMatch(/[ -]/);
    expect(resolveCallTimeExpression(`${token} - 10m`, {
      context: { dayCall: '08:00', precalls: { [dept]: '07:30' }, departments: [dept] },
    })).toMatchObject({ status: 'clock', time: '07:20' });

    const options = callRefOptions(['Camera', dept]);
    const display = formatCallExpressionDisplay(`@dept:${deptCallToken(dept).slice(6)} - 30m`, options);
    expect(display).toBe('[Camera & Lighting / Grip-1 · Call time] - 30m');
    const serialized = serializeCallExpressionDisplay(display, options);
    expect(serialized).toMatchObject({ ok: true, raw: `${token} - 30m` });
    expect(serializeCallExpressionDisplay('[Nope · Call time] - 30m', options)).toMatchObject({
      ok: false,
      error: { code: 'unknown-token' },
    });
    expect(isValidTimeExpression(serialized.raw)).toBe(true);
    expect(isCallFormulaExpression(serialized.raw)).toBe(true);
    expect(isCallFormulaExpression('08:00')).toBe(false);
    expect(isCallFormulaExpression('-30m')).toBe(true);
  });

  it('keeps legacy department tolerance and describes token overrides', async () => {
    const { resolveDepartmentCalls, describeCallStageOverride, isValidTimeExpression } = await import('../callTimes');
    const legacy = resolveDepartmentCalls({ Camera: 'garbage' }, '07:00', ['Camera']);
    expect(legacy.Camera.time).toBe('07:00');
    expect(describeCallStageOverride(DEFAULT_CALL_STAGES, DEFAULT_CATEGORY_STAGES.cast, 'pickup', '@dept:Camera - 20m')).toBe('Live call reference');
    expect(isValidTimeExpression('@dept:Camera - 20m')).toBe(true);
    expect(isValidTimeExpression('@dept: - 20m')).toBe(false);
  });
});
