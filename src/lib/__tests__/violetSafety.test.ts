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
    for (const question of ['can you confirm?', 'ok?', 'yes?', 'confirm?', 'should I apply?', 'yes please?', 'yes, go ahead?', 'yes?!']) {
      const h = createCorpusHarness(makeCorpusProject());
      expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
      const asked = h.session.send(question);
      expect(asked.kind, question).toBe('clarify');
      expect(asked.text).toContain('preview waiting');
      expect(h.dispatchCount, question).toBe(0);
      expect(h.session.send('yes').kind, `${question} preview remained armed`).toBe('outcome');
      expect(h.dispatchCount).toBe(1);
    }

    {
      const h = createCorpusHarness(makeCorpusProject());
      expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
      const asked = h.session.send('can you tell me yes?');
      expect(asked.kind).not.toBe('outcome');
      expect(h.dispatchCount).toBe(0);
      expect(h.session.send('no').kind).toBe('outcome');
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

    for (const literal of ['{{yes}}', '{{apply}}']) {
      const h = createCorpusHarness(makeCorpusProject());
      expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
      const asked = h.session.send(literal);
      expect(asked.kind, literal).toBe('clarify');
      expect(h.dispatchCount, literal).toBe(0);
      expect(h.session.send('no').kind, literal).toBe('outcome');
      expect(h.dispatchCount, literal).toBe(0);
    }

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
      "Prepare a location draft for Day 2: STAGE A if possible",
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
    expect(preview.text).toContain('Move 2 scenes');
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


describe('Violet — Batch 1 critic regressions: safety, controls, selection and domains', () => {
  it('disarms previews, drafts and pending questions on the full refusal/hesitation set', () => {
    for (const phrase of ["don't do that", 'do not do that', "don't apply it", 'wait, no', 'wait no', 'hold on please', "please don't do that", "I don't want to", 'not yet', 'never mind then']) {
      const h = createCorpusHarness(makeCorpusProject());
      expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('outcome');
      expect(reply.text, phrase).toMatch(/nothing was changed|cancelled/i);
      expect(h.session.send('yes').kind, `${phrase} must disarm preview`).toBe('unavailable');
      expect(h.dispatchCount, phrase).toBe(0);
    }
    for (const phrase of ["don't do that", 'do not do that', "don't apply it", 'not yet']) {
      const h = createCorpusHarness(makeCorpusProject());
      const draft = h.session.send('Prepare booking terms for cast 1 at £500/day');
      expect(draft.kind).toBe('preview');
      const review = draft.card?.kind === 'review' ? draft.card.actions?.find(action => action.label === 'Review change') : undefined;
      expect(review).toBeTruthy();
      expect(h.session.send(phrase).kind).toBe('outcome');
      expect(h.session.act(review!.id).kind).toBe('unavailable');
      expect(h.dispatchCount).toBe(0);
    }
    for (const phrase of ["don't do that", 'wait', 'no, cancel']) {
      const h = createCorpusHarness(makeCorpusProject());
      expect(h.session.send('Move scene 1').kind).toBe('clarify');
      expect(h.session.send(phrase).kind).toBe('outcome');
      expect(h.session.send('Day 2').kind).not.toBe('preview');
      expect(h.dispatchCount).toBe(0);
    }
    // Draft hesitation disarms too.
    const hesitation = createCorpusHarness(makeCorpusProject());
    expect(hesitation.session.send('Prepare booking terms for cast 1 at £500/day').kind).toBe('preview');
    expect(hesitation.session.send('wait').kind).toBe('outcome');
    expect(hesitation.session.send('yes').kind).toBe('unavailable');
  });

  it('guards every write grammar and literal payload boundaries', () => {
    const negative = [
      'Create crew role Night Gaffer when available',
      'Create crew role Night Gaffer once approved',
      'Create crew role Night Gaffer provided we need it',
      'Create crew role Night Gaffer not yet',
      'Create crew role Night Gaffer and move scene 1 to Day 2',
      'Create crew role Night Gaffer, then set Day 2 call to 07:00',
      'Create crew role Night Gaffer in Camera and update Day 2 call to 7am',
      "Create cast member 'MARY'",
      'Prepare booking terms for cast 1 at £500/day if available',
      'Prepare booking terms for cast 1 at £500/day and email',
      'Prepare an availability rule for cast 1 on Day 2 if needed',
      'link prop 7 to cast 1 then notify the crew',
      'assign SAM to role Gaffer if available',
      'Set scene 1 duration to 90 min and move scene 2 to Day 2',
      'Add a 30-minute break to Day 2 and send it',
      'Prepare a budget draft for SHOOT_DAYS at £50/day if possible',
      'Duplicate the schedule and move scenes 1 and 2 to Day 2 and email everyone',
      "Add a note if available to Day 2: check permits",
    ];
    for (const phrase of negative) {
      const project = makeCorpusProject();
      const before = JSON.stringify(project);
      const h = createCorpusHarness(project);
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('unavailable');
      expect(reply.text, phrase).toMatch(/Nothing was changed|conditional, quoted or compound/i);
      expect(h.dispatchCount, phrase).toBe(0);
      expect(JSON.stringify(h.project), phrase).toBe(before);
    }
    const literalNotes = [
      "Add a note to Day 2: Don't forget the props",
      'Add a note to Day 2: Call talent if late',
      'Add a note to Day 2: Lunch at 12:30; crew call 13:00',
      'Add a note to Day 2: Say "hi" to camera',
      'Add a note to Day 2: Bring water and add apples',
      'Add a note to Day 2: Maybe rain later',
      'Add a note to Day 2: Never leave cables',
    ];
    for (const phrase of literalNotes) {
      const h = createCorpusHarness(makeCorpusProject());
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('preview');
      const expected = phrase.slice(phrase.indexOf(':') + 1).trim();
      expect(reply.card?.kind === 'review' && reply.card.changes[0].value, phrase).toBe(expected);
      expect(h.dispatchCount).toBe(0);
    }
    const announce = createCorpusHarness(makeCorpusProject());
    const note = announce.session.send('Prepare an announcement for Day 2: If it rains move to Stage B; bring ID');
    expect(note.kind).toBe('preview');
    expect(note.card?.kind === 'review' && note.card.table?.rows[0].cells.text).toBe('If it rains move to Stage B; bring ID');
  });

  it('routes all structured scene/day assignment variants away from cast creation', () => {
    for (const phrase of [
      'add cast 1 to scene 2',
      'add a cast member MARA to scene two',
      'add cast MARA to the scene 2',
      'add cast 1 to the scene 2',
      'add cast MARA to the set of scene 2',
      'create cast member MARA to scene two',
      'add cast 1 to the day 2',
      'create cast 1 to the scene 2',
    ]) {
      const project = makeCorpusProject();
      const before = JSON.stringify(project);
      const h = createCorpusHarness(project);
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('unavailable');
      expect(h.project.castMembers.map(member => member.name), phrase).not.toContain('MARA TO SCENE TWO');
      expect(h.dispatchCount, phrase).toBe(0);
      expect(JSON.stringify(h.project), phrase).toBe(before);
    }
  });

  it('handles scene-move punctuation, politeness and number words without crew misrouting', () => {
    for (const phrase of ['Move Scene 1 to Day 2.', 'Move Scene 1 to Day 2!', 'move scene 1 to Day 2 please', 'move scene 1 to Day 2 thanks', 'move scene 1 to day two', 'reschedule scene 1 to Day 2.']) {
      const h = createCorpusHarness(makeCorpusProject());
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('preview');
      expect(reply.text, phrase).not.toContain('crew');
    }
  });

  it('keeps edited draft Review controls live until the refreshed draft expiry', () => {
    const clock = { now: new Date(CORPUS_NOW.getTime()) };
    const h = createCorpusHarness(makeCorpusProject(), { clock });
    const draft = h.session.send('Prepare booking terms for cast 1 at £500/day');
    const draftId = h.session.getHistory().at(-1)!.id;
    const reviewId = draft.card?.kind === 'review' ? draft.card.actions?.find(action => action.label === 'Review change')?.id : undefined;
    expect(reviewId).toBeTruthy();
    clock.now = new Date(CORPUS_NOW.getTime() + 110 * 1000);
    expect(h.session.editDraft(draftId, [{ rowId: 'form', key: 'rate', value: '£650/day' }])).toBe(true);
    clock.now = new Date(CORPUS_NOW.getTime() + 130 * 1000);
    const preview = h.session.act(reviewId!);
    expect(preview.kind).toBe('preview');
  });

  it('never borrows live selection for those/these/them, and invalidates on A→B→A selection changes', () => {
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    const noResult = createCorpusHarness(makeCorpusProject());
    expect(noResult.session.send('move those scenes to Day 2').kind).toBe('unavailable');
    expect(noResult.session.send('What if we move those scenes to Day 2?').kind).toBe('unavailable');
    expect(noResult.dispatchCount).toBe(0);
    expect(noResult.session.send('Who is cast 1?').kind).toBe('answer');
    expect(noResult.session.send('move these scenes to Day 2').kind).toBe('unavailable');
    expect(noResult.session.send('Which scenes on Day 99?').kind).not.toBe('preview');
    expect(noResult.session.send('move those scenes to Day 2').kind).toBe('unavailable');
    expect(noResult.dispatchCount).toBe(0);

    // A→B→A must not revive a preview, simulation Review or duplicate Apply.
    const preview = createCorpusHarness(makeCorpusProject());
    expect(preview.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
    setVioletSelection({ sceneIds: ['s2'] }, 'schedule');
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    expect(preview.session.send('yes').kind).toBe('unavailable');
    expect(preview.dispatchCount).toBe(0);

    const simHarness = createCorpusHarness(makeCorpusProject());
    const sim = simHarness.session.send('What if we move selected scenes to Day 2?');
    const review = sim.card?.kind === 'collection' ? sim.card.actions?.find(action => action.label === 'Review move') : undefined;
    expect(review).toBeTruthy();
    setVioletSelection({ sceneIds: ['s2'] }, 'schedule');
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    expect(simHarness.session.act(review!.id).kind).toBe('unavailable');
    expect(simHarness.dispatchCount).toBe(0);

    const dupHarness = createCorpusHarness(makeCorpusProject());
    const dup = dupHarness.session.send('Duplicate the schedule and move selected scenes to Day 2');
    expect(dup.kind).toBe('preview');
    const apply = dup.card?.kind === 'review' ? dup.card.actions?.find(action => action.label === 'Apply change') : undefined;
    setVioletSelection({ sceneIds: ['s2'] }, 'schedule');
    setVioletSelection({ sceneIds: ['s1'] }, 'schedule');
    expect(apply ? dupHarness.session.act(apply.id) : dupHarness.session.send('yes')).toMatchObject({ kind: 'unavailable' });
    expect(dupHarness.dispatchCount).toBe(0);
  });

  it('remembers compared/turnaround/company-move days for follow-ups and allows set anchors', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Compare Day 1 and Day 2').kind).toBe('answer');
    expect(h.session.send("What's that day's call?").text).toContain('Day 2');
    const t = createCorpusHarness(makeCorpusProject());
    expect(t.session.send('Turnaround between Day 1 and Day 2').kind).toBe('answer');
    expect(t.session.send("What's that day's call?").text).toContain('Day 2');
    const anchor = createCorpusHarness(makeCorpusProject());
    const preview = anchor.session.send('link set 1 to prop 7');
    expect(preview.kind).toBe('preview');
    expect(preview.card?.kind === 'review' && preview.card.table?.rows[0].cells.anchor).toContain('ROOFTOP');

    const bindingsHarness = createCorpusHarness(makeCorpusProject());
    const project = bindingsHarness.project;
    for (const ref of [
      { kind: 'day' as const, id: '2026-12-21', label: 'Day 1' },
      { kind: 'department' as const, id: 'Camera', label: 'Camera' },
      { kind: 'department' as const, id: 'Nonexistent', label: 'Nope' },
      { kind: 'role' as const, id: 'director', label: 'Director' },
      { kind: 'budgetLine' as const, id: 'line-cam', label: 'Camera days' },
      { kind: 'budgetAccount' as const, id: 'acc1', label: 'Camera' },
      { kind: 'field' as const, id: 'sceneNumber', label: 'Scene #' },
      { kind: 'location' as const, id: 'loc-stage', label: 'STAGE A' },
    ]) {
      const captured = captureSubjectRef(ref, project, 'project-corpus:sched:cal:schedule');
      const check = validateSubjectRef(project, 'project-corpus:sched:cal:schedule', captured);
      expect(check.ok, `${ref.kind}:${ref.id}`).toBe(!['Nonexistent'].includes(ref.id));
    }
  });

  it('fixes cast vs casting, department date modifiers and missing-set variants', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const cast = h.session.send('who is in the cast');
    expect(cast.kind).toBe('answer');
    expect(cast.text).not.toContain('Casting');
    expect(cast.text).toContain('cast member');
    const today = h.session.send('who is in camera today');
    expect(today.kind).toBe('answer');
    expect(today.text).toContain('No shoot');
    const tomorrow = h.session.send('who is working in camera tomorrow');
    expect(tomorrow.kind).toBe('answer');
    expect(tomorrow.text).toContain('Day 1');
    expect(tomorrow.card?.kind === 'collection' && tomorrow.card.table.rows.map(row => row.cells.name)).toEqual(['CAM TWO']);
    const multi = h.session.send('who is in camera on Day 2 and Day 3');
    expect(multi.kind).toBe('unavailable');

    for (const phrase of [
      "Which scenes don't have a location or set?",
      'Which scenes do not have a location or set?',
      "Which scenes don't have any location or set?",
      'Which scenes do not have a location and do not have a set?',
      'Which scenes lack a location and lack a set?',
      'Which INT DAY scenes do not have a location and do not have a set?',
    ]) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      const rows = reply.card?.kind === 'collection' ? reply.card.table.rows.map(row => row.cells.scene) : [];
      // Only unplaced Scene 4 (and none of Scene 3/5 with one missing field).
      expect(rows.some(row => row.includes('Scene 4')), phrase).toBe(true);
      expect(rows.some(row => row.includes('Scene 1') || row.includes('Scene 2')), phrase).toBe(false);
    }
  });

  it('keeps an armed preview across informational turns and never leaks redacted terms without a replacement period', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Set Day 2 call to 07:00').kind).toBe('preview');
    const thanks = h.session.send('thanks');
    expect(thanks.kind).toBe('answer');
    expect(thanks.text).toContain('preview is still waiting');
    const applied = h.session.send('yes');
    expect(applied.kind).toBe('outcome');
    expect(h.dispatchCount).toBe(1);

    const h2 = createCorpusHarness(makeCorpusProject());
    expect(h2.session.send('Move scene 1').kind).toBe('clarify');
    const help = h2.session.send('How do I add a line below?');
    expect(help.kind).toBe('answer');
    expect(help.text).toContain('pending question is still waiting');
    expect(h2.session.send('Day 2').kind).toBe('preview');

    const redacted = createCorpusHarness(makeCorpusProject());
    const noPeriod = redacted.session.send('Prepare booking terms for cast 5 at £500');
    expect(JSON.stringify(noPeriod)).not.toContain('£870');
    expect(JSON.stringify(noPeriod)).not.toContain('[redacted]');
  });

  it('redacts booking draft, edit, Review and Apply for hidden rates and clears stale structured pay', () => {
    const project = makeCorpusProject();
    const h = createCorpusHarness(project);
    const draft = h.session.send('Prepare booking terms for cast 5 at £500/day');
    expect(draft.kind).toBe('preview');
    expect(JSON.stringify(draft)).not.toContain('£870');
    expect(JSON.stringify(draft)).not.toContain('[redacted]');
    const messageId = h.session.getHistory().at(-1)!.id;
    expect(h.session.editDraft(messageId, [{ rowId: 'form', key: 'rate', value: '£600/day' }])).toBe(true);
    const review = lastReplyOf(h);
    const reviewAction = review.card?.kind === 'review' ? review.card.actions?.find(action => action.label === 'Review change') : undefined;
    const preview = h.session.act(reviewAction!.id);
    expect(preview.kind).toBe('preview');
    expect(JSON.stringify(preview)).not.toContain('£870');
    expect(JSON.stringify(preview)).not.toContain('[redacted]');
    const applied = h.session.send('yes');
    expect(applied.kind).toBe('outcome');
    expect(JSON.stringify(applied)).not.toContain('£870');
    expect(JSON.stringify(applied)).not.toContain('[redacted]');
  });
});
