import { describe, it, expect } from 'vitest';
import {
  starterPayProfiles,
  isPayProfile,
  isPayRate,
  isPaySettings,
  isPayAssignment,
} from '../payProfiles';
import type { PayAssignment, PayProfile, PayRate, PaySettings } from '../payTypes';

function profile(over: Partial<PayProfile> = {}): PayProfile {
  return {
    id: 'crew',
    name: 'Crew',
    dayMinutes: 600,
    tiers: [
      { afterMinutes: 600, multiplier: 1.5 },
      { afterMinutes: 720, multiplier: 2 },
    ],
    roundMinutes: 1,
    paidBreaks: false,
    startStage: 'call',
    ...over,
  };
}

function rate(over: Partial<PayRate> = {}): PayRate {
  return { unit: 'day', cents: 50000, currency: 'GBP', fx: 1, ...over };
}

function settings(over: Partial<PaySettings> = {}): PaySettings {
  return { profiles: starterPayProfiles(), ...over };
}

describe('starterPayProfiles', () => {
  it('provides crew and cast starters with agreed terms', () => {
    const profiles = starterPayProfiles();
    expect(profiles.map(p => p.id)).toEqual(['crew', 'cast']);
    expect(profiles[0]).toMatchObject({
      dayMinutes: 600,
      tiers: [
        { afterMinutes: 600, multiplier: 1.5 },
        { afterMinutes: 720, multiplier: 2 },
      ],
      roundMinutes: 1,
      paidBreaks: false,
      startStage: 'call',
    });
    expect(profiles[1]).toMatchObject({
      dayMinutes: 480,
      tiers: [
        { afterMinutes: 480, multiplier: 1.5 },
        { afterMinutes: 600, multiplier: 2 },
      ],
      roundMinutes: 1,
      paidBreaks: false,
      startStage: 'arrival',
    });
    profiles.forEach(p => expect(isPayProfile(p)).toBe(true));
    // No forced statutory rest rule: starters carry no minimum rest threshold.
    profiles.forEach(p => expect(p.minimumRestMinutes).toBeUndefined());
  });

  it('returns fresh objects so edits do not leak between calls', () => {
    const a = starterPayProfiles();
    const b = starterPayProfiles();
    expect(a[0]).not.toBe(b[0]);
    expect(a[0].tiers).not.toBe(b[0].tiers);
    expect(a[0]).toEqual(b[0]);
  });
});

describe('isPayProfile', () => {
  it('accepts valid profiles including optional fields and decimal multipliers', () => {
    expect(isPayProfile(profile())).toBe(true);
    expect(isPayProfile(profile({ guaranteeMinutes: 480, retired: true }))).toBe(true);
    expect(isPayProfile(profile({ minimumRestMinutes: 660 }))).toBe(true);
    expect(isPayProfile(profile({ tiers: [{ afterMinutes: 600, multiplier: 1.25 }] }))).toBe(true);
  });

  it('rejects malformed shapes and non-finite numbers', () => {
    for (const bad of [null, undefined, 1, 'crew', [], new Date()]) {
      expect(isPayProfile(bad)).toBe(false);
    }
    expect(isPayProfile(profile({ id: '' }))).toBe(false);
    expect(isPayProfile(profile({ id: '   ' }))).toBe(false);
    expect(isPayProfile(profile({ name: '' }))).toBe(false);
    expect(isPayProfile(profile({ dayMinutes: 0 }))).toBe(false);
    expect(isPayProfile(profile({ dayMinutes: -60 }))).toBe(false);
    expect(isPayProfile(profile({ dayMinutes: 600.5 }))).toBe(false);
    expect(isPayProfile(profile({ dayMinutes: Number.NaN }))).toBe(false);
    expect(isPayProfile(profile({ dayMinutes: Infinity }))).toBe(false);
    expect(isPayProfile(profile({ guaranteeMinutes: 0 }))).toBe(false);
    expect(isPayProfile(profile({ guaranteeMinutes: NaN }))).toBe(false);
    expect(isPayProfile(profile({ minimumRestMinutes: 0 }))).toBe(false);
    expect(isPayProfile(profile({ minimumRestMinutes: -60 }))).toBe(false);
    expect(isPayProfile(profile({ minimumRestMinutes: 660.5 }))).toBe(false);
    expect(isPayProfile(profile({ minimumRestMinutes: NaN }))).toBe(false);
    expect(isPayProfile(profile({ minimumRestMinutes: Infinity }))).toBe(false);
    expect(isPayProfile(profile({ minimumRestMinutes: '660' as unknown as number }))).toBe(false);
    expect(isPayProfile(profile({ roundMinutes: 0 }))).toBe(false);
    expect(isPayProfile(profile({ roundMinutes: 1.5 }))).toBe(false);
    expect(isPayProfile(profile({ paidBreaks: 'no' as unknown as boolean }))).toBe(false);
    expect(isPayProfile(profile({ startStage: '' }))).toBe(false);
    expect(isPayProfile(profile({ retired: 'yes' as unknown as boolean }))).toBe(false);
  });

  it('rejects bad tiers: non-monotonic order, negative, non-finite, before day end', () => {
    expect(
      isPayProfile(
        profile({
          tiers: [
            { afterMinutes: 720, multiplier: 2 },
            { afterMinutes: 600, multiplier: 1.5 },
          ],
        })
      )
    ).toBe(false);
    expect(
      isPayProfile(
        profile({
          tiers: [
            { afterMinutes: 600, multiplier: 1.5 },
            { afterMinutes: 600, multiplier: 2 },
          ],
        })
      )
    ).toBe(false);
    expect(isPayProfile(profile({ tiers: [] }))).toBe(false);
    expect(isPayProfile(profile({ tiers: [{ afterMinutes: 480, multiplier: 1.5 }] }))).toBe(false);
    for (const afterMinutes of [0, -60, 600.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      expect(isPayProfile(profile({ tiers: [{ afterMinutes, multiplier: 1.5 }] }))).toBe(false);
    }
    expect(isPayProfile(profile({ tiers: [{ afterMinutes: 600, multiplier: 0.5 }] }))).toBe(false);
    expect(isPayProfile(profile({ tiers: [{ afterMinutes: 600, multiplier: NaN }] }))).toBe(false);
    expect(isPayProfile(profile({ tiers: [{ afterMinutes: 600, multiplier: Infinity }] }))).toBe(false);
    expect(isPayProfile(profile({ tiers: 'none' as unknown as PayProfile['tiers'] }))).toBe(false);
    expect(isPayProfile(profile({ tiers: [null as unknown as PayProfile['tiers'][number]] }))).toBe(false);
  });

  it('rejects unknown keys and prototype-polluting shapes', () => {
    expect(isPayProfile({ ...profile(), extra: 1 })).toBe(false);
    expect(isPayProfile(JSON.parse('{"__proto__":{"polluted":true}}'))).toBe(false);
    expect(isPayProfile(profile({ tiers: [{ afterMinutes: 600, multiplier: 1.5, x: 1 } as unknown as PayProfile['tiers'][number]] }))).toBe(false);
  });
});

describe('isPayRate', () => {
  it('accepts each unit, decimal fx, optional attribution and explicit zero', () => {
    expect(isPayRate(rate())).toBe(true);
    expect(isPayRate(rate({ unit: 'hour', cents: 5000, fx: 0.785 }))).toBe(true);
    expect(isPayRate(rate({ unit: 'flat' }))).toBe(true);
    expect(isPayRate(rate({ cents: 0 }))).toBe(true);
    expect(isPayRate(rate({ lineId: 'l1', versionId: 'v1', description: 'Budget line' }))).toBe(true);
  });

  it('rejects bad units, cents, currency, fx and shapes', () => {
    for (const bad of [null, [], 'day', 5, new Date()]) expect(isPayRate(bad)).toBe(false);
    expect(isPayRate(rate({ unit: 'week' as unknown as PayRate['unit'] }))).toBe(false);
    expect(isPayRate(rate({ cents: -1 }))).toBe(false);
    expect(isPayRate(rate({ cents: 10.5 }))).toBe(false);
    expect(isPayRate(rate({ cents: NaN }))).toBe(false);
    expect(isPayRate(rate({ cents: Infinity }))).toBe(false);
    expect(isPayRate(rate({ currency: '' }))).toBe(false);
    expect(isPayRate(rate({ currency: '  ' }))).toBe(false);
    expect(isPayRate(rate({ fx: 0 }))).toBe(false);
    expect(isPayRate(rate({ fx: -1 }))).toBe(false);
    expect(isPayRate(rate({ fx: NaN }))).toBe(false);
    expect(isPayRate(rate({ lineId: '' }))).toBe(false);
    expect(isPayRate(rate({ versionId: '' }))).toBe(false);
    expect(isPayRate(rate({ description: 42 as unknown as string }))).toBe(false);
    expect(isPayRate({ ...rate(), extra: true })).toBe(false);
  });
});

describe('isPayAssignment', () => {
  it('accepts profile refs, rates, dispositions and empty assignment', () => {
    expect(isPayAssignment({})).toBe(true);
    expect(isPayAssignment({ profileId: 'crew' })).toBe(true);
    expect(isPayAssignment({ rate: rate() })).toBe(true);
    expect(isPayAssignment({ profileId: 'cast', rate: rate({ cents: 0 }), disposition: 'separate' })).toBe(true);
    expect(isPayAssignment({ disposition: 'covered' })).toBe(true);
  });

  it('rejects malformed assignments', () => {
    for (const bad of [null, [], 'crew', 1]) expect(isPayAssignment(bad)).toBe(false);
    expect(isPayAssignment({ profileId: '' })).toBe(false);
    expect(isPayAssignment({ rate: { unit: 'day' } })).toBe(false);
    expect(isPayAssignment({ disposition: 'merged' })).toBe(false);
    expect(isPayAssignment({ extra: 1 })).toBe(false);
  });
});

describe('isPaySettings', () => {
  it('accepts starter settings with valid department and people references', () => {
    expect(isPaySettings(settings())).toBe(true);
    expect(
      isPaySettings(
        settings({
          departments: { Camera: 'crew', Cast: 'cast' },
          people: { 'crew:1': { profileId: 'crew', rate: rate() }, 'cast:a': {} },
        })
      )
    ).toBe(true);
  });

  it('rejects non-settings shapes and malformed lists', () => {
    for (const bad of [null, [], 'x', 1]) expect(isPaySettings(bad)).toBe(false);
    expect(isPaySettings({})).toBe(false);
    expect(isPaySettings({ profiles: 'none' })).toBe(false);
    expect(isPaySettings({ profiles: [] })).toBe(false);
    expect(isPaySettings({ profiles: [profile({ id: '' })] })).toBe(false);
    expect(isPaySettings({ profiles: [profile(), profile({ name: 'Duplicate' })] })).toBe(false);
    expect(isPaySettings({ ...settings(), extra: 1 })).toBe(false);
    expect(isPaySettings({ profiles: starterPayProfiles(), departments: [] })).toBe(false);
    expect(isPaySettings({ profiles: starterPayProfiles(), people: [] })).toBe(false);
    expect(isPaySettings(settings({ departments: { '': 'crew' } }))).toBe(false);
    expect(isPaySettings(settings({ departments: { '  ': 'crew' } }))).toBe(false);
    expect(isPaySettings(settings({ people: { 'not-a-person': {} } }))).toBe(false);
    expect(isPaySettings(settings({ people: { 'crew:': {} } }))).toBe(false);
  });

  it('requires active crew and cast default profiles but allows retired custom references', () => {
    const crewDefault = starterPayProfiles().find(entry => entry.id === 'crew')!;
    const castDefault = starterPayProfiles().find(entry => entry.id === 'cast')!;
    expect(isPaySettings({ profiles: [profile()] })).toBe(false);
    expect(isPaySettings({ profiles: [profile({ id: 'cast', name: 'Cast', dayMinutes: 480, tiers: [{ afterMinutes: 480, multiplier: 1.5 }], startStage: 'arrival' })] })).toBe(false);
    expect(isPaySettings({ profiles: [{ ...crewDefault, retired: true }, castDefault] })).toBe(false);
    expect(isPaySettings({ profiles: [crewDefault, { ...castDefault, retired: true }] })).toBe(false);
    const custom = profile({ id: 'custom-1', name: 'Custom', retired: true });
    expect(
      isPaySettings({
        profiles: [...starterPayProfiles(), custom],
        departments: { Camera: 'custom-1' },
        people: { 'crew:1': { profileId: 'custom-1' } },
      })
    ).toBe(true);
  });

  it('rejects dangling profile references and unsafe keys', () => {
    expect(isPaySettings(settings({ departments: { Camera: 'missing' } }))).toBe(false);
    expect(isPaySettings(settings({ departments: { Camera: '' } }))).toBe(false);
    expect(isPaySettings(settings({ people: { 'crew:1': { profileId: 'missing' } } }))).toBe(false);
    expect(isPaySettings(settings({ people: { 'crew:1': { rate: rate({ cents: -1 }) } } }))).toBe(false);
    const protoDept = JSON.parse('{"__proto__":"crew"}');
    expect(isPaySettings({ profiles: starterPayProfiles(), departments: protoDept })).toBe(false);
    const protoPerson = JSON.parse('{"__proto__":{}}');
    expect(isPaySettings({ profiles: starterPayProfiles(), people: protoPerson })).toBe(false);
  });
});
