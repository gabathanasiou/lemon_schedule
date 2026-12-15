import { describe, it, expect } from 'vitest';
import {
  PAY_RATE_UNIT_OPTIONS,
  parsePayRate,
  parsePayRateUnit,
  parsePayGuarantee,
  formatPayRate,
  formatPayRateUnit,
  crewPayPatch,
} from '../crewPay';
import { crewGlideConfig, createCrewFromAddRow } from '../crewGlideConfig';
import { crewManagerConfig } from '../crewManagerConfig';

const roleA = { key: 'producer', label: 'Producer' };
const roleB = { key: 'director', label: 'Director' };
const project: any = {
  id: 'p1',
  title: 'Test',
  crewRoles: [roleA, roleB],
  crew: {
    producer: [
      { id: 'm1', name: 'MARY', phone: '555', email: 'mary@test.com', rateCents: 50000, rateUnit: 'day', guaranteeHours: 10 },
    ],
    director: [],
  },
  crewOrder: ['m1'],
  customCategories: [],
  categoryLabels: {},
};

function captureDispatch() {
  const calls: any[] = [];
  const dispatch = (action: any) => { calls.push(action); };
  return { calls, dispatch };
}

describe('crew pay parsing (shared helper)', () => {
  it('offers exactly Hour / Day / Flat choices', () => {
    expect(PAY_RATE_UNIT_OPTIONS.map(o => o.label)).toEqual(['Hour', 'Day', 'Flat']);
    expect(PAY_RATE_UNIT_OPTIONS.map(o => o.value)).toEqual(['hour', 'day', 'flat']);
  });

  it('parses valid currency to integer cents and rejects junk', () => {
    expect(parsePayRate('500')).toEqual({ valid: true, cents: 50000 });
    expect(parsePayRate('$1,250.50')).toEqual({ valid: true, cents: 125050 });
    expect(parsePayRate('12.3456')).toEqual({ valid: true, cents: 1235 });
    expect(parsePayRate('1,250').valid).toBe(false); // ambiguous — strict budget helper rejects
    expect(parsePayRate('')).toEqual({ valid: true });
    expect(parsePayRate('   ')).toEqual({ valid: true });
    expect(parsePayRate('week').valid).toBe(false);
    expect(parsePayRate('12abc').valid).toBe(false);
    expect(parsePayRate('-5').valid).toBe(false);
    expect(parsePayRate('0').valid).toBe(false);
    expect(formatPayRate(125050)).toBe('1250.50');
    expect(formatPayRate(undefined)).toBe('');
  });

  it('parses Per choices case-insensitively and rejects invalid periods', () => {
    expect(parsePayRateUnit('Hour')).toEqual({ valid: true, value: 'hour' });
    expect(parsePayRateUnit('day')).toEqual({ valid: true, value: 'day' });
    expect(parsePayRateUnit(' FLAT ')).toEqual({ valid: true, value: 'flat' });
    expect(parsePayRateUnit('')).toEqual({ valid: true });
    expect(parsePayRateUnit('week').valid).toBe(false);
    expect(formatPayRateUnit('day', { label: true })).toBe('Day');
    expect(formatPayRateUnit('week')).toBe('');
  });

  it('parses guarantee hours and rejects non-positive/junk', () => {
    expect(parsePayGuarantee('10')).toEqual({ valid: true, hours: 10 });
    expect(parsePayGuarantee('8.5')).toEqual({ valid: true, hours: 8.5 });
    expect(parsePayGuarantee('')).toEqual({ valid: true });
    expect(parsePayGuarantee('week').valid).toBe(false);
    expect(parsePayGuarantee('0').valid).toBe(false);
  });

  it('preserves stored values on invalid input and clears only on blank', () => {
    expect(crewPayPatch({ rate: 'week', rateUnit: 'week', guarantee: 'nope' })).toEqual({});
    expect(crewPayPatch({ rate: '', rateUnit: '', guarantee: '' })).toEqual({
      rateCents: null,
      rateUnit: null,
      guaranteeHours: null,
    });
    expect(crewPayPatch({ rate: '', rateUnit: '', guarantee: '' }, { clears: false })).toEqual({});
    expect(crewPayPatch({ rate: '500', rateUnit: 'Day', guarantee: '8' })).toEqual({
      rateCents: 50000,
      rateUnit: 'day',
      guaranteeHours: 8,
    });
  });
});

describe('Crew Glide pay columns and writes', () => {
  const defs = crewGlideConfig.columnDefs.filter(c => c.key !== 'actions');
  const byKey = Object.fromEntries(crewGlideConfig.columnDefs.map(c => [c.key, c]));

  it('is contact-first with role-level categories labelled/visible and pay hidden by default', () => {
    expect(defs.map(c => c.key)).toEqual(['name', 'role', 'phone', 'email', 'categories', 'rate', 'rateUnit', 'guarantee']);
    expect(defs.slice(0, 4).map(c => c.label)).toEqual(['Name', 'Role', 'Phone', 'Email']);
    expect(byKey.categories.label).toMatch(/role/i);
    expect(byKey.categories.description).toMatch(/everyone in this role/i);
    expect(byKey.categories.defaultVisible).not.toBe(false);
    expect(byKey.categories.priority).toBeGreaterThan(byKey.email.priority);
    for (const key of ['rate', 'rateUnit', 'guarantee']) {
      expect(byKey[key].defaultVisible).toBe(false);
      expect(byKey[key].group).toBe('Pay');
    }
    expect([byKey.rate.label, byKey.rateUnit.label, byKey.guarantee.label]).toEqual(['Rate', 'Per', 'Guarantee']);
    // Per uses the fixed SINGLE-value choice picker (no free-text entry, no comma list).
    expect(byKey.rateUnit.entityItems?.({} as any).map(i => i.name)).toEqual(['Hour', 'Day', 'Flat']);
    expect(byKey.rateUnit.multiValue).toBe(false);
    expect(byKey.categories.multiValue).toBe(true);
    expect(byKey.role.kind).toBe('category');
  });

  it('exposes stored pay in rows as dollars, choice label and hours', () => {
    const rows = crewGlideConfig.buildRows(project);
    expect(rows[0]).toMatchObject({ key: 'm1', rate: '500.00', rateUnit: 'Day', guarantee: '10' });
  });

  it('commits valid pay as integer cents / canonical unit and ignores invalid input', () => {
    const row = crewGlideConfig.buildRows(project)[0];
    const ok = captureDispatch();
    crewGlideConfig.commitEdit(ok.dispatch, row, 'rate', '$1,250.50', project);
    expect(ok.calls).toContainEqual({
      type: 'UPDATE_CREW_PERSON',
      payload: { role: 'producer', id: 'm1', updates: { rateCents: 125050 } },
    });
    const unit = captureDispatch();
    crewGlideConfig.commitEdit(unit.dispatch, row, 'rateUnit', 'Hour', project);
    expect(unit.calls[0].payload.updates).toEqual({ rateUnit: 'hour' });
    const invalid = captureDispatch();
    crewGlideConfig.commitEdit(invalid.dispatch, row, 'rate', 'week', project);
    crewGlideConfig.commitEdit(invalid.dispatch, row, 'rateUnit', 'week', project);
    crewGlideConfig.commitEdit(invalid.dispatch, row, 'guarantee', 'oops', project);
    expect(invalid.calls).toEqual([]);
    const clear = captureDispatch();
    crewGlideConfig.commitEdit(clear.dispatch, row, 'rate', '', project);
    expect(clear.calls[0].payload.updates).toEqual({ rateCents: null });
  });

  it('pay clears survive JSON room transport as null sentinels (never dropped undefined)', () => {
    const row = crewGlideConfig.buildRows(project)[0];
    const calls = captureDispatch();
    crewGlideConfig.commitEdit(calls.dispatch, row, 'rate', '', project);
    crewGlideConfig.commitEdit(calls.dispatch, row, 'rateUnit', '', project);
    crewGlideConfig.commitEdit(calls.dispatch, row, 'guarantee', '', project);
    expect(calls.calls).toHaveLength(3);
    let person: any = { ...project.crew.producer[0] };
    for (const action of calls.calls) {
      const wire = JSON.parse(JSON.stringify(action));
      expect(Object.keys(wire.payload.updates)).toHaveLength(1);
      expect(Object.values(wire.payload.updates)).toEqual([null]);
      person = { ...person, ...wire.payload.updates };
    }
    // Wire-delivered null clears render empty (and the reducer patch deletes
    // the optional field on apply rather than retaining a null sentinel).
    const after = crewGlideConfig.buildRows({
      ...project,
      crew: { ...project.crew, producer: [person] },
    })[0];
    expect(after).toMatchObject({ rate: '', rateUnit: '', guarantee: '' });
  });

  it('keeps pay intact on contact/role writes and CSV updates (contact-only CSV)', () => {
    const row = crewGlideConfig.buildRows(project)[0];
    const phone = captureDispatch();
    crewGlideConfig.commitEdit(phone.dispatch, row, 'phone', '555-0100', project);
    expect(phone.calls[0].payload.updates).toEqual({ phone: '555-0100' });

    const csv = captureDispatch();
    crewGlideConfig.commitImport(csv.dispatch, {
      count: 2,
      newCategories: [],
      newRoles: [],
      skipped: 0,
      people: [
        { roleLabel: 'Producer', name: 'MARY', phone: '555-0200', email: '' },
        { roleLabel: 'Producer', name: 'NEWBIE', phone: '555-0300', email: 'new@test.com' },
      ],
    } as any, project);
    const updates = csv.calls.filter(c => c.type === 'UPDATE_CREW_PERSON');
    expect(updates).toHaveLength(1);
    expect(updates[0].payload.updates).toEqual({ phone: '555-0200' });
    const add = csv.calls.find(c => c.type === 'ADD_CREW_PERSON');
    expect(add.payload.person.rateCents).toBeUndefined();
    expect(add.payload.person.rateUnit).toBeUndefined();
    expect(add.payload.person.guaranteeHours).toBeUndefined();
  });

  it('add-row uses the active scope role for default creation', () => {
    const scoped = captureDispatch();
    createCrewFromAddRow(scoped.dispatch, 'name', 'NEW PERSON', project, 'director');
    const add = scoped.calls.find(c => c.type === 'ADD_CREW_PERSON');
    expect(add.payload.role).toBe('director');

    const fallback = captureDispatch();
    createCrewFromAddRow(fallback.dispatch, 'name', 'OTHER', project);
    expect(fallback.calls.find(c => c.type === 'ADD_CREW_PERSON').payload.role).toBe('producer');

    const pay = captureDispatch();
    createCrewFromAddRow(pay.dispatch, 'rate', '250.50', project, 'director');
    const paid = pay.calls.find(c => c.type === 'ADD_CREW_PERSON');
    expect(paid.payload.role).toBe('director');
    expect(paid.payload.person.rateCents).toBe(25050);
  });
});

describe('Classic Crew pay commits', () => {
  it('loads pay fields as dollars/hours with raw unit choice', () => {
    const rows = crewManagerConfig.loadRows(project, 'producer');
    expect(rows[0]).toMatchObject({ rate: '500.00', rateUnit: 'day', guarantee: '10' });
    const per = crewManagerConfig.fields.find(f => f.key === 'rateUnit');
    expect(per?.render).toBeTypeOf('function');
    expect(crewManagerConfig.fields.find(f => f.key === 'rate')?.render).toBeTypeOf('function');
    expect(crewManagerConfig.fields.find(f => f.key === 'guarantee')?.render).toBeTypeOf('function');
  });

  it('preserves stored pay on invalid or unrelated edits, rounds cents and clears on blank', () => {
    const invalid = captureDispatch();
    crewManagerConfig.commitPlan(invalid.dispatch, {
      removes: [],
      adds: [],
      merges: [],
      dropKeys: [],
      updates: [{ id: 'm1', updates: { rate: 'week', rateUnit: 'week', guarantee: 'nope' } }],
    }, 'producer', project);
    expect(invalid.calls).toEqual([]);

    const unrelated = captureDispatch();
    crewManagerConfig.commitPlan(unrelated.dispatch, {
      removes: [],
      adds: [],
      merges: [],
      dropKeys: [],
      updates: [{ id: 'm1', updates: { email: 'new@test.com', rate: 'week' } }],
    }, 'producer', project);
    const upd = unrelated.calls.find(c => c.type === 'UPDATE_CREW_PERSON');
    expect(upd.payload.updates).toEqual({ email: 'new@test.com' });

    const valid = captureDispatch();
    crewManagerConfig.commitPlan(valid.dispatch, {
      removes: [],
      adds: [],
      merges: [],
      dropKeys: [],
      updates: [{ id: 'm1', updates: { rate: '12.3456', rateUnit: 'Hour', guarantee: '8' } }],
    }, 'producer', project);
    const v = valid.calls.find(c => c.type === 'UPDATE_CREW_PERSON');
    expect(v.payload.updates).toEqual({ rateCents: 1235, rateUnit: 'hour', guaranteeHours: 8 });

    const clear = captureDispatch();
    crewManagerConfig.commitPlan(clear.dispatch, {
      removes: [],
      adds: [],
      merges: [],
      dropKeys: [],
      updates: [{ id: 'm1', updates: { rate: '', rateUnit: '', guarantee: '' } }],
    }, 'producer', project);
    const c = clear.calls.find(c => c.type === 'UPDATE_CREW_PERSON');
    expect(c.payload.updates).toEqual({ rateCents: null, rateUnit: null, guaranteeHours: null });
    expect(JSON.parse(JSON.stringify(c.payload.updates))).toEqual({
      rateCents: null,
      rateUnit: null,
      guaranteeHours: null,
    });
  });

  it('adds new people with parsed integer-cent pay and no undefined pay keys for blanks', () => {
    const { calls, dispatch } = captureDispatch();
    crewManagerConfig.commitPlan(dispatch, {
      removes: [],
      adds: [
        { key: 'n1', id: 'n1', name: 'PAID', phone: '', email: '', rate: '$250.50', rateUnit: 'Day', guarantee: '10' },
        { key: 'n2', id: 'n2', name: 'BLANK', phone: '', email: '', rate: '', rateUnit: '', guarantee: '' },
      ],
      updates: [],
      merges: [],
      dropKeys: [],
    }, 'producer', project);
    const adds = calls.filter(c => c.type === 'ADD_CREW_PERSON');
    expect(adds[0].payload.person).toMatchObject({ rateCents: 25050, rateUnit: 'day', guaranteeHours: 10 });
    expect('rateCents' in adds[1].payload.person).toBe(false);
    expect('rateUnit' in adds[1].payload.person).toBe(false);
    expect('guaranteeHours' in adds[1].payload.person).toBe(false);
  });
});
