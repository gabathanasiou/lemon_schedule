import { describe, it, expect } from 'vitest';
import { makeBlankProject, reducer } from '../../store/reducer';
import { normalizeLocationUpdateAction } from '../../store/actions/reports';

function projectWithLocation() {
  const project = makeBlankProject('Locations');
  project.locations = [{
    id: 'loc-1',
    name: 'Bailey House',
    type: 'set',
    address: '12 Main Street',
    place: 'Bailey House, London',
    lat: 51.5,
    lng: -0.12,
    notes: 'Gate code 221',
    nearby: { hospitalId: 'hosp-1', policeId: 'pol-1' },
  }];
  return project;
}

function apply(project: any, action: any) {
  return reducer({ past: [], present: project, future: [], _batchDepth: 0 }, action).present
    .locations!.find((l: any) => l.id === 'loc-1')!;
}

function roomRoundTrip(action: any) {
  return JSON.parse(JSON.stringify(action));
}

describe('UPDATE_LOCATION wire-safe clears', () => {
  it('normalizes undefined clears to explicit null sentinels that survive JSON', () => {
    const action: any = normalizeLocationUpdateAction({
      type: 'UPDATE_LOCATION',
      payload: {
        id: 'loc-1',
        updates: { address: '99 New Road', place: undefined, lat: undefined, lng: undefined },
      },
    });
    expect(action.payload.updates).toEqual({
      address: '99 New Road',
      place: null,
      lat: null,
      lng: null,
    });
    expect(roomRoundTrip(action).payload.updates).toEqual(action.payload.updates);

    const plainClear: any = normalizeLocationUpdateAction({
      type: 'UPDATE_LOCATION',
      payload: { id: 'loc-1', updates: { notes: undefined } },
    });
    expect(roomRoundTrip(plainClear).payload.updates).toEqual({ notes: null });
  });

  it('leaves already wire-safe actions untouched and preserves explicit values', () => {
    const alreadySafe: any = {
      type: 'UPDATE_LOCATION',
      payload: { id: 'loc-1', updates: { notes: 'Call ahead', lat: 1.5 } },
    };
    expect(normalizeLocationUpdateAction(alreadySafe)).toBe(alreadySafe);
    const unrelated: any = { type: 'DELETE_LOCATION', payload: 'loc-1' };
    expect(normalizeLocationUpdateAction(unrelated)).toBe(unrelated);
  });

  it('local and serialized (Glide/Classic/import) clears produce identical state', () => {
    const raw: any = {
      type: 'UPDATE_LOCATION',
      payload: {
        id: 'loc-1',
        updates: { address: '99 New Road', place: undefined, lat: undefined, lng: undefined },
      },
    };
    const local = apply(projectWithLocation(), normalizeLocationUpdateAction(raw));
    const remote = apply(projectWithLocation(), roomRoundTrip(normalizeLocationUpdateAction(raw)));
    expect(remote).toEqual(local);
    expect(local.address).toBe('99 New Road');
    expect('place' in local).toBe(false);
    expect('lat' in local).toBe(false);
    expect('lng' in local).toBe(false);
    expect(local.notes).toBe('Gate code 221');
  });

  it('omitted fields stay untouched while explicit null/empty clears them', () => {
    const next = apply(projectWithLocation(), roomRoundTrip({
      type: 'UPDATE_LOCATION',
      payload: { id: 'loc-1', updates: { notes: 'Call ahead' } },
    }));
    expect(next.notes).toBe('Call ahead');
    expect(next.address).toBe('12 Main Street');
    expect(next.place).toBe('Bailey House, London');
    expect(next.lat).toBe(51.5);
    expect(next.lng).toBe(-0.12);

    const cleared = apply(projectWithLocation(), roomRoundTrip({
      type: 'UPDATE_LOCATION',
      payload: { id: 'loc-1', updates: { address: '', place: null, contactName: null } },
    }));
    expect('address' in cleared).toBe(false);
    expect('place' in cleared).toBe(false);
    expect('contactName' in cleared).toBe(false);
  });

  it('regression: a raw undefined clear only survives roomRoundTrip after guarded normalization', () => {
    const raw: any = {
      type: 'UPDATE_LOCATION',
      payload: { id: 'loc-1', updates: { place: undefined, lat: undefined, lng: undefined } },
    };
    // Un-normalized wire JSON drops the clear keys entirely.
    expect(roomRoundTrip(raw).payload.updates).toEqual({});
    // The guarded dispatch boundary normalizes first; JSON then preserves null sentinels.
    const wire = roomRoundTrip(normalizeLocationUpdateAction(raw));
    expect(wire.payload.updates).toEqual({ place: null, lat: null, lng: null });
    const peer = apply(projectWithLocation(), wire);
    expect('place' in peer).toBe(false);
    expect('lat' in peer).toBe(false);
    expect('lng' in peer).toBe(false);
    expect(peer.address).toBe('12 Main Street');
    expect(peer.notes).toBe('Gate code 221');
  });

  it('clears nested nearby ids safely and drops an empty nearby object', () => {
    const action = normalizeLocationUpdateAction({
      type: 'UPDATE_LOCATION',
      payload: {
        id: 'loc-1',
        updates: { nearby: { hospitalId: undefined, policeId: 'pol-2' } },
      },
    });
    const next = apply(projectWithLocation(), roomRoundTrip(action));
    expect(next.nearby).toEqual({ policeId: 'pol-2' });

    const allCleared = normalizeLocationUpdateAction({
      type: 'UPDATE_LOCATION',
      payload: {
        id: 'loc-1',
        updates: { nearby: { hospitalId: undefined, policeId: null } },
      },
    });
    const noNearby = apply(projectWithLocation(), roomRoundTrip(allCleared));
    expect('nearby' in noNearby).toBe(false);
  });
});
