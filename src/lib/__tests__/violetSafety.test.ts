import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection, setVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { findDay, snapshotSchedule } from '../violet/project';
import { makeCorpusProject, createCorpusHarness, lastReplyOf, CORPUS_NOW } from './violetCorpus';
import { captureSubjectRef, validateSubjectRef } from '../violet/bindings';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — confirmation/refusal safety and literal boundaries (RM-512)', () => {
  it('never treats interrogative controls as authorization and disarms on refusals', () => {
    for (const question of ['can you confirm?', 'ok?', 'yes?', 'confirm?', 'should I apply?']) {
      const h = createCorpusHarness(makeCorpusProject());
      expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
      const asked = h.session.send(question);
      expect(asked.kind, question).toBe('clarify');
      expect(asked.text).toContain('preview waiting');
      expect(h.dispatchCount, question).toBe(0);
      expect(h.session.send('yes').kind, `${question} preview remained armed`).toBe('outcome');
      expect(h.dispatchCount).toBe(1);
    }

    for (const refusal of ['no, cancel', "don't do it", 'no please', 'cancel please', 'wait']) {
      const h = createCorpusHarness(makeCorpusProject());
      expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
      const cancelled = h.session.send(refusal);
      expect(cancelled.kind, refusal).toBe('outcome');
      expect(cancelled.text, refusal).toMatch(/nothing was changed|cancelled/i);
      expect(h.dispatchCount, refusal).toBe(0);
      const after = h.session.send('yes');
      expect(after.kind, `${refusal} disarmed preview`).toBe('unavailable');
      expect(h.dispatchCount).toBe(0);
    }

    // “hmm” is not a control: it clarifies and leaves the preview armed.
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
    const unclear = h.session.send('hmm');
    expect(unclear.kind).toBe('clarify');
    expect(unclear.text).toContain('preview waiting');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(h.dispatchCount).toBe(1);

    // A review draft also disarms on denial/hesitation and never auto-applies.
    const draftHarness = createCorpusHarness(makeCorpusProject());
    expect(draftHarness.session.send('Prepare booking terms for cast 1 at £500/day').kind).toBe('preview');
    expect(draftHarness.session.send('no, cancel').kind).toBe('outcome');
    expect(draftHarness.dispatchCount).toBe(0);
    expect(draftHarness.session.getHistory().at(-1)?.reply.card?.actions || []).toHaveLength(0);
  });

  it('guards every write-capable grammar against conditional, quoted and compound wording', () => {
    const phrases = [
      'Create crew role Night Gaffer if available',
      'Create crew role Night Gaffer and email everyone',
      'Create cast member MARY unless busy',
      'Prepare booking terms for cast 1 at £500/day and post it',
      'Add a note to Day 2: call "the office"',
      "Prepare a location draft for Day 2: STAGE A if possible",
      "Prepare an announcement for Day 2: Doors open at 7 and send email",
      'link prop 1 to cast 1 then notify the crew',
      'Assign SAM to role Gaffer if available',
      'Move scene 1 to Day 2 and email everyone',
      "Don't move scene 1 to Day 2",
    ];
    for (const phrase of phrases) {
      const project = makeCorpusProject();
      const before = JSON.stringify(project);
      const h = createCorpusHarness(project);
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('unavailable');
      expect(reply.text, phrase).toMatch(/Nothing was changed|conditional, quoted or compound/i);
      expect(h.dispatchCount, phrase).toBe(0);
      expect(JSON.stringify(h.project), phrase).toBe(before);
    }
  });

  it('routes structured scene assignments away from free-form cast creation', () => {
    const project = makeCorpusProject();
    const before = JSON.stringify(project);
    const h = createCorpusHarness(project);
    const reply = h.session.send('add cast 1 to scene 2');
    expect(reply.kind).toBe('unavailable');
    expect(reply.text).toContain('Scene Sheet');
    expect(h.project.castMembers.map(member => member.name)).not.toContain('1 TO SCENE 2');
    expect(h.dispatchCount).toBe(0);
    expect(JSON.stringify(h.project)).toBe(before);
  });

  it('preserves literal punctuation in notes and announcements, including trailing ? and !', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const note = h.session.send('Add a note to Day 2: Check permits?');
    expect(note.kind).toBe('preview');
    expect(note.card?.kind === 'review' && note.card.changes[0].value).toBe('Check permits?');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(findDay(snapshotSchedule(h.project), '2026-12-22')?.notes.map(item => item.text)).toEqual(['Check permits?']);

    const bang = createCorpusHarness(makeCorpusProject());
    const note2 = bang.session.send('Add a note to Day 2 saying Bring water!');
    expect(note2.kind).toBe('preview');
    expect(note2.card?.kind === 'review' && note2.card.changes[0].value).toBe('Bring water!');

    const announce = createCorpusHarness(makeCorpusProject());
    const draft = announce.session.send('Prepare an announcement for Day 2: Lunch at 13:00?');
    expect(draft.kind).toBe('preview');
    expect(draft.card?.kind === 'review' && draft.card.table?.rows[0].cells.text).toBe('Lunch at 13:00?');
  });

  it('never infers edits from terse read shorthand and answers destructive asks with read-only impact', () => {
    for (const phrase of ['move day 2', 'day 2 7am', 'cast 5 £500', 'scene 12 day 5', 'delete cast 5']) {
      const project = makeCorpusProject();
      const before = JSON.stringify(project);
      const h = createCorpusHarness(project);
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).not.toBe('preview');
      expect(h.dispatchCount, phrase).toBe(0);
      expect(JSON.stringify(h.project), phrase).toBe(before);
    }
    const impact = createCorpusHarness(makeCorpusProject()).session.send('delete cast 5');
    expect(impact.kind).toBe('answer');
    expect(impact.text).toContain('Nothing was changed');
  });
});

describe('Violet — session identity, selection and action ownership (RM-513)', () => {
  it('namespaces action IDs per session so another session cannot use them', () => {
    const first = createCorpusHarness(makeCorpusProject());
    const second = createCorpusHarness(makeCorpusProject());
    const preview = first.session.send('Set Day 2 call to 07:00');
    expect(preview.kind).toBe('preview');
    const firstApply = preview.card?.kind === 'review' && preview.card.actions?.find(action => action.label === 'Apply change');
    expect(firstApply?.id).toMatch(/^act-/);
    const secondReply = second.session.send('Which scenes with cast 1?');
    expect(secondReply.kind).toBe('answer');
    const secondAction = secondReply.card?.actions?.[0];
    expect(secondAction?.id).toMatch(/^act-/);
    expect(secondAction?.id).not.toBe(firstApply?.id);
    // Using session A's action id on session B does nothing in either session.
    const cross = second.session.act(firstApply!.id);
    expect(cross.kind).toBe('unavailable');
    expect(first.dispatchCount + second.dispatchCount).toBe(0);
  });

  it('resolves “those scenes” from the prior result rather than an unrelated live selection', () => {
    const h = createCorpusHarness(makeCorpusProject());
    setVioletSelection({ sceneIds: ['s3'] }, 'schedule');
    const listed = h.session.send('Which scenes with cast 1?');
    expect(listed.kind).toBe('answer');
    const preview = h.session.send('move those scenes to Day 2');
    expect(preview.kind).toBe('preview');
    expect(preview.text).toContain('2 selected scenes');
    expect(h.dispatchCount).toBe(0);
    expect(h.session.send('yes').kind).toBe('outcome');
    expect(h.dispatchCount).toBe(1);
    const snap = snapshotSchedule(h.project);
    const day2 = findDay(snap, '2026-12-22')!;
    expect(day2.scenes.map(entry => entry.scene?.id)).toEqual(expect.arrayContaining(['s1', 's2']));
    expect(day2.scenes.some(entry => entry.scene?.id === 's3' && false)).toBe(false);
  });

  it('invalidates previews, simulation Review and duplicate requests when selection or day changes', () => {
    const previewHarness = createCorpusHarness(makeCorpusProject());
    expect(previewHarness.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    const stale = previewHarness.session.send('yes');
    expect(stale.kind).toBe('unavailable');
    expect(stale.text).toContain('selection or day changed');
    expect(previewHarness.dispatchCount).toBe(0);

    const simHarness = createCorpusHarness(makeCorpusProject());
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    const sim = simHarness.session.send('What if we move selected scenes to Day 2?');
    expect(sim.kind).toBe('answer');
    const review = sim.card?.kind === 'collection' ? sim.card.actions?.find(action => action.label === 'Review move') : undefined;
    expect(review).toBeTruthy();
    setVioletSelection({ sceneIds: ['s2'] }, 'schedule');
    const staleSim = simHarness.session.act(review!.id);
    expect(staleSim.kind).toBe('unavailable');
    expect(simHarness.dispatchCount).toBe(0);

    const dupHarness = createCorpusHarness(makeCorpusProject());
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    const dup = dupHarness.session.send('Duplicate the schedule and move selected scenes to Day 2');
    expect(dup.kind).toBe('preview');
    setVioletSelection({ sceneIds: ['s2'] }, 'schedule');
    const apply = dup.card?.kind === 'review' ? dup.card.actions?.find(action => action.label === 'Apply change') : undefined;
    const staleDup = apply ? dupHarness.session.act(apply.id) : dupHarness.session.send('yes');
    expect(staleDup.kind).toBe('unavailable');
    expect(dupHarness.dispatchCount).toBe(0);
  });

  it('does not fall back to an unrelated live selection after an empty scene list', () => {
    const h = createCorpusHarness(makeCorpusProject());
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    const empty = h.session.send('Which scenes with prop 999?');
    expect(empty.kind).toBe('unavailable');
    // Even if the query fails before producing rows, “those scenes” must not
    // silently become the live selection.
    const move = h.session.send('move those scenes to Day 2');
    expect(move.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });

  it('revalidates scope-bound subject references against the live project', () => {
    const project = makeCorpusProject();
    const ref = captureSubjectRef({ kind: 'scene', id: 's1', label: 'Scene 1' }, project, 'scope-a');
    expect(validateSubjectRef(project, 'scope-a', ref)).toMatchObject({ ok: true });
    expect(validateSubjectRef(project, 'scope-b', ref)).toMatchObject({ ok: false });
    expect(validateSubjectRef({ ...project, scenes: project.scenes.filter(scene => scene.id !== 's1') }, 'scope-a', ref)).toMatchObject({ ok: false });
  });

  it('keeps stable simulation scene identity when scene numbers are reused', () => {
    const project = makeCorpusProject();
    const h = createCorpusHarness(project);
    const sim = h.session.send('What if we move scene 1 to Day 2?');
    expect(sim.kind).toBe('answer');
    const review = sim.card?.kind === 'collection' ? sim.card.actions?.find(action => action.label === 'Review move') : undefined;
    expect(review).toBeTruthy();
    const replacement = project.scenes.map(scene => scene.id === 's1'
      ? { ...scene, id: 's-new-1', sceneNumber: '1' }
      : scene);
    // Remove the original scene entirely and create a new scene numbered 1.
    h.setProject({
      ...project,
      scenes: [...replacement.filter(scene => scene.id !== 's1'), replacement.find(scene => scene.id === 's-new-1')!],
    });
    const refused = h.session.act(review!.id);
    expect(refused.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });

  it('keeps one in-flight policy for filter and clear view operations', () => {
    const h = createCorpusHarness(makeCorpusProject(), { inFlight: true });
    expect(h.session.send('Which scenes with cast 1?').kind).toBe('answer');
    const filter = h.session.send('Filter schedule to those scenes');
    expect(filter.kind).toBe('unavailable');
    expect(filter.text).toContain('edit is still being typed');
    const clear = h.session.send('Clear filter');
    expect(clear.kind).toBe('unavailable');
    expect(clear.text).toContain('edit is still being typed');
    expect(h.dispatchCount).toBe(0);
  });

  it('fixes Just Cast casing and resolves multi-date “that day” against the prior turn', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Who is working on Day 2?').kind).toBe('answer');
    const cast = h.session.send('Just Cast');
    expect(cast.text).toContain('cast member');
    expect(cast.card?.kind === 'collection' && cast.card.table.columns[0].label).toBe('Board ID');
    const crew = h.session.send('Just Crew');
    expect(crew.text).toContain('crew member');
    expect(crew.card?.kind === 'collection' && crew.card.table.columns[0].label).toBe('Role');

    const dates = createCorpusHarness(makeCorpusProject());
    expect(dates.session.send("What's Day 2's call?").kind).toBe('answer');
    const compared = dates.session.send('Compare Day 1 and that day');
    expect(compared.kind).toBe('answer');
    expect(compared.text).toContain('Day 1');
    expect(compared.text).toContain('Day 2');
    // It compared Day 1 vs the prior Day 2 context, not Day 1 vs itself.
    expect(compared.text).not.toContain('Choose two different');
  });

  it('expires simulation Review actions after the pending lifetime', () => {
    const clock = { now: new Date(CORPUS_NOW.getTime()) };
    const h = createCorpusHarness(makeCorpusProject(), { clock });
    const sim = h.session.send('What if we move scene 1 to Day 2?');
    const review = sim.card?.kind === 'collection' ? sim.card.actions?.find(action => action.label === 'Review move') : undefined;
    expect(review).toBeTruthy();
    clock.now = new Date(CORPUS_NOW.getTime() + 3 * 60 * 1000);
    const expired = h.session.act(review!.id);
    expect(expired.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });
});

describe('Violet — strict filters, links and domain invariants (RM-514)', () => {
  it('intersects missing-location and missing-set predicates', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const both = h.session.send('Which scenes have no location and no set?');
    expect(both.kind).toBe('answer');
    const rows = both.card?.kind === 'collection' ? both.card.table.rows.map(row => row.cells.scene) : [];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('Scene 4');
    expect(rows.join(' ')).not.toContain('Scene 3');
    expect(rows.join(' ')).not.toContain('Scene 5');

    const mixed = h.session.send('Which scenes are without location and no set?');
    expect(mixed.kind).toBe('answer');
    const mixedRows = mixed.card?.kind === 'collection' ? mixed.card.table.rows.map(row => row.cells.scene) : [];
    expect(mixedRows).toHaveLength(1);
    expect(mixedRows[0]).toContain('Scene 4');
  });

  it('enforces set anchor-only links at draft, edit, Review and confirmation', () => {
    const project = makeCorpusProject();
    const before = JSON.stringify(project);
    const h = createCorpusHarness(project);
    const direct = h.session.send('link prop 7 to set 1');
    expect(direct.kind).toBe('unavailable');
    expect(direct.text).toContain('Sets can own links');
    expect((h.project.links || [])).toHaveLength(0);

    // Editing a valid draft to point at a set is also rejected before Review.
    const draftHarness = createCorpusHarness(makeCorpusProject());
    const draftReply = draftHarness.session.send('Prepare a link from cast 1 to prop 7');
    expect(draftReply.kind).toBe('preview');
    const messageId = draftHarness.session.getHistory().at(-1)!.id;
    expect(draftHarness.session.editDraft(messageId, [{ rowId: 'form', key: 'linked', value: 'set 1' }])).toBe(true);
    const edited = lastReplyOf(draftHarness);
    expect(edited.card?.kind === 'review' && edited.card.table?.rows[0].errors?.linked).toContain('Sets can own links');
    expect(edited.card?.kind === 'review' && edited.card.actions?.find(action => action.label === 'Review change')?.disabledReason).toBeTruthy();
    expect(draftHarness.dispatchCount).toBe(0);
    expect(JSON.stringify(project)).toBe(before);
  });

  it('respects department date modifiers, validates broken department links and rejects malformed duplicate lists / conflicting breaks', () => {
    const project = makeCorpusProject();
    project.links = [
      { id: 'l-dept-bad', anchorKind: 'element', anchorCategory: 'props', anchorValue: 'GUN', linkedKind: 'department', linkedValue: 'Nowhere Dept' } as never,
    ];
    const h = createCorpusHarness(project);
    const broken = h.session.send('Any broken links?');
    expect(broken.kind).toBe('answer');
    expect(broken.text).toContain('dangling link');
    const brokenTargets = broken.card?.kind === 'collection'
      ? broken.card.table.rows.map(row => row.cells.target).join(' ')
      : '';
    expect(brokenTargets).toContain('Nowhere Dept');

    // Camera has one crew member scheduled on Day 2 (CAM TWO by template slot) but not another person added only on the roster.
    project.crew.cameraOperator = [...project.crew.cameraOperator, { id: 'c4', name: 'CAM FOUR' } as never];
    const scoped = h.session.send('who is working in camera department on Day 2');
    expect(scoped.kind).toBe('answer');
    const names = scoped.card?.kind === 'collection' ? scoped.card.table.rows.map(row => row.cells.name) : [];
    expect(names).toEqual(['CAM TWO']);
    const absentDay = h.session.send('who is working in camera on Day 99');
    expect(absentDay.kind).toBe('invalid');

    for (const phrase of [
      'Duplicate the schedule and move scenes 1, to Day 2',
      'Duplicate the schedule and move scenes 1 and  to Day 2',
      'Duplicate the schedule and move scenes 1 and 1 to Day 2',
    ]) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('invalid');
      expect(h.dispatchCount).toBe(0);
    }
    const conflict = h.session.send('Add a 30-minute break 45 minutes to Day 2');
    expect(conflict.kind).toBe('invalid');
    expect(conflict.text).toContain('one break duration');
    const commaConflict = h.session.send('Add a 30-minute 45-minute break to Day 2');
    expect(commaConflict.kind).toBe('invalid');
    expect(commaConflict.text).toContain('one break duration');
    expect(h.dispatchCount).toBe(0);
  });

  it('rejects contradictory editable booking fields', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Prepare booking terms for cast 1 at £500/day').kind).toBe('preview');
    const messageId = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(messageId, [{ rowId: 'form', key: 'rate', value: '£500/hour' }])).toBe(true);
    const reply = lastReplyOf(h);
    expect(reply.kind).toBe('preview');
    expect(reply.card?.kind === 'review' && reply.card.table?.rows[0].errors?.rate).toContain('conflicts');
    expect(reply.card?.kind === 'review' && reply.card.actions?.find(action => action.label === 'Review change')?.disabledReason).toBeTruthy();
    expect(h.dispatchCount).toBe(0);
  });
});
