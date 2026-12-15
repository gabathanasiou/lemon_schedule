import { describe, it, expect } from 'vitest';
import { makeBlankProject, reducer } from '../../store/reducer';
import { applyCrewPersonUpdates } from '../../store/actions/reports';
import { crewPayPatch, crewPayRow } from '../crewPay';

function projectWithPerson() {
  const project = makeBlankProject('Crew');
  project.crewRoles = [{ key: 'producer', label: 'Producer' }];
  project.crew = {
    producer: [{
      id: 'm1',
      name: 'MARY',
      phone: '555',
      email: 'mary@test.com',
      rateCents: 50000,
      rateUnit: 'day',
      guaranteeHours: 10,
      overtime: { dailyHours: 12, multiplier: 1.5, guaranteeHours: 10 },
    }],
  };
  project.crewOrder = ['m1'];
  return project;
}

function roomRoundTrip(action: any) {
  return JSON.parse(JSON.stringify(action));
}

function applyAction(project: any, action: any) {
  return reducer({ past: [], present: project, future: [], _batchDepth: 0 }, action)
    .present.crew!.producer.find((p: any) => p.id === 'm1')!;
}

describe('UPDATE_CREW_PERSON wire-safe clears', () => {
  it('regression: JSON roundtrip pay clears delete optional keys instead of storing null', () => {
    const updates = crewPayPatch({ rate: '', rateUnit: '', guarantee: '' });
    const action = roomRoundTrip({
      type: 'UPDATE_CREW_PERSON',
      payload: { role: 'producer', id: 'm1', updates },
    });
    expect(action.payload.updates).toEqual({
      rateCents: null,
      rateUnit: null,
      guaranteeHours: null,
    });

    const person = applyAction(projectWithPerson(), action);
    expect('rateCents' in person).toBe(false);
    expect('rateUnit' in person).toBe(false);
    expect('guaranteeHours' in person).toBe(false);
    expect(person.phone).toBe('555');
    expect(person.email).toBe('mary@test.com');
    expect(person.overtime).toEqual({ dailyHours: 12, multiplier: 1.5, guaranteeHours: 10 });
    // Classic Crew Manager row text renders cleared pay as blanks.
    expect(crewPayRow(person)).toEqual({ rate: '', rateUnit: '', guarantee: '' });
  });

  it('clears phone, email and overtime on null while assigning non-null values and uppercasing names', () => {
    const person = applyAction(projectWithPerson(), {
      type: 'UPDATE_CREW_PERSON',
      payload: {
        role: 'producer',
        id: 'm1',
        updates: {
          name: 'mary jane',
          phone: null,
          email: null,
          overtime: null,
          rateCents: 25050,
          rateUnit: 'hour',
        },
      },
    });
    expect(person.name).toBe('MARY JANE');
    expect('phone' in person).toBe(false);
    expect('email' in person).toBe(false);
    expect('overtime' in person).toBe(false);
    expect(person.rateCents).toBe(25050);
    expect(person.rateUnit).toBe('hour');
    expect(person.guaranteeHours).toBe(10);
    expect(crewPayRow(person)).toEqual({ rate: '250.50', rateUnit: 'hour', guarantee: '10' });
  });

  it('applyCrewPersonUpdates does not mutate the source record', () => {
    const source = projectWithPerson().crew!.producer[0];
    const next = applyCrewPersonUpdates(source, { phone: null, rateCents: 1234 });
    expect(source.phone).toBe('555');
    expect(source.rateCents).toBe(50000);
    expect('phone' in next).toBe(false);
    expect(next.rateCents).toBe(1234);
    expect(next.email).toBe('mary@test.com');
  });
});
