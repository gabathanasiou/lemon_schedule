import { describe, it, expect } from 'vitest';
import {
  compareDailyReport,
  regenerateDailyReport,
  removedReportCast,
  removedReportCrew,
  REMOVED_CREW_NOTE,
} from '../dailyReportRegeneration';
import { resolveDailyReportCrew } from '../dailyReport';
import type { DailyReport, DailyReportBaseline, DailyReportBaselineCrew } from '../../types';

function crew(partial: Partial<DailyReportBaselineCrew> & Pick<DailyReportBaselineCrew, 'slotId' | 'personId' | 'name'>): DailyReportBaselineCrew {
  return {
    roleKey: 'operator',
    roleLabel: 'Operator',
    dept: 'Camera',
    plannedCall: '08:00',
    ...partial,
  };
}

function baseline(overrides: Partial<DailyReportBaseline> = {}): DailyReportBaseline {
  return {
    dayLabel: 'Day 12',
    date: '2026-12-15',
    chronoDay: 12,
    generalCall: '08:00',
    plannedWrap: '19:00',
    firstCall: '08:00',
    plannedLunchMin: 60,
    plannedLunchLabel: 'Lunch',
    plannedLunchTime: '13:00',
    breaks: [{ id: 'b1', label: 'Lunch', durationMin: 60, time: '13:00', isLunch: true }],
    crew: [
      crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
      crew({ slotId: 's2', personId: 'p2', name: 'Ben', roleKey: 'secondAC', roleLabel: '2nd AC' }),
      crew({ slotId: 's3', personId: 'p3', name: 'Cara', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer', plannedCall: '09:00' }),
    ],
    cast: [{ category: 'cast', key: '1', boardId: '1', name: 'GEORGE', plannedCall: '08:00' }],
    elements: [{ category: 'props', key: 'WATCH', boardId: '10', name: 'WATCH', plannedCall: '08:00' }],
    scenes: [{ rowId: 'r1', sceneId: 'sc1', sceneNumber: '1', callTime: '08:00', durationMin: 60, pages: 2 }],
    locations: { master: 'Studio', keys: ['Kitchen'] },
    notes: 'Bring umbrellas',
    ...overrides,
  };
}

type TestReport = Partial<DailyReport> & {
  history?: Omit<DailyReport, 'history'>[];
};

function report(overrides: TestReport = {}): DailyReport {
  const source = {
    scheduleVersionId: 'sv1',
    scheduleVersionName: 'Schedule v01',
    calendarVersionId: 'cv1',
    calendarVersionName: 'Calendar v01',
    governingRowId: 'row-day-12',
    productionDayId: 'day-stable-1',
    sectionIndex: 11,
    date: '2026-12-15',
    dayLabel: 'Day 12',
  };
  return {
    id: 'dr-1',
    status: 'draft',
    revision: 1,
    createdAt: '2026-12-15T07:15:00.000Z',
    source,
    baseline: baseline(),
    actuals: {},
    ...overrides,
  };
}

function currentFrom(nextBaseline: DailyReportBaseline, at = '2026-12-16T07:15:00.000Z'): DailyReport {
  return report({
    id: 'dr-current',
    revision: 1,
    createdAt: at,
    source: {
      scheduleVersionId: 'sv2',
      scheduleVersionName: 'Schedule v02',
      calendarVersionId: 'cv1',
      calendarVersionName: 'Calendar v01',
      governingRowId: 'row-day-12',
      sectionIndex: 11,
      date: nextBaseline.date,
      dayLabel: nextBaseline.dayLabel,
    },
    baseline: nextBaseline,
    actuals: {},
  });
}

describe('Daily Production Report — regeneration comparison', () => {
  it('reports updated, added and removed plan rows with stable identities and counts recorded entries', () => {
    const saved = report({
      actuals: {
        day: { wrap: '20:00' },
        departments: { Camera: { lunch: { kind: 'missed' } } },
        assignments: { s1: { call: '08:05' }, s2: { wrap: '20:15' } },
      },
    });
    const next = baseline({
      generalCall: '08:30',
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna', plannedCall: '09:00' }),
        // Ben (s2) removed.
        crew({ slotId: 's3', personId: 'p3', name: 'Cara', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer', plannedCall: '09:00' }),
        crew({ slotId: 's4', personId: 'p4', name: 'Dave', roleKey: 'bestBoy', roleLabel: 'Best Boy' }),
      ],
      cast: [{ category: 'cast', key: '1', boardId: '1', name: 'GEORGE', plannedCall: '09:30' }],
      scenes: [{ rowId: 'r1', sceneId: 'sc1', sceneNumber: '1', callTime: '09:00', durationMin: 90, pages: 2 }],
    });
    const before = JSON.stringify(saved);
    const result = compareDailyReport(saved, next);
    expect(JSON.stringify(saved)).toBe(before); // preview is inert

    const kinds = result.changes.map(c => c.kind);
    expect(kinds).toContain('updated');
    expect(kinds).toContain('added');
    expect(kinds).toContain('removed');
    expect(result.recordedCount).toBe(4);

    const generalCall = result.changes.find(c => c.label === 'Day · General call');
    expect(generalCall).toMatchObject({ kind: 'updated', before: '08:00', after: '08:30' });

    const annaCall = result.changes.find(c => c.label.includes('Call') && c.label.includes('Anna'));
    expect(annaCall).toMatchObject({ kind: 'updated', before: '08:00', after: '09:00' });
    expect(annaCall?.outcome).toContain('explicit actual call 08:05');

    const ben = result.changes.find(c => c.kind === 'removed' && c.before.includes('Ben'));
    expect(ben?.label).toContain('2nd AC');
    expect(ben?.outcome).toContain('No longer scheduled');

    const dave = result.changes.find(c => c.kind === 'added' && c.after.includes('Dave'));
    expect(dave?.outcome).toContain('unreported');

    const sceneCall = result.changes.find(c => c.label === 'Scene call · 1');
    expect(sceneCall).toMatchObject({ before: '08:00', after: '09:00' });
    const sceneDuration = result.changes.find(c => c.label === 'Scene duration · 1');
    expect(sceneDuration).toMatchObject({ before: '60m', after: '90m' });
  });

  it('flags renamed/recycled cast identities for review and ignores untracked legacy elements', () => {
    const saved = report({
      actuals: {
        assignments: {
          s1: { call: '08:05' },
        },
      },
    });
    const next = baseline({
      cast: [
        // Same display name, different cast id (recycled label).
        { category: 'cast', key: '2', boardId: '2', name: 'GEORGE', plannedCall: '08:00' },
      ],
      elements: [
        // Untracked legacy element change; no resources snapshot exists.
        { category: 'props', key: 'RADIO', boardId: '10', name: 'RADIO', plannedCall: '08:15' },
      ],
    });
    const result = compareDailyReport(saved, next);
    const castReview = result.changes.find(c => c.kind === 'review' && c.label.startsWith('Cast identity'));
    expect(castReview).toBeTruthy();
    expect(castReview?.before).toContain('GEORGE');
    expect(castReview?.after).toContain('GEORGE');
    expect(castReview?.outcome).toContain('Review');
    expect(result.changes.some(c => c.kind === 'updated' && c.label.includes('Cast'))).toBe(false);
    expect(result.changes.some(c => c.kind === 'removed' && c.before.includes('GEORGE'))).toBe(false);
    expect(result.changes.some(c => c.kind === 'added' && c.after.includes('GEORGE'))).toBe(false);
    expect(result.changes.some(c => c.label.startsWith('Resource'))).toBe(false);
    expect(result.changes).toHaveLength(1);
  });

  it('never matches cast solely on mutable Board ID or name; untracked legacy elements emit no resource rows', () => {
    // Exact unchanged plan: zero changes.
    expect(compareDailyReport(report(), baseline()).changes).toEqual([]);

    // Cast renamed under the same Board ID: review, not a silent update.
    const castRename = compareDailyReport(report(), baseline({
      cast: [{ category: 'cast', key: '1', boardId: '1', name: 'GEORGE JR', plannedCall: '08:00' }],
    }));
    expect(castRename.changes).toHaveLength(1);
    expect(castRename.changes[0]).toMatchObject({ kind: 'review' });
    expect(castRename.changes[0].label).toContain('Cast identity');
    expect(castRename.changes.some(c => c.kind === 'updated')).toBe(false);

    // Legacy non-cast elements without a resources snapshot never emit rows,
    // even when Board IDs or labels change.
    const boardReassigned = compareDailyReport(report(), baseline({
      elements: [{ category: 'props', key: 'WATCH', boardId: '11', name: 'WATCH', plannedCall: '08:00' }],
    }));
    expect(boardReassigned.changes).toEqual([]);

    const recycledBoard = compareDailyReport(report(), baseline({
      elements: [{ category: 'props', key: 'RADIO', boardId: '10', name: 'RADIO', plannedCall: '08:00' }],
    }));
    expect(recycledBoard.changes).toEqual([]);

    const noBoard = baseline({
      elements: [{ category: 'props', key: 'WATCH', name: 'WATCH', plannedCall: '08:00' }],
    });
    const noBoardReport = report({ baseline: noBoard });
    expect(compareDailyReport(noBoardReport, baseline({
      elements: [{ category: 'props', key: 'WATCH', name: 'WATCH', plannedCall: '08:00' }],
    })).changes).toEqual([]);
    const nameOnlyChange = compareDailyReport(noBoardReport, baseline({
      elements: [{ category: 'props', key: 'WATCH', name: 'WATCH', plannedCall: '09:00' }],
    }));
    expect(nameOnlyChange.changes).toEqual([]);

    const replaced = compareDailyReport(report(), baseline({
      elements: [{ category: 'props', key: 'RADIO', boardId: '12', name: 'RADIO', plannedCall: '08:00' }],
    }));
    expect(replaced.changes).toEqual([]);
  });

  it('does not invent resource rows for a legacy baseline with no resources snapshot', () => {
    const saved = report();
    const next = baseline({
      elements: [{ category: 'props', key: 'WATCH', boardId: '10', name: 'WATCH', plannedCall: '09:00' }],
      resources: [{
        category: 'props',
        key: 'WATCH',
        name: 'WATCH',
        boardId: '10',
        plannedStages: { arrive: '08:00' },
      }],
    });
    const result = compareDailyReport(saved, next);
    expect(result.changes.some(c => c.label.startsWith('Resource'))).toBe(false);
  });

  it('flags slot replacements, duplicate assignments and moved assignments for review', () => {
    const saved = report({
      actuals: { assignments: { s2: { call: '08:10' }, s3: { wrap: '18:00' } } },
    });
    const next = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        // Replacement in Ben's slot.
        crew({ slotId: 's2', personId: 'p4', name: 'Theo', roleKey: 'secondAC', roleLabel: '2nd AC' }),
        // Cara's assignment moved to a new slot id.
        crew({ slotId: 's9', personId: 'p3', name: 'Cara', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer', plannedCall: '09:00' }),
      ],
    });
    const result = compareDailyReport(saved, next);
    const replacementReview = result.changes.find(c => c.kind === 'review' && c.label.startsWith('Replacement') && c.before === 'Ben' && c.after === 'Theo');
    expect(replacementReview).toBeTruthy();
    expect(replacementReview?.outcome).toContain('keeps recorded work as No longer scheduled');
    expect(replacementReview?.outcome).toContain('Theo starts unreported');
    expect(result.changes.some(c => c.kind === 'review' && c.label.startsWith('Assignment moved') && c.before.includes('s3'))).toBe(true);
    expect(result.changes.some(c => c.kind === 'removed' && c.before.includes('Ben'))).toBe(true);
    expect(result.changes.some(c => c.kind === 'added' && c.after.includes('Theo'))).toBe(true);
    expect(result.changes.some(c => c.kind === 'added' && c.after.includes('Cara'))).toBe(true);

    const split = report({
      baseline: baseline({
        crew: [
          crew({ slotId: 'a1', personId: 'p1', name: 'Anna', roleKey: 'operator', roleLabel: 'Operator' }),
          crew({ slotId: 'a2', personId: 'p1', name: 'Anna', roleKey: 'loader', roleLabel: 'Loader' }),
        ],
      }),
    });
    const splitResult = compareDailyReport(split, split.baseline);
    expect(splitResult.changes.some(c => c.kind === 'review' && c.label.startsWith('Split roles') && c.label.includes('Anna'))).toBe(true);

    const duplicate = report({
      baseline: baseline({
        crew: [
          crew({ slotId: 'dup', personId: 'p1', name: 'Anna' }),
          crew({ slotId: 'dup', personId: 'p2', name: 'Ben' }),
        ],
      }),
    });
    const dupResult = compareDailyReport(duplicate, baseline());
    expect(dupResult.changes.some(c => c.kind === 'review' && c.label.startsWith('Ambiguous assignment') && c.label.includes('dup'))).toBe(true);
  });

  it('describes removed inherited-only rows as having no personal actuals', () => {
    const saved = report({
      actuals: { departments: { Camera: { wrap: '20:00' } } },
    });
    const next = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        // Ben (s2) removed without any explicit assignment actual.
      ],
    });
    const comparison = compareDailyReport(saved, next);
    const removedBen = comparison.changes.find(c => c.kind === 'removed' && c.before.includes('Ben'));
    expect(removedBen).toBeTruthy();
    expect(removedBen?.outcome).toContain('no personal actuals');
    expect(removedBen?.outcome).not.toContain('recorded work kept');
    expect(removedBen?.outcome).not.toContain('No longer scheduled');
    expect(comparison.recordedCount).toBe(1); // the department actual only

    const nextReport = regenerateDailyReport(saved, currentFrom(next), 'keep');
    expect(nextReport.actuals.assignments).toBeUndefined();
    expect(nextReport.actuals.departments).toEqual({ Camera: { wrap: '20:00' } });
    expect(removedReportCrew(nextReport)).toEqual([]);
    expect(nextReport.baseline.crew.map(c => c.name)).toEqual(['Anna']);
  });

  it('tailors replacement review to inherited-only timing without transferring it as personal work', () => {
    const saved = report({
      actuals: { departments: { Camera: { wrap: '20:00' } } },
    });
    const next = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        crew({ slotId: 's2', personId: 'p4', name: 'Theo', roleKey: 'secondAC', roleLabel: '2nd AC' }),
        crew({ slotId: 's3', personId: 'p3', name: 'Cara', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer', plannedCall: '09:00' }),
      ],
    });
    const comparison = compareDailyReport(saved, next);
    const removedBen = comparison.changes.find(c => c.kind === 'removed' && c.before.includes('Ben'));
    expect(removedBen?.outcome).toContain('no personal actuals');
    expect(removedBen?.outcome).not.toContain('recorded work kept');
    const replacement = comparison.changes.find(c => c.kind === 'review' && c.label.startsWith('Replacement') && c.before === 'Ben' && c.after === 'Theo');
    expect(replacement).toBeTruthy();
    expect(replacement?.outcome).toContain('has no personal actuals');
    expect(replacement?.outcome).toContain('inherited day/department timing is not personal work');
    expect(replacement?.outcome).toContain('Theo starts unreported');
    expect(replacement?.outcome).not.toContain('keeps recorded work');
    expect(replacement?.outcome).not.toContain('No longer scheduled');

    const nextReport = regenerateDailyReport(saved, currentFrom(next), 'keep');
    expect(nextReport.actuals.assignments).toBeUndefined();
    expect(nextReport.actuals.departments).toEqual({ Camera: { wrap: '20:00' } });
    expect(removedReportCrew(nextReport)).toEqual([]);
    // Inherited default may resolve for the current dept member, but never as
    // an explicit personal assignment actual for the replacement.
    const theo = nextReport.baseline.crew.find(c => c.slotId === 's2')!;
    expect(resolveDailyReportCrew(nextReport, theo)).toMatchObject({
      callTime: '08:00',
      callSource: 'planned',
      wrapTime: '20:00',
      wrapSource: 'department',
    });
    expect(nextReport.actuals.assignments?.['s2']).toBeUndefined();
  });

  it('flags a moved day date for verification', () => {
    const saved = report();
    const next = baseline({ date: '2026-12-16' });
    const result = compareDailyReport(saved, next);
    const moved = result.changes.find(c => c.kind === 'review' && c.label === 'Day · Date');
    expect(moved).toMatchObject({ before: '2026-12-15', after: '2026-12-16' });
    expect(moved?.outcome).toContain('verify');
  });

  it('matches scenes by scene identity rather than row id or number', () => {
    const saved = report();
    const next = baseline({
      scenes: [
        // Same scene id moved to another row, renumbered.
        { rowId: 'r9', sceneId: 'sc1', sceneNumber: '4', callTime: '10:00', durationMin: 60, pages: 2 },
        // New scene with the old number must not match by number.
        { rowId: 'r2', sceneId: 'sc2', sceneNumber: '1', callTime: '08:00', durationMin: 30, pages: 1 },
      ],
    });
    const result = compareDailyReport(saved, next);
    expect(result.changes.some(c => c.kind === 'updated' && c.label === 'Scene number · 1')).toBe(true);
    expect(result.changes.some(c => c.kind === 'updated' && c.label === 'Scene call · 4')).toBe(true);
    expect(result.changes.some(c => c.kind === 'added' && c.label === 'Scene · 1')).toBe(true);
    expect(result.changes.some(c => c.kind === 'removed')).toBe(false);
  });
});

describe('Daily Production Report — regeneration revisions', () => {
  it('keep mode preserves identity, latest source/baseline, explicit vs inherited actuals and flat history', () => {
    const saved: DailyReport = report({
      actuals: {
        day: { call: '08:10' },
        departments: { Camera: { wrap: '20:00' } },
        assignments: {
          s1: { wrap: '20:30' }, // explicit wrap; call inherits the revised plan
          s3: { call: '09:05' }, // explicit call stays
        },
      },
    });
    const nextBaseline = baseline({
      generalCall: '08:30',
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna', plannedCall: '09:00' }),
        crew({ slotId: 's2', personId: 'p2', name: 'Ben', roleKey: 'secondAC', roleLabel: '2nd AC', plannedCall: '09:00' }),
        crew({ slotId: 's3', personId: 'p3', name: 'Cara', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer', plannedCall: '10:00' }),
      ],
    });
    const current = currentFrom(nextBaseline);
    const snapshotBefore = JSON.stringify(saved);
    const currentBefore = JSON.stringify(current);

    const next = regenerateDailyReport(saved, current, 'keep') as DailyReport & {
      history?: Omit<DailyReport, 'history'>[];
    };

    expect(JSON.stringify(saved)).toBe(snapshotBefore);
    expect(JSON.stringify(current)).toBe(currentBefore);

    expect(next.id).toBe('dr-1');
    expect(next.createdAt).toBe('2026-12-15T07:15:00.000Z');
    expect(next.revision).toBe(2);
    expect(next.source.productionDayId).toBe('day-stable-1');
    expect(next.source).toEqual({ ...current.source, productionDayId: 'day-stable-1' });
    expect(next.baseline).toEqual(nextBaseline);
    expect(next.baseline).not.toBe(current.baseline);

    // Explicit actuals stay; inherited call is NOT written as an actual.
    expect(next.actuals.day).toEqual({ call: '08:10' });
    expect(next.actuals.departments).toEqual({ Camera: { wrap: '20:00' } });
    expect(next.actuals.assignments?.s1).toEqual({ wrap: '20:30' });
    expect(next.actuals.assignments?.s1?.call).toBeUndefined();
    expect(next.actuals.assignments?.s3).toEqual({ call: '09:05' });

    expect(next.history).toHaveLength(1);
    expect(next.history?.[0]).toEqual(saved);
    expect('history' in (next.history?.[0] as object)).toBe(false);
    expect(next.history?.[0]).not.toBe(saved);
  });

  it('keep mode retains removed crew with recorded work under a distinct key and keeps the baseline pristine', () => {
    const saved = report({
      actuals: {
        assignments: {
          s2: { call: '08:10', wrap: '20:00' }, // Ben recorded two hours+; slot s2 is now Theo
          s3: { call: '09:05' }, // Cara removed with recorded work
        },
      },
    });
    const nextBaseline = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        crew({ slotId: 's2', personId: 'p4', name: 'Theo', roleKey: 'secondAC', roleLabel: '2nd AC' }),
      ],
    });
    const current = currentFrom(nextBaseline);
    const next = regenerateDailyReport(saved, current, 'keep');

    // Current baseline stays pristine: only scheduled people, no retained rows.
    expect(next.baseline).toEqual(nextBaseline);
    expect(next.baseline.crew.map(c => c.name)).toEqual(['Anna', 'Theo']);

    // Replacement does not inherit Ben's actuals.
    expect(next.actuals.assignments?.s2).toBeUndefined();
    const retainedKeys = Object.keys(next.actuals.assignments || {}).filter(k => !['s1', 's2', 's3'].includes(k));
    expect(retainedKeys).toHaveLength(2);
    const removed = removedReportCrew(next);
    expect(removed.map(c => c.name)).toEqual(['Ben', 'Cara']);
    const ben = removed.find(c => c.name === 'Ben')!;
    expect(ben.slotId).not.toBe('s2');
    expect(ben).toMatchObject({ personId: 'p2', noCall: true });
    expect(ben.note).toContain(REMOVED_CREW_NOTE);
    expect(next.actuals.assignments?.[ben.slotId]).toEqual({ call: '08:10', wrap: '20:00' });

    // Cara was also removed with recorded work and is retained separately.
    const cara = removed.find(c => c.name === 'Cara')!;
    expect(cara.slotId).not.toBe('s3');
    expect(cara.slotId).not.toBe(ben.slotId);
    expect(cara.note).toContain(REMOVED_CREW_NOTE);
    expect(next.actuals.assignments?.[cara.slotId]).toEqual({ call: '09:05' });
  });

  it('removed crew without recorded work are not retained', () => {
    const saved = report({
      actuals: { assignments: { s2: { call: '08:10' } } }, // only Ben recorded; Cara did not
    });
    const next = regenerateDailyReport(saved, currentFrom(baseline({ crew: [crew({ slotId: 's1', personId: 'p1', name: 'Anna' })] })), 'keep');
    const removed = removedReportCrew(next);
    expect(removed.map(c => c.name)).toEqual(['Ben']);
    expect(next.actuals.assignments?.s3).toBeUndefined();
  });

  it('fresh mode clears actuals, retains the previous revision in history and preserves identity', () => {
    const { history: _prior, ...savedFlat } = report();
    const saved = report({
      revision: 2,
      actuals: {
        day: { wrap: '20:00' },
        assignments: { s2: { call: '08:10' } },
      },
      history: [savedFlat],
    });
    const nextBaseline = baseline({ generalCall: '08:30' });
    const next = regenerateDailyReport(saved, currentFrom(nextBaseline), 'fresh') as DailyReport & {
      history?: Omit<DailyReport, 'history'>[];
    };

    expect(next.id).toBe(saved.id);
    expect(next.createdAt).toBe(saved.createdAt);
    expect(next.revision).toBe(3);
    expect(next.actuals).toEqual({});
    expect(next.baseline).toEqual(nextBaseline);
    expect(next.history).toHaveLength(2);
    expect(next.history?.[0]).toEqual(savedFlat); // existing flat history preserved
    expect('history' in (next.history?.[0] as object)).toBe(false);
    expect(next.history?.[1].actuals).toEqual(saved.actuals);
    expect('history' in (next.history?.[1] as object)).toBe(false);
    expect(removedReportCrew(next)).toEqual([]);
  });

  it('repeated regenerations retain each removed person separately with flat history', () => {
    const original = report({
      actuals: { assignments: { s2: { call: '08:10', wrap: '19:30' } } }, // Ben in s2
    });
    const theoBaseline = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        crew({ slotId: 's2', personId: 'p4', name: 'Theo', roleKey: 'secondAC', roleLabel: '2nd AC' }),
      ],
    });
    const rev2 = regenerateDailyReport(original, currentFrom(theoBaseline), 'keep');
    expect(rev2.baseline.crew.map(c => c.name)).toEqual(['Anna', 'Theo']);
    expect(rev2.actuals.assignments?.s2).toBeUndefined();

    // Theo records his own work in the replacement slot.
    const rev2WithWork: DailyReport = {
      ...rev2,
      actuals: {
        ...rev2.actuals,
        assignments: { ...(rev2.actuals.assignments || {}), s2: { call: '08:20' } },
      },
    };
    const caraBaseline = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        crew({ slotId: 's2', personId: 'p5', name: 'Cara', roleKey: 'secondAC', roleLabel: '2nd AC' }),
      ],
    });
    const rev3 = regenerateDailyReport(rev2WithWork, currentFrom(caraBaseline), 'keep') as DailyReport & {
      history?: Omit<DailyReport, 'history'>[];
    };

    expect(rev3.revision).toBe(3);
    expect(rev3.baseline.crew.map(c => c.name)).toEqual(['Anna', 'Cara']);
    expect(rev3.history).toHaveLength(2);
    expect(rev3.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);
    expect(rev3.actuals.assignments?.s2).toBeUndefined();

    const removed = removedReportCrew(rev3);
    expect(removed.map(c => c.name).sort()).toEqual(['Ben', 'Theo']);
    const keys = removed.map(c => c.slotId);
    expect(new Set(keys).size).toBe(2);
    for (const person of removed) {
      expect(person.noCall).toBe(true);
      expect(person.note).toContain('No longer scheduled');
      expect(rev3.actuals.assignments?.[person.slotId]).toBeTruthy();
    }
    expect(rev3.actuals.assignments?.[removed.find(c => c.name === 'Ben')!.slotId]).toEqual({ call: '08:10', wrap: '19:30' });
    expect(rev3.actuals.assignments?.[removed.find(c => c.name === 'Theo')!.slotId]).toEqual({ call: '08:20' });
  });

  it('keep → keep retains prior removed crew work without key growth or loss', () => {
    const original = report({
      actuals: { assignments: { s2: { call: '08:10', wrap: '20:00' } } }, // Ben in s2
    });
    const theoBaseline = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        crew({ slotId: 's2', personId: 'p4', name: 'Theo', roleKey: 'secondAC', roleLabel: '2nd AC' }),
      ],
    });
    const rev2 = regenerateDailyReport(original, currentFrom(theoBaseline, '2026-12-16T07:15:00.000Z'), 'keep');
    const keysAfterRev2 = Object.keys(rev2.actuals.assignments || {}).sort();
    const benRev2 = removedReportCrew(rev2);
    expect(benRev2).toHaveLength(1);
    expect(benRev2[0].name).toBe('Ben');

    const rev3 = regenerateDailyReport(rev2, currentFrom(theoBaseline, '2026-12-17T07:15:00.000Z'), 'keep') as DailyReport & {
      history?: Omit<DailyReport, 'history'>[];
    };
    expect(rev3.revision).toBe(3);
    // Baseline stays pristine and no extra removed key appears.
    expect(rev3.baseline).toEqual(theoBaseline);
    expect(rev3.baseline.crew.map(c => c.name)).toEqual(['Anna', 'Theo']);
    expect(Object.keys(rev3.actuals.assignments || {}).sort()).toEqual(keysAfterRev2);
    expect(rev3.actuals.assignments?.[keysAfterRev2[0]]).toEqual({ call: '08:10', wrap: '20:00' });
    expect(rev3.actuals.assignments?.s2).toBeUndefined();

    const benRev3 = removedReportCrew(rev3);
    expect(benRev3).toHaveLength(1);
    expect(benRev3[0]).toMatchObject({
      slotId: benRev2[0].slotId,
      personId: 'p2',
      name: 'Ben',
      noCall: true,
    });
    expect(benRev3[0].note).toContain(REMOVED_CREW_NOTE);
    expect(rev3.history).toHaveLength(2);
    expect(rev3.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);
  });

  it('restores a returning person’s own work to the active assignment without duplication or loss', () => {
    const original = report({
      actuals: { assignments: { s2: { call: '08:10', wrap: '20:00' } } }, // Ben p2 in s2
    });
    const benBaseline = baseline();
    const theoBaseline = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        crew({ slotId: 's2', personId: 'p4', name: 'Theo', roleKey: 'secondAC', roleLabel: '2nd AC' }),
        crew({ slotId: 's3', personId: 'p3', name: 'Cara', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer', plannedCall: '09:00' }),
      ],
    });

    // A (Ben) → B (Theo): Ben's key is retained.
    const rev2 = regenerateDailyReport(original, currentFrom(theoBaseline, '2026-12-16T07:15:00.000Z'), 'keep');
    const benKey = removedReportCrew(rev2)[0].slotId;
    expect(benKey).not.toBe('s2');
    expect(rev2.actuals.assignments?.[benKey]).toEqual({ call: '08:10', wrap: '20:00' });
    expect(rev2.actuals.assignments?.s2).toBeUndefined();
    const reviewRev1 = compareDailyReport(original, theoBaseline).changes.find(c => c.kind === 'review' && c.label.startsWith('Replacement'));
    expect(reviewRev1?.outcome).toContain('keeps recorded work as No longer scheduled');
    expect(reviewRev1?.outcome).toContain('Theo starts unreported');

    // B → A: Ben's own fields return to active s2; retained key disappears.
    const rev3 = regenerateDailyReport(rev2, currentFrom(benBaseline, '2026-12-17T07:15:00.000Z'), 'keep');
    expect(rev3.actuals.assignments).toEqual({ s2: { call: '08:10', wrap: '20:00' } });
    expect(rev3.actuals.assignments?.[benKey]).toBeUndefined();
    expect(removedReportCrew(rev3)).toEqual([]);
    expect(rev3.history).toHaveLength(2);
    expect(rev3.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);
    expect(resolveDailyReportCrew(rev3, rev3.baseline.crew.find(c => c.slotId === 's2')!)).toMatchObject({
      callTime: '08:10',
      callSource: 'assignment',
      wrapTime: '20:00',
    });

    // A → B again: the same stable retained key returns, no duplicate/loss.
    const rev4 = regenerateDailyReport(rev3, currentFrom(theoBaseline, '2026-12-18T07:15:00.000Z'), 'keep');
    expect(rev4.actuals.assignments).toEqual({ [benKey]: { call: '08:10', wrap: '20:00' } });
    expect(rev4.actuals.assignments?.s2).toBeUndefined();
    const removed4 = removedReportCrew(rev4);
    expect(removed4).toHaveLength(1);
    expect(removed4[0]).toMatchObject({ slotId: benKey, personId: 'p2', name: 'Ben', noCall: true });
    expect(rev4.baseline.crew.map(c => c.name)).toEqual(['Anna', 'Theo', 'Cara']);
    expect(rev4.history).toHaveLength(3);
    expect(rev4.history?.every(snapshot => !('history' in (snapshot as object)))).toBe(true);
  });

  it('uses the most recent snapshot metadata when a person changes department before removal', () => {
    const original = report({
      actuals: {
        departments: { Camera: { wrap: '19:00' }, Sound: { wrap: '21:00' } },
        assignments: { s2: { call: '08:10' } }, // no explicit wrap; inherits department
      },
    });
    // Rev 2: same slot + same person, department Camera → Sound.
    const soundBaseline = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        crew({ slotId: 's2', personId: 'p2', name: 'Ben', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer' }),
        crew({ slotId: 's3', personId: 'p3', name: 'Cara', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer', plannedCall: '09:00' }),
      ],
    });
    const rev2 = regenerateDailyReport(original, currentFrom(soundBaseline, '2026-12-16T07:15:00.000Z'), 'keep');
    expect(rev2.actuals.assignments?.s2).toEqual({ call: '08:10' });

    // Rev 3: Ben is removed.
    const removedBaseline = baseline({
      crew: [
        crew({ slotId: 's1', personId: 'p1', name: 'Anna' }),
        crew({ slotId: 's3', personId: 'p3', name: 'Cara', dept: 'Sound', roleKey: 'mixer', roleLabel: 'Mixer', plannedCall: '09:00' }),
      ],
    });
    const rev3 = regenerateDailyReport(rev2, currentFrom(removedBaseline, '2026-12-17T07:15:00.000Z'), 'keep');
    const removed = removedReportCrew(rev3);
    expect(removed).toHaveLength(1);
    expect(removed[0]).toMatchObject({
      personId: 'p2',
      name: 'Ben',
      dept: 'Sound',
      roleLabel: 'Mixer',
      noCall: true,
    });
    expect(rev3.actuals.assignments?.[removed[0].slotId]).toEqual({ call: '08:10' });
    // The retained row inherits Sound's department wrap, not Camera's old one.
    expect(resolveDailyReportCrew(rev3, removed[0])).toMatchObject({
      callTime: '08:10',
      wrapTime: '21:00',
      wrapSource: 'department',
    });
  });

  it('carries orphan actuals safely and never moves them onto a new slot occupant', () => {
    const saved = report({
      actuals: {
        assignments: {
          orphanFree: { note: 'Report-only addition' },
          colliding: { call: '08:15' }, // not in old baseline, but s2 is now Theo in new baseline
        },
      },
    });
    const nextBaseline = baseline({
      crew: [crew({ slotId: 's2', personId: 'p4', name: 'Theo' })],
    });
    const next = regenerateDailyReport(saved, currentFrom(nextBaseline), 'keep');
    expect(next.actuals.assignments?.orphanFree).toEqual({ note: 'Report-only addition' });
    expect(next.actuals.assignments?.s2).toBeUndefined();
    const assignments = next.actuals.assignments || {};
    const collidingKey = Object.keys(assignments).find(k => k !== 'orphanFree');
    expect(collidingKey).toBeDefined();
    expect(collidingKey).not.toBe('s2');
    expect(assignments[collidingKey!]).toEqual({ call: '08:15' });
  });

  it('retains removed cast with recorded actuals across keep regenerations and clears them on fresh', () => {
    const saved = report({
      actuals: {
        cast: { '1': { call: '07:30', wrap: '18:00', note: 'Late arrival' } },
      },
    });
    const withoutCast = baseline({ cast: [] });
    expect(compareDailyReport(saved, withoutCast).recordedCount).toBe(1);
    const kept = regenerateDailyReport(saved, currentFrom(withoutCast), 'keep');
    expect(kept.actuals.cast).toBeUndefined();
    const removed = removedReportCast(kept);
    expect(removed).toEqual([{
      category: 'cast',
      key: '1',
      name: 'GEORGE',
      boardId: '1',
      plannedCall: '08:00',
      actual: { call: '07:30', wrap: '18:00', note: 'Late arrival' },
    }]);
    expect(removed[0].actual).toEqual({ call: '07:30', wrap: '18:00', note: 'Late arrival' });

    const rev3 = regenerateDailyReport(
      kept,
      currentFrom(withoutCast, '2026-12-16T07:15:00.000Z'),
      'keep',
    );
    expect(rev3.actuals.removedCast).toEqual(kept.actuals.removedCast);
    expect(removedReportCast(rev3)).toEqual(removed);

    // Board ID recycled to a different name: old recorded work stays under
    // its original identity; the new person starts unreported.
    const recycled = baseline({
      cast: [{ category: 'cast', key: '1', boardId: '1', name: 'NEW PERSON', plannedCall: '09:00' }],
    });
    const keptRecycled = regenerateDailyReport(saved, currentFrom(recycled), 'keep');
    expect(keptRecycled.actuals.cast).toBeUndefined();
    expect(removedReportCast(keptRecycled)).toEqual(removed);

    const fresh = regenerateDailyReport(
      kept,
      currentFrom(withoutCast, '2026-12-17T07:15:00.000Z'),
      'fresh',
    );
    expect(fresh.actuals.removedCast).toBeUndefined();
    expect(fresh.actuals.cast).toBeUndefined();
    expect(fresh.history?.[fresh.history.length - 1].actuals.removedCast)
      .toEqual(kept.actuals.removedCast);
  });
});
