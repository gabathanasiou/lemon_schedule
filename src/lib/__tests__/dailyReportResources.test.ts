import { describe, it, expect } from 'vitest';
import {
  RESOURCE_STATUSES,
  isResourceTracked,
  normalizeResourceActual,
  normalizeResourceField,
  projectDailyReportResources,
  resourceKey,
  resourceVarianceMinutes,
} from '../dailyReportResources';
import { DEFAULT_CALL_STAGES } from '../callTimes';
import type { CallTimeSettings, DailyReportBaselineResource, Project } from '../../types';
import type { DayElementEntry, DayView } from '../dayViewModel';

function element(category: string, key: string, name: string, extra: Partial<DayElementEntry> = {}): DayElementEntry {
  return {
    category,
    key,
    name,
    firstScene: 1,
    firstCallTime: '',
    code: 'W',
    dood: '',
    ...extra,
  };
}

function dayOf(partial: Partial<DayView>): DayView {
  return {
    sectionIndex: 1,
    chronoDay: 1,
    date: '2026-12-15',
    label: 'Day 1',
    meta: {},
    callTime: '08:00',
    firstCall: '08:00',
    wrap: '19:00',
    scenes: [],
    breaks: [],
    notes: [],
    cast: [],
    elements: {},
    sceneLocations: [],
    keyLocations: [],
    crew: [],
    crewGroups: [],
    violations: [],
    sums: {} as DayView['sums'],
    ...partial,
  };
}

function projectOf(extra: Partial<Project> = {}): Project {
  return { customCategories: [], ...extra } as unknown as Project;
}

function settingsOf(extra: Partial<CallTimeSettings> = {}): CallTimeSettings {
  return {
    stages: extra.stages || DEFAULT_CALL_STAGES,
    categoryStages: { ...(extra.categoryStages || {}) },
    ...(extra.resourceTracking ? { resourceTracking: extra.resourceTracking } : {}),
  };
}

describe('Daily Report resources — roster projection', () => {
  it('builds a category-qualified roster and dedupes duplicate entries by category + key', () => {
    const day = dayOf({
      elements: {
        vehicles: [
          element('vehicles', 'Picture Car', 'Picture Car', { firstCallTime: '08:00' }),
          element('vehicles', 'picture car', 'Picture Car', { firstCallTime: '09:00', added: true }),
        ],
        props: [element('props', 'Hero Sword', 'Hero Sword')],
      },
    });
    const out = projectDailyReportResources(day, projectOf());
    expect(out.map(r => `${r.category}:${r.key}`)).toEqual(['props:Hero Sword', 'vehicles:Picture Car']);
    expect(out.find(r => r.category === 'vehicles')?.added).toBeUndefined();
  });

  it('excludes cast and background actors, includes custom categories', () => {
    const project = projectOf({
      customCategories: [{ key: 'pictureCars', label: 'Picture Cars', multiValue: true } as any],
    });
    const day = dayOf({
      elements: {
        cast: [element('cast', '1', 'GEORGE')],
        backgroundActors: [element('backgroundActors', 'Crowd', 'Crowd')],
        vehicles: [element('vehicles', 'Van', 'Van')],
        pictureCars: [element('pictureCars', 'Bentley', 'Bentley')],
      },
    });
    const out = projectDailyReportResources(day, project);
    expect(out.map(r => r.category)).toEqual(['vehicles', 'pictureCars']);
    // Even an explicit override never pulls cast/backgroundActors into the resource roster.
    const forced = projectDailyReportResources(day, project, settingsOf({
      categoryStages: {},
      resourceTracking: { cast: true, backgroundActors: true },
    }));
    expect(forced.map(r => r.category)).toEqual(['vehicles', 'pictureCars']);
  });

  it('tracks by default except cast/backgroundActors, with explicit per-category overrides', () => {
    expect(RESOURCE_STATUSES).toEqual(['used', 'unused', 'noShow']);
    expect(isResourceTracked('vehicles', undefined)).toBe(true);
    expect(isResourceTracked('pictureCars', undefined)).toBe(true);
    expect(isResourceTracked('cast', undefined)).toBe(false);
    expect(isResourceTracked('backgroundActors', undefined)).toBe(false);
    expect(isResourceTracked('props', settingsOf({ resourceTracking: { props: false } }))).toBe(false);
    expect(isResourceTracked('props', settingsOf({ resourceTracking: { props: true } }))).toBe(true);

    const project = projectOf({
      productionInfo: { callTimes: { stages: DEFAULT_CALL_STAGES, categoryStages: {}, resourceTracking: { props: false, stunts: false } } },
    });
    const day = dayOf({
      elements: {
        props: [element('props', 'Sword', 'Sword')],
        stunts: [element('stunts', 'Fall', 'Fall')],
        vehicles: [element('vehicles', 'Van', 'Van')],
      },
    });
    const out = projectDailyReportResources(day, project);
    expect(out.map(r => r.category)).toEqual(['vehicles']);

    // Explicit settings overrides merge over the project's category overrides.
    const overridden = projectDailyReportResources(day, project, settingsOf({
      categoryStages: {},
      resourceTracking: { props: true, vehicles: false },
    }));
    expect(overridden.map(r => r.category)).toEqual(['props']);
  });

  it('preserves entries without configured stages and snapshots stage clocks from the chain', () => {
    const day = dayOf({
      callTime: '08:00',
      meta: {
        elementCalls: {
          vehicles: { Van: { arrive: '08:15' } },
        },
      },
      elements: {
        props: [element('props', 'Sword', 'Sword')],
        vehicles: [
          element('vehicles', 'Van', 'Van', { firstCallTime: '09:00', boardId: '12' }),
          element('vehicles', 'Truck', 'Truck', { firstScene: 0, firstCallTime: '08:00', added: true }),
        ],
      },
    });
    const settings = settingsOf({
      categoryStages: {
        vehicles: ['pickup', 'arrive', 'ready', 'onSet'],
      },
      stages: [
        { key: 'pickup', label: 'Pickup', lead: '-1h' },
        { key: 'arrive', label: 'Arrive', lead: '-30m' },
        { key: 'ready', label: 'Ready', lead: '-15m' },
        { key: 'onSet', label: 'On Set' },
      ],
    });
    const out = projectDailyReportResources(day, projectOf(), settings);
    const sword = out.find(r => r.category === 'props');
    expect(sword?.plannedStages).toEqual({});

    const van = out.find(r => r.key === 'Van') as DailyReportBaselineResource;
    expect(van.boardId).toBe('12');
    expect(van.plannedStages).toEqual({
      pickup: '07:15', // arrive (overridden 08:15) - 1h
      arrive: '08:15', // explicit override
      ready: '08:45', // onSet 09:00 - 15m
      onSet: '09:00',
    });

    const truck = out.find(r => r.key === 'Truck') as DailyReportBaselineResource;
    expect(truck.added).toBe(true);
    expect(truck.plannedStages.onSet).toBe('08:00');
    expect(truck.plannedStages.pickup).toBe('06:15');
  });

  it('orders deterministically by category order then name/key', () => {
    const project = projectOf({
      customCategories: [{ key: 'pictureCars', label: 'Picture Cars', multiValue: true } as any],
    });
    const day = dayOf({
      elements: {
        pictureCars: [element('pictureCars', 'Bentley', 'Bentley')],
        vehicles: [element('vehicles', 'van', 'van'), element('vehicles', 'Car', 'Car')],
        props: [element('props', 'B', 'B'), element('props', 'A', 'A')],
      },
    });
    const out = projectDailyReportResources(day, project);
    expect(out.map(r => `${r.category}:${r.name}`)).toEqual([
      'props:A', 'props:B', 'vehicles:Car', 'vehicles:van', 'pictureCars:Bentley',
    ]);
    expect(projectDailyReportResources(day, project)).toEqual(out);
  });
});

describe('Daily Report resources — normalization and variance', () => {
  it('normalizes status, absolute clocks, note bounds and prunes empty objects', () => {
    expect(normalizeResourceField('status', 'used')).toEqual({ status: 'used' });
    expect(normalizeResourceField('status', 'noShow')).toEqual({ status: 'noShow' });
    expect(normalizeResourceField('status', 'pending')).toBeUndefined();
    expect(normalizeResourceField('status', 42)).toBeUndefined();

    expect(normalizeResourceField('stage', '8:15 pm', 'arrive')).toEqual({ stages: { arrive: '20:15' } });
    expect(normalizeResourceField('stage', '-1h', 'arrive')).toBeUndefined();
    expect(normalizeResourceField('stage', '08:15', '')).toBeUndefined();
    expect(normalizeResourceField('released', '17:10')).toEqual({ released: '17:10' });
    expect(normalizeResourceField('released', '+30m')).toBeUndefined();

    const longNote = `  ${'x'.repeat(600)}  `;
    const noted = normalizeResourceField('note', longNote);
    expect(noted?.note?.length).toBe(500);
    expect(normalizeResourceField('note', '   ')).toBeNull();
  });

  it('keeps sparse resources in stable JSON key order and clears back to null', () => {
    let actual = normalizeResourceField('note', '  late arrival ');
    actual = normalizeResourceField('released', '17:10', undefined, actual);
    actual = normalizeResourceField('stage', '08:40', 'ready', actual);
    actual = normalizeResourceField('stage', '08:15', 'arrive', actual);
    actual = normalizeResourceField('status', 'used', undefined, actual);
    expect(actual).toEqual({
      status: 'used',
      stages: { arrive: '08:15', ready: '08:40' },
      released: '17:10',
      note: 'late arrival',
    });
    expect(JSON.stringify(actual)).toBe(
      '{"status":"used","stages":{"arrive":"08:15","ready":"08:40"},"released":"17:10","note":"late arrival"}',
    );
    expect(normalizeResourceActual(JSON.parse(JSON.stringify(actual)))).toEqual(actual);

    // Invalid write leaves the current actual untouched (store treats undefined as no-op).
    expect(normalizeResourceField('status', 'bogus', undefined, actual)).toBeUndefined();

    // Clearing stages/fields prunes empty maps; clearing the last field returns null.
    let cleared = normalizeResourceField('stage', null, 'arrive', actual);
    cleared = normalizeResourceField('stage', null, 'ready', cleared);
    expect(cleared).toEqual({ status: 'used', released: '17:10', note: 'late arrival' });
    cleared = normalizeResourceField('note', null, undefined, cleared);
    cleared = normalizeResourceField('released', '', undefined, cleared);
    cleared = normalizeResourceField('status', null, undefined, cleared);
    expect(cleared).toBeNull();
  });

  it('distinguishes explicit clear (null/blank) from malformed undefined and wrong types', () => {
    const current = {
      status: 'used' as const,
      stages: { arrive: '08:15' },
      released: '17:10',
      note: 'Engine cool',
    };

    // `undefined` and wrong types are invalid no-ops for every field — never clears or coerces.
    const wrongValues: unknown[] = [undefined, 42, NaN, true, {}, [], ['08:15'], () => '08:15'];
    for (const bad of wrongValues) {
      expect(normalizeResourceField('status', bad, undefined, current), String(bad)).toBeUndefined();
      expect(normalizeResourceField('stage', bad, 'arrive', current), String(bad)).toBeUndefined();
      expect(normalizeResourceField('released', bad, undefined, current), String(bad)).toBeUndefined();
      expect(normalizeResourceField('note', bad, undefined, current), String(bad)).toBeUndefined();
    }
    // Unknown field / stage without a key remain invalid.
    expect(normalizeResourceField('bogus' as any, 'x', undefined, current)).toBeUndefined();
    expect(normalizeResourceField('stage', null, undefined, current)).toBeUndefined();
    expect(normalizeResourceField('stage', null, 42 as any, current)).toBeUndefined();

    // `null` and blank strings clear only the targeted field.
    expect(normalizeResourceField('status', null, undefined, current)).toEqual({
      stages: { arrive: '08:15' }, released: '17:10', note: 'Engine cool',
    });
    expect(normalizeResourceField('stage', null, 'arrive', current)).toEqual({
      status: 'used', released: '17:10', note: 'Engine cool',
    });
    expect(normalizeResourceField('released', null, undefined, current)).toEqual({
      status: 'used', stages: { arrive: '08:15' }, note: 'Engine cool',
    });
    expect(normalizeResourceField('note', null, undefined, current)).toEqual({
      status: 'used', stages: { arrive: '08:15' }, released: '17:10',
    });
    expect(normalizeResourceField('status', '   ', undefined, current)?.status).toBeUndefined();
    expect(normalizeResourceField('stage', '  ', 'arrive', current)?.stages).toBeUndefined();
    expect(normalizeResourceField('released', '', undefined, current)?.released).toBeUndefined();
    expect(normalizeResourceField('note', '   ', undefined, current)?.note).toBeUndefined();
  });

  it('computes signed variance with unambiguous midnight wrapping, null when missing/malformed', () => {
    expect(resourceVarianceMinutes('08:00', '08:15')).toBe(15);
    expect(resourceVarianceMinutes('08:00', '07:45')).toBe(-15);
    expect(resourceVarianceMinutes('23:30', '00:15')).toBe(45);
    expect(resourceVarianceMinutes('8:00 am', '20:00')).toBe(720);
    expect(resourceVarianceMinutes(undefined, '08:00')).toBeNull();
    expect(resourceVarianceMinutes('08:00', '')).toBeNull();
    expect(resourceVarianceMinutes('08:00', '-1h')).toBeNull();
    expect(resourceVarianceMinutes('nope', '08:00')).toBeNull();
  });

  it('resourceKey is deterministic JSON of category + key', () => {
    expect(resourceKey('vehicles', 'Van')).toBe('["vehicles","Van"]');
    expect(resourceKey('a', 'b')).not.toBe(resourceKey('b', 'a'));
  });
});
