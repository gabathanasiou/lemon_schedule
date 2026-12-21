import { describe, it, expect } from 'vitest';
import {
  buildDefaultSlots,
  dayDepartments,
  deptReportToId,
  groupSlotsByDept,
  hasDeptPrecallOverride,
  reportToIdForDay,
  resolveSlotCall,
  resolveSlotReportToId,
  setDeptPrecall,
  setDeptReportTo,
  setSlotReportToId,
  slotsForDay,
  validateTemplateDepartmentDraft,
  validateTemplateSlotCallDraft,
  addSlot,
  removeSlot,
  assignSlotPerson,
  setSlotCall,
  setSlotNoCall,
} from '../dayCrew';
import type { DayCrewSlot, DayMeta, Project } from '../../types';

function proj(partial: Partial<Project> = {}): Project {
  return {
    crewRoles: [
      { key: 'dop', label: 'Director of Photography' },
      { key: 'secondAC', label: '2nd AC' },
      { key: 'boomOp', label: 'Boom Operator' },
    ],
    crew: {
      secondAC: [{ id: 'bob', name: 'Bob' }, { id: 'mark', name: 'Mark' }],
      dop: [{ id: 'ann', name: 'Ann' }],
    },
    crewTemplate: {},
    ...partial,
  } as unknown as Project;
}

describe('buildDefaultSlots', () => {
  it('one slot per role that has people, first person, catalog role order', () => {
    const slots = buildDefaultSlots(proj());
    expect(slots.map(s => [s.role, s.personId])).toEqual([
      ['dop', 'ann'],
      ['secondAC', 'bob'],
    ]);
  });

  it('omits roles with no people', () => {
    expect(buildDefaultSlots(proj()).some(s => s.role === 'boomOp')).toBe(false);
  });
});

describe('slotsForDay', () => {
  it('derives from the roster when there is no template or day crew', () => {
    expect(slotsForDay(proj(), {}).map(s => s.role)).toEqual(['dop', 'secondAC']);
  });

  it('inherits the template when the day has none', () => {
    const templateSlots: DayCrewSlot[] = [{ id: 't1', role: 'boomOp', personId: 'sue' }];
    const project = proj({ crew: { boomOp: [{ id: 'sue', name: 'Sue' }] }, crewTemplate: { slots: templateSlots } });
    expect(slotsForDay(project, {})).toBe(templateSlots);
  });

  it('the day list wins over the template', () => {
    const daySlots: DayCrewSlot[] = [{ id: 'd1', role: 'dop', personId: 'ann' }];
    const project = proj({ crewTemplate: { slots: [{ id: 't1', role: 'boomOp', personId: 'x' }] } });
    expect(slotsForDay(project, { crewSlots: daySlots })).toBe(daySlots);
  });

  it('materializes legacy crewIds/crewCalls as slots', () => {
    const slots = slotsForDay(proj(), { crewIds: ['mark'], crewCalls: [{ personId: 'mark', callTime: '-1h' }] });
    expect(slots).toHaveLength(1);
    expect(slots[0]).toMatchObject({ role: 'secondAC', personId: 'mark', callTime: '-1h' });
  });
});

describe('resolveSlotCall', () => {
  it('override anchors on the department call', () => {
    // day 08:00 → dept -1h = 07:00 → slot -30m = 06:30
    expect(resolveSlotCall({ id: 's', role: 'secondAC', personId: 'bob', callTime: '-30m' }, '-1h', '08:00')).toBe('06:30');
  });
  it('noCall wins over everything', () => {
    expect(resolveSlotCall({ id: 's', role: 'secondAC', personId: 'bob', callTime: '-30m', noCall: true }, '-1h', '08:00')).toBe('');
  });
  it('falls back to the department call', () => {
    expect(resolveSlotCall({ id: 's', role: 'secondAC', personId: 'bob' }, '-1h', '08:00')).toBe('07:00');
  });
});

describe('groupSlotsByDept', () => {
  it('groups by catalog department and computes the dept call', () => {
    const project = proj();
    const meta: DayMeta = { departmentPrecalls: { Camera: '-1h' } };
    const groups = groupSlotsByDept(project, meta, buildDefaultSlots(project), '08:00');
    expect(groups.map(g => g.dept)).toEqual(['Camera']);
    expect(groups[0].slots.map(s => s.role)).toEqual(['dop', 'secondAC']);
    expect(groups[0].deptCall).toBe('07:00');
    expect(groups[0].excluded).toBe(false);
  });

  it('flags excluded departments', () => {
    const project = proj();
    const groups = groupSlotsByDept(project, { excludedCrewDepts: ['Camera'] }, buildDefaultSlots(project), '08:00');
    expect(groups[0].excluded).toBe(true);
  });
});

describe('dayDepartments + setDeptPrecall (item 159)', () => {
  it('unions slot-list departments with pre-call-only departments, resolved', () => {
    const project = proj({ crewTemplate: { departmentPrecalls: { Camera: '-30m', Sound: '-1h' } } });
    const depts = dayDepartments(project, {}, '08:00');
    // Camera (dop/secondAC slots) + Sound (pre-call only), display order.
    expect(depts.map(d => d.dept)).toContain('Camera');
    expect(depts.map(d => d.dept)).toContain('Sound');
    const camera = depts.find(d => d.dept === 'Camera')!;
    expect(camera.precall).toBe('-30m');
    expect(camera.deptCall).toBe('07:30');
    const sound = depts.find(d => d.dept === 'Sound')!;
    expect(sound.deptCall).toBe('07:00');
  });

  it('day pre-call overrides the template; no pre-call resolves to the day call', () => {
    const project = proj({ crewTemplate: { departmentPrecalls: { Camera: '-30m' } } });
    const depts = dayDepartments(project, { departmentPrecalls: { Camera: '-1h' } }, '08:00');
    expect(depts.find(d => d.dept === 'Camera')!.deptCall).toBe('07:00');
  });

  it('carries the excluded flag through the pool', () => {
    const project = proj();
    const depts = dayDepartments(project, { excludedCrewDepts: ['Camera'] }, '08:00');
    expect(depts.find(d => d.dept === 'Camera')!.excluded).toBe(true);
  });

  it('setDeptPrecall sets, clears and prunes', () => {
    expect(setDeptPrecall({}, 'Camera', '-30m')).toEqual({ departmentPrecalls: { Camera: '-30m' } });
    expect(setDeptPrecall({ departmentPrecalls: { Camera: '-30m' } }, 'Camera', '')).toEqual({ departmentPrecalls: undefined });
    expect(setDeptPrecall({ departmentPrecalls: { Camera: '-30m', Sound: '-1h' } }, 'Camera', '')).toEqual({ departmentPrecalls: { Sound: '-1h' } });
  });

  it('clearing a template-inherited pre-call stores an explicit none for the day', () => {
    const template = { Camera: '-30m' };
    expect(setDeptPrecall({}, 'Camera', '', template)).toEqual({ departmentPrecalls: { Camera: '' } });
    expect(hasDeptPrecallOverride({ departmentPrecalls: { Camera: '' } }, 'Camera')).toBe(true);
    expect(hasDeptPrecallOverride({}, 'Camera')).toBe(false);

    // Effective pre-call is none and the department falls back to the day call.
    const project = proj({ crewTemplate: { departmentPrecalls: template } });
    const meta: DayMeta = { departmentPrecalls: { Camera: '' } };
    const depts = dayDepartments(project, meta, '08:00');
    const camera = depts.find(d => d.dept === 'Camera')!;
    expect(camera.precall).toBe('');
    expect(camera.deptCall).toBe('08:00');
    const groups = groupSlotsByDept(project, meta, buildDefaultSlots(project), '08:00');
    expect(groups.find(g => g.dept === 'Camera')?.precall).toBe('');
    expect(groups.find(g => g.dept === 'Camera')?.deptCall).toBe('08:00');

    // Clearing the other way (no template) prunes the key; re-entering a value
    // replaces the explicit none.
    expect(setDeptPrecall(meta, 'Camera', '-1h', template)).toEqual({ departmentPrecalls: { Camera: '-1h' } });
    expect(setDeptPrecall({ departmentPrecalls: { Camera: '' } }, 'Camera', '')).toEqual({ departmentPrecalls: undefined });
  });
});

describe('Report to (item 156)', () => {
  const project = proj({
    crewTemplate: { reportToId: 'loc-unit', departmentReportTo: { Camera: 'loc-stage5' } },
  });

  it('resolves slot → department → everyone default (location ids)', () => {
    expect(reportToIdForDay(project, {})).toBe('loc-unit');
    expect(deptReportToId(project, {}, 'Camera')).toBe('loc-stage5');
    expect(resolveSlotReportToId({ id: 's', role: 'secondAC' }, 'loc-stage5', 'loc-unit')).toBe('loc-stage5');
    expect(resolveSlotReportToId({ id: 's', role: 'secondAC', reportToId: 'loc-ad' }, 'loc-stage5', 'loc-unit')).toBe('loc-ad');
    expect(resolveSlotReportToId({ id: 's', role: 'secondAC' }, '', 'loc-unit')).toBe('loc-unit');
    expect(resolveSlotReportToId({ id: 's', role: 'secondAC' }, '', '')).toBe('');
  });

  it('day overrides beat the template defaults', () => {
    const meta: DayMeta = { reportToId: 'loc-site', departmentReportTo: { Camera: 'loc-stage7' } };
    expect(reportToIdForDay(project, meta)).toBe('loc-site');
    expect(deptReportToId(project, meta, 'Camera')).toBe('loc-stage7');
    // An un-overridden department still falls back to the template.
    expect(deptReportToId(project, meta, 'Sound')).toBe('');
  });

  it('carries the department default through groupSlotsByDept', () => {
    const groups = groupSlotsByDept(project, {}, buildDefaultSlots(project), '08:00');
    expect(groups[0].reportToId).toBe('loc-stage5');
  });

  it('setDeptReportTo sets, clears and prunes', () => {
    expect(setDeptReportTo({}, 'Camera', 'loc-stage5')).toEqual({ departmentReportTo: { Camera: 'loc-stage5' } });
    expect(setDeptReportTo({ departmentReportTo: { Camera: 'loc-stage5' } }, 'Camera', '')).toEqual({ departmentReportTo: undefined });
    expect(setDeptReportTo({ departmentReportTo: { Camera: 'loc-stage5', Sound: 'loc-unit' } }, 'Camera', '')).toEqual({ departmentReportTo: { Sound: 'loc-unit' } });
  });

  it('setSlotReportToId sets / clears one slot only', () => {
    const base: DayCrewSlot[] = [
      { id: 'a', role: 'secondAC', personId: 'bob' },
      { id: 'b', role: 'dop', personId: 'ann' },
    ];
    const set = setSlotReportToId(base, 'a', 'loc-unit');
    expect(set[0].reportToId).toBe('loc-unit');
    expect(set[1].reportToId).toBeUndefined();
    expect(setSlotReportToId(set, 'a', '')[0].reportToId).toBeUndefined();
    expect(setSlotReportToId(base, 'a', 'x')).not.toBe(base);
  });
});

describe('slot mutations', () => {
  const base: DayCrewSlot[] = [{ id: 'a', role: 'secondAC', personId: 'bob' }];

  it('adds and removes', () => {
    const added = addSlot(base, 'secondAC', 'mark');
    expect(added).toHaveLength(2);
    expect(removeSlot(added, 'a')).toHaveLength(1);
  });

  it('assigns a person without touching the call', () => {
    const withCall = setSlotCall(base, 'a', '-1h');
    expect(assignSlotPerson(withCall, 'a', 'mark')[0]).toMatchObject({ personId: 'mark', callTime: '-1h' });
    expect(assignSlotPerson(withCall, 'a', undefined)[0].personId).toBeUndefined();
  });

  it('setSlotCall clears noCall; setSlotNoCall clears the call', () => {
    const noCall = setSlotNoCall(base, 'a', true);
    expect(noCall[0].noCall).toBe(true);
    const called = setSlotCall(noCall, 'a', '-1h');
    expect(called[0].noCall).toBeUndefined();
    expect(called[0].callTime).toBe('-1h');
    const cleared = setSlotCall(called, 'a', '');
    expect(cleared[0].callTime).toBeUndefined();
    expect(cleared[0].noCall).toBeUndefined();
  });
});

describe('validateTemplateDepartmentDraft', () => {
  it('accepts plain offsets, absolute times and valid live references without a shoot day', () => {
    const project = proj();
    expect(validateTemplateDepartmentDraft(project, {}, 'Camera', '-30m')).toEqual({ status: 'clock' });
    expect(validateTemplateDepartmentDraft(project, {}, 'Camera', '07:30')).toEqual({ status: 'clock' });
    expect(validateTemplateDepartmentDraft(project, {}, 'Camera', '@day - 30m')).toEqual({ status: 'clock' });
    expect(validateTemplateDepartmentDraft(
      project,
      { Camera: '@day - 30m' },
      'Production',
      '@dept:Camera - 15m',
    )).toEqual({ status: 'clock' });
  });

  it('reports a self-cycle, a two-department cycle and a missing source with the path', () => {
    const project = proj();
    const self = validateTemplateDepartmentDraft(project, {}, 'Camera', '@dept:Camera');
    expect(self.status).toBe('error');
    expect(self.issue?.code).toBe('cycle');
    expect(self.issue?.message).toContain('Camera → Camera');

    const cycle = validateTemplateDepartmentDraft(
      project,
      { Production: '@dept:Camera - 15m' },
      'Camera',
      '@dept:Production - 30m',
    );
    expect(cycle.status).toBe('error');
    expect(cycle.issue?.code).toBe('cycle');
    expect(cycle.issue?.message).toContain('Camera → Production → Camera');

    const missing = validateTemplateDepartmentDraft(project, {}, 'Production', '@dept:Missing - 10m');
    expect(missing.status).toBe('error');
    expect(missing.issue?.code).toBe('missing-source');
    expect(missing.issue?.message).toContain('Missing');
    expect(missing.time).toBeUndefined();
  });

  it('rejects malformed expressions and returns empty for blank clears', () => {
    const project = proj();
    expect(validateTemplateDepartmentDraft(project, {}, 'Camera', '')).toEqual({ status: 'empty' });
    const bad = validateTemplateDepartmentDraft(project, {}, 'Camera', 'garbage');
    expect(bad.status).toBe('error');
    expect(bad.issue?.code).toBe('invalid-expression');
  });
});

describe('validateTemplateSlotCallDraft', () => {
  it('accepts relative offsets, absolute clocks and call references without a shoot day', () => {
    const project = proj();
    expect(validateTemplateSlotCallDraft(project, {}, 'Camera', '+2h')).toEqual({ status: 'clock' });
    expect(validateTemplateSlotCallDraft(project, {}, 'Camera', '-30m')).toEqual({ status: 'clock' });
    expect(validateTemplateSlotCallDraft(project, {}, 'Camera', '07:30')).toEqual({ status: 'clock' });
    expect(validateTemplateSlotCallDraft(project, {}, 'Camera', '@day - 30m')).toEqual({ status: 'clock' });
    expect(validateTemplateSlotCallDraft(project, { Camera: '@day - 30m' }, 'Camera', '@dept:Camera - 15m'))
      .toEqual({ status: 'clock' });
    // A known department with no template precall falls back to the placeholder day call.
    expect(validateTemplateSlotCallDraft(project, {}, 'Camera', '@dept:Production - 15m', ['Production']))
      .toEqual({ status: 'clock' });
  });

  it('rejects malformed expressions, missing sources and template cycles structurally', () => {
    const project = proj();
    expect(validateTemplateSlotCallDraft(project, {}, 'Camera', '')).toEqual({ status: 'empty' });
    expect(validateTemplateSlotCallDraft(project, {}, 'Camera', '-')).toEqual({ status: 'empty' });
    const bad = validateTemplateSlotCallDraft(project, {}, 'Camera', 'garbage');
    expect(bad.status).toBe('error');
    expect(bad.issue?.code).toBe('invalid-expression');

    const missing = validateTemplateSlotCallDraft(project, {}, 'Camera', '@dept:Missing - 10m');
    expect(missing.status).toBe('error');
    expect(missing.issue?.message).toContain('Missing');

    const cycle = validateTemplateSlotCallDraft(
      project,
      { Camera: '@dept:Production - 10m', Production: '@dept:Camera - 15m' },
      'Camera',
      '@day - 30m',
    );
    expect(cycle.status).toBe('error');
    expect(cycle.issue?.code).toBe('cycle');
  });
});
