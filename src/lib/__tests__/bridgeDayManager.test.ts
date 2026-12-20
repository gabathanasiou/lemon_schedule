import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { reducer, type Action, type State } from '../../store/reducer';
import type { Project } from '../../types';
import { computeLiveDayViews } from '../liveDays';
import { getDayMeta } from '../dayMeta';
import { updateDay } from '../bridgeDayManager';

const SEED = fileURLToPath(new URL('../../../e2e/fixtures/seed.lemon', import.meta.url));

function seedProject(): Project {
  return JSON.parse(fs.readFileSync(SEED, 'utf8')) as Project;
}

function makeStore(project: Project) {
  let state: State = { past: [], present: project, future: [], _batchDepth: 0 };
  const store = {
    getProject: () => state.present,
    dispatch: (action: Action) => {
      state = reducer(state, action);
    },
  };
  return { store, state: () => state };
}

function dayOne(project: Project) {
  return computeLiveDayViews(project)!.days[0];
}

describe('bridge update_day (Day Manager write)', () => {
  it('patches call time and meta fields in one undo entry and verifies by read-back', () => {
    const { store, state } = makeStore(seedProject());
    const before = dayOne(store.getProject());
    const pastBefore = state().past.length;

    const result = updateDay(store, {
      chronoDay: 1,
      callTime: '07:15',
      meta: { note: 'Crew breakfast at 6:45', locationId: 'loc-bridge' },
    });
    expect(result.applied).toBe(true);
    expect(result.callTime).toBe('07:15');
    expect(result.changed).toEqual(['callTime', 'meta.note', 'meta.locationId']);
    expect(state().past.length).toBe(pastBefore + 1);

    const after = dayOne(store.getProject());
    expect(after.callTime).toBe('07:15');
    expect(after.meta.note).toBe('Crew breakfast at 6:45');
    expect(after.meta.locationId).toBe('loc-bridge');
    // Existing meta fields outside the patch are preserved.
    if (before.meta.productionDayId) expect(after.meta.productionDayId).toBe(before.meta.productionDayId);

    // Repeating the same write is refused (no silent no-op undo entry).
    expect(() => updateDay(store, {
      chronoDay: 1, callTime: '07:15', meta: { note: 'Crew breakfast at 6:45', locationId: 'loc-bridge' },
    })).toThrow(/would make no change/);
    // An unknown version id never falls back to another version on a write.
    expect(() => updateDay(store, { versionId: 'missing-version', chronoDay: 1, callTime: '06:00' })).toThrow(/Unknown versionId 'missing-version'/);
  });

  it('clears a field with null and preserves the durable production-day identity', () => {
    const { store, state } = makeStore(seedProject());
    const ctx0 = computeLiveDayViews(store.getProject())!;
    const rowId = ctx0.days[0].daybreakRow!.id;
    const project = store.getProject();
    const version = project.versions.find((v) => v.id === ctx0.version.id)!;
    const withAnchor = {
      ...project,
      versions: project.versions.map((v) =>
        v.id !== version.id
          ? v
          : {
              ...v,
              rows: v.rows.map((r) =>
                r.id === rowId ? { ...r, daybreakMeta: { ...(r.daybreakMeta || {}), productionDayId: 'anchor-x', note: 'old note' } } : r,
              ),
            },
      ),
    };
    const anchored = makeStore(withAnchor);
    const res = updateDay(anchored.store, { chronoDay: 1, meta: { note: null } });
    expect(res.changed).toEqual(['meta.note']);
    const meta = getDayMeta(dayOne(anchored.store.getProject()).daybreakRow);
    expect(meta.note).toBeUndefined();
    expect(meta.productionDayId).toBe('anchor-x');
    expect(anchored.state().past.length).toBe(1);
    // The original seeded store is untouched by these helpers.
    expect(state().past.length).toBeLessThanOrEqual(1);
  });

  it('supports callTime-only and meta-only writes (single action each)', () => {
    const { store, state } = makeStore(seedProject());
    const r1 = updateDay(store, { date: dayOne(store.getProject()).date, callTime: '06:30' });
    expect(r1.changed).toEqual(['callTime']);
    expect(state().past.length).toBe(1);
    const r2 = updateDay(store, { sectionIndex: dayOne(store.getProject()).sectionIndex, meta: { includeBreaks: ['b1'] } });
    expect(r2.changed).toEqual(['meta.includeBreaks']);
    expect(state().past.length).toBe(2);
    expect(dayOne(store.getProject()).meta.includeBreaks).toEqual(['b1']);
  });

  it('refuses unknown/reserved meta fields, wrong types, bad callTime and missing selectors', () => {
    const { store, state } = makeStore(seedProject());
    const pastBefore = state().past.length;
    expect(() => updateDay(store, {})).toThrow(/needs one of sectionIndex, chronoDay or date/);
    expect(() => updateDay(store, { chronoDay: 1 })).toThrow(/at least one of callTime or meta/);
    expect(() => updateDay(store, { chronoDay: 999, callTime: '08:00' })).toThrow(/Day not found/);
    expect(() => updateDay(store, { chronoDay: 1, callTime: '8am' })).toThrow(/24h "HH:MM"/);
    expect(() => updateDay(store, { chronoDay: 1, meta: { bogusField: 'x' } as never })).toThrow(/Unknown update_day\.meta field 'bogusField'/);
    expect(() => updateDay(store, { chronoDay: 1, meta: { productionDayId: 'x' } as never })).toThrow(/owned by Daily Report identity/);
    expect(() => updateDay(store, { chronoDay: 1, meta: { callSheets: {} } as never })).toThrow(/call-sheet editor/);
    expect(() => updateDay(store, { chronoDay: 1, meta: { overtime: {} } as never })).toThrow(/retired legacy metadata/);
    expect(() => updateDay(store, { chronoDay: 1, meta: { note: 5 as never } })).toThrow(/meta\.note must be a string or null/);
    expect(() => updateDay(store, { chronoDay: 1, meta: { locationIds: 'not-array' as never } })).toThrow(/array of strings or null/);
    expect(state().past.length).toBe(pastBefore);
  });
});
