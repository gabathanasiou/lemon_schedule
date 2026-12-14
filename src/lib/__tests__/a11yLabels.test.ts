import { describe, it, expect } from 'vitest';
import { rowFieldLabel, sceneFieldLabel, sceneLabel } from '../a11yLabels';
import type { ScheduleRow } from '../../types';

describe('a11y labels', () => {
  it('names scene fields with scene identity and column label', () => {
    expect(sceneLabel({ sceneNumber: '12', set: 'DRUGSTORE' })).toBe('Scene 12. DRUGSTORE');
    expect(sceneFieldLabel({ sceneNumber: '12', set: 'DRUGSTORE' }, 'Duration')).toBe('Scene 12. DRUGSTORE — Duration');
  });

  it('labels note and break rows without scene context', () => {
    const note: ScheduleRow = { id: 'n', type: 'NOTE', containerId: 1, order: 1, noteText: 'LUNCH\nBREAK' };
    expect(rowFieldLabel(note, [], 'Text')).toBe('Note: LUNCH BREAK — Text');
    const brk: ScheduleRow = { id: 'b', type: 'BREAK', containerId: 1, order: 2, breakLabel: 'LUNCH' };
    expect(rowFieldLabel(brk, [], 'Duration')).toBe('Break LUNCH — Duration');
  });
});
