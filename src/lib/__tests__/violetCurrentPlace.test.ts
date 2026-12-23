import { describe, expect, it } from 'vitest';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';

describe('Violet hides “Open …” actions for the current page', () => {
  it('offers Open Reports Designer from another tab, but not while already in Reports Designer', () => {
    const elsewhere = createCorpusHarness(makeCorpusProject());
    const fromSchedule = elsewhere.session.send('How do I build a custom report?');
    expect((fromSchedule.actions || []).map(action => action.label)).toContain('Open Reports Designer');

    const there = createCorpusHarness(makeCorpusProject(), {
      scope: { activeTab: 'design', activeSubTab: 'designer' },
    });
    const inDesigner = there.session.send('How do I build a custom report?');
    expect((inDesigner.actions || []).map(action => action.label)).not.toContain('Open Reports Designer');
  });

  it('hides Open Budget when already on the Budget sheet and keeps it elsewhere', () => {
    const onBudget = createCorpusHarness(makeCorpusProject(), {
      scope: { activeTab: 'budget', activeSubTab: 'budget' },
    });
    const reply = onBudget.session.send('How do I link a budget line to the schedule?');
    expect((reply.actions || []).map(action => action.label)).not.toContain('Open Budget');

    const elsewhere = createCorpusHarness(makeCorpusProject());
    const fromSchedule = elsewhere.session.send('How do I link a budget line to the schedule?');
    expect((fromSchedule.actions || []).map(action => action.label)).toContain('Open Budget');
  });

  it('hides draft handoff actions that point at the current page', () => {
    const onDesigner = createCorpusHarness(makeCorpusProject(), {
      scope: { activeTab: 'design', activeSubTab: 'designer' },
    });
    const draft = onDesigner.session.send('Prepare a department report draft for Camera');
    const labels = (draft.card?.actions || []).map(action => action.label);
    expect(labels).not.toContain('Open Report Designer');
    // Other destinations are untouched.
    expect(labels).toContain('Open Reports');

    const checklist = onDesigner.session.send('Prepare a call sheet checklist for Day 2');
    expect((checklist.card?.actions || []).map(action => action.label)).toEqual(['Open Call Sheet']);
  });
});
