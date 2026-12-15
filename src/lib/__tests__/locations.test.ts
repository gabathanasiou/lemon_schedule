import { describe, it, expect } from 'vitest';
import {
  locationFromPick,
  locationPickUpdates,
  resolvedLocationName,
  suggestedLocationName,
  isAutomaticLocationName,
  resolveLocationNameDraft,
} from '../locations';
import { makeBlankProject, reducer } from '../../store/reducer';

describe('location picker mapping', () => {
  it('honours a typed production name over the map label and address', () => {
    const picked = locationFromPick({
      name: 'Bailey House',
      address: '12 Main Street',
      place: '12 Main Street, London SW1A 2JR, United Kingdom',
      lat: 51.5,
      lng: -0.12,
    });
    expect(picked).toMatchObject({
      name: 'Bailey House',
      type: 'set',
      address: '12 Main Street',
      place: '12 Main Street, London SW1A 2JR, United Kingdom',
      lat: 51.5,
      lng: -0.12,
    });
  });

  it('uses the shared suggestion when the name is blank', () => {
    expect(locationFromPick({ address: '12 Main Street', place: 'Bailey House, London', lat: 51.5, lng: -0.12 }).name).toBe('Bailey House');
    expect(locationFromPick({ address: 'Bridge Street', place: 'Big Ben, Bridge Street, London SW1A 2JR', lat: 51.5, lng: -0.12 }).name).toBe('Big Ben');
    expect(locationFromPick({ address: '12 Elm St', place: '12 Elm St, London', lat: 51.5, lng: -0.12 }).name).toBe('12 Elm St');
    expect(locationFromPick({ address: '12 Main Street', place: '', lat: 51.5, lng: -0.12 }).name).toBe('12 Main Street');
    expect(locationFromPick({ place: 'Bailey House', lat: 51.5, lng: -0.12 }).name).toBe('Bailey House');
    expect(locationFromPick({ lat: 51.5, lng: -0.12 }).name).toBe('51.5, -0.12');
    expect(locationFromPick({}).name).toBe('');
  });

  it('suggestedLocationName prefers short place labels, preserves numeric addresses, then falls back', () => {
    expect(suggestedLocationName('Bridge Street', 'Big Ben, Bridge Street, London SW1A 2JR, United Kingdom')).toBe('Big Ben');
    expect(suggestedLocationName('12 Elm St', '12 Elm St, London, UK')).toBe('12 Elm St');
    expect(suggestedLocationName('Main Street', '12 Main Street, London, UK')).toBe('12 Main Street');
    expect(suggestedLocationName('99 Oak Ave', '')).toBe('99 Oak Ave');
    expect(suggestedLocationName('', 'Big Ben, Bridge Street, London')).toBe('Big Ben');
    expect(suggestedLocationName('', '', 51.5, -0.12)).toBe('51.5, -0.12');
    expect(suggestedLocationName('', '', null, null)).toBe('');
    // Non-Latin place labels are still meaningful (no language-specific words).
    expect(suggestedLocationName('Οδός Ερμού 12', 'Πλατεία Συντάγματος, Αθήνα')).toBe('Πλατεία Συντάγματος');
  });

  it('isAutomaticLocationName matches only blank or the picker suggestion — raw address/place are custom', () => {
    expect(isAutomaticLocationName({ name: '' })).toBe(true);
    expect(isAutomaticLocationName({ name: '12 Elm St', address: '12 Elm St', place: '12 Elm St, London' })).toBe(true);
    expect(isAutomaticLocationName({ name: '12 Main Street', address: 'Main Street', place: '12 Main Street, London' })).toBe(true);
    expect(isAutomaticLocationName({ name: 'Big Ben', address: 'Bridge Street', place: 'Big Ben, Bridge Street, London' })).toBe(true);
    expect(isAutomaticLocationName({ name: '51.5, -0.12', lat: 51.5, lng: -0.12 })).toBe(true);
    // Deliberately typed names equal to the raw address/full place are custom.
    expect(isAutomaticLocationName({ name: 'Main Street', address: 'Main Street', place: '12 Main Street, London' })).toBe(false);
    expect(isAutomaticLocationName({ name: 'Big Ben, Bridge Street, London', address: 'Bridge Street', place: 'Big Ben, Bridge Street, London' })).toBe(false);
    expect(isAutomaticLocationName({ name: 'Bailey House', address: '12 Elm St', place: '12 Elm St, London', lat: 51.5, lng: -0.12 })).toBe(false);
    expect(isAutomaticLocationName({ name: 'My Shop', address: '12 Elm St', place: '12 Elm St, London' })).toBe(false);
  });

  it('resolveLocationNameDraft keeps a non-blank retype and falls back only when the draft is cleared', () => {
    const row = { name: 'Old Name', address: '12 Elm St', place: '12 Elm St, London' };
    expect(resolveLocationNameDraft('Dinner Set', row)).toBe('Dinner Set');
    expect(resolveLocationNameDraft('88 New Ave', row)).toBe('88 New Ave');
    expect(resolveLocationNameDraft('', row)).toBe('12 Elm St');
    expect(resolveLocationNameDraft('   ', row)).toBe('12 Elm St');
    expect(resolveLocationNameDraft('', { name: 'Only Name' })).toBe('Only Name');
  });

  it('allows a name-only location without inventing a pin or placeholder', () => {
    const picked = locationFromPick({ name: 'Hospital' });
    expect(picked.name).toBe('Hospital');
    expect(picked.address).toBeUndefined();
    expect(picked.place).toBeUndefined();
    expect('lat' in picked).toBe(false);
    expect('lng' in picked).toBe(false);
  });

  it('never invents a pin unless both coordinates are present', () => {
    const picked = locationFromPick({ address: '12 Main Street', lat: 51.5 });
    expect('lat' in picked).toBe(false);
    expect('lng' in picked).toBe(false);
  });

  it('locationPickUpdates returns the name and explicitly clears stale coordinates', () => {
    expect(locationPickUpdates({
      name: 'Bailey House',
      address: '12 Main Street',
      place: '12 Main Street, London',
      lat: 51.5,
      lng: -0.12,
    })).toStrictEqual({
      name: 'Bailey House',
      address: '12 Main Street',
      place: '12 Main Street, London',
      lat: 51.5,
      lng: -0.12,
    });

    const pinless = locationPickUpdates({ address: '12 Main Street' });
    expect(pinless).toStrictEqual({
      name: '12 Main Street',
      address: '12 Main Street',
      place: undefined,
      lat: undefined,
      lng: undefined,
    });
    expect('lat' in pinless && 'lng' in pinless).toBe(true);
  });

  it('locationPickUpdates supports a name-only edit and keeps trims', () => {
    expect(locationPickUpdates({ name: '  Bailey House  ', address: '  ' })).toStrictEqual({
      name: 'Bailey House',
      address: undefined,
      place: undefined,
      lat: undefined,
      lng: undefined,
    });
  });

  it('locationPickUpdates recomputes an automatic name from the new address/place', () => {
    expect(locationPickUpdates({ address: '99 Oak Ave' }).name).toBe('99 Oak Ave');
    expect(locationPickUpdates({ address: 'Bridge Street', place: 'Big Ben, Bridge Street, London' }).name).toBe('Big Ben');
    expect(locationPickUpdates({ address: '12 Elm St', place: '12 Elm St, London' }).name).toBe('12 Elm St');
  });

  it('serialized UPDATE_LOCATION clears stale place and coordinates through the reducer', () => {
    const project = makeBlankProject('Locations');
    project.locations = [{
      id: 'loc-1',
      name: 'Bailey House',
      type: 'set',
      address: '12 Main Street',
      place: 'Bailey House, London',
      lat: 51.5,
      lng: -0.12,
    }];
    const updates = locationPickUpdates({ name: 'Bailey House', address: '99 New Road' });
    // Room logs/broadcasts serialize actions: JSON removes undefined keys.
    const action = JSON.parse(JSON.stringify({
      type: 'UPDATE_LOCATION',
      payload: { id: 'loc-1', updates },
    }));
    const next = reducer({ past: [], present: project, future: [], _batchDepth: 0 }, action);
    const loc = next.present.locations!.find(l => l.id === 'loc-1')!;
    expect(loc.name).toBe('Bailey House');
    expect(loc.address).toBe('99 New Road');
    expect(loc.lat == null).toBe(true);
    expect(loc.lng == null).toBe(true);
    expect(loc.place || '').toBe('');
  });

  it('serialized name-only edit clears the address via the explicit null sentinel', () => {
    const project = makeBlankProject('Locations');
    project.locations = [{
      id: 'loc-1',
      name: 'Bailey House',
      type: 'set',
      address: '12 Main Street',
      place: 'Bailey House, London',
      lat: 51.5,
      lng: -0.12,
    }];
    const updates = locationPickUpdates({ name: 'Bailey House' });
    const serialized = JSON.parse(JSON.stringify({
      type: 'UPDATE_LOCATION',
      payload: { id: 'loc-1', updates },
    }));
    expect(serialized.payload.updates).toMatchObject({ name: 'Bailey House', address: null, lat: null, lng: null });
    expect(serialized.payload.updates).not.toHaveProperty('address', undefined);
    const next = reducer({ past: [], present: project, future: [], _batchDepth: 0 }, serialized);
    const loc = next.present.locations!.find(l => l.id === 'loc-1')!;
    expect(loc.name).toBe('Bailey House');
    expect('address' in loc).toBe(false);
    expect(loc.place || '').toBe('');
    expect(loc.lat == null).toBe(true);
    expect(loc.lng == null).toBe(true);
  });

  it('serialized UPDATE_LOCATION keeps an explicit pin and place intact', () => {
    const updates = locationPickUpdates({ name: 'Bailey House', address: '99 New Road', place: 'New Place', lat: 1.5, lng: 2.5 });
    const serialized = JSON.parse(JSON.stringify({ type: 'UPDATE_LOCATION', payload: { id: 'loc-1', updates } }));
    expect(serialized.payload.updates).toMatchObject({
      name: 'Bailey House',
      address: '99 New Road',
      place: 'New Place',
      lat: 1.5,
      lng: 2.5,
    });
  });

  it('resolvedLocationName keeps the shared fallback order', () => {
    expect(resolvedLocationName('', '12 Main Street', 'Bailey House', 51.5, -0.12)).toBe('12 Main Street');
    expect(resolvedLocationName('', '', 'Bailey House', 51.5, -0.12)).toBe('Bailey House');
    expect(resolvedLocationName('', '', '', 51.5, -0.12)).toBe('51.5, -0.12');
  });
});
