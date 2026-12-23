import { afterEach, describe, expect, it } from 'vitest';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { actionTemplatesFor, GUIDED_FLOWS, matchGuidedFlow } from '../violet/actionTemplates';
import { consumeVioletHandoff, peekVioletHandoff } from '../violet/handoff';
import { getVioletSelection, setVioletSelection, clearVioletSelection } from '../violet/selection';
import { capabilitiesForScope } from '../violet/capabilities';
import type { VioletChoice } from '../violet/types';

afterEach(() => {
  consumeVioletHandoff(['callTimes', 'event', 'addCrew']);
  clearVioletSelection();
});

function pick(h: ReturnType<typeof createCorpusHarness>, choice: VioletChoice | undefined) {
  expect(choice, 'expected a choice').toBeTruthy();
  return h.session.choose(choice!.id);
}

describe('Violet guided action flows (RM-542)', () => {
  it('set-day-call asks for day and time, then previews without dispatch', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const askDay = h.session.send('Set a day call time');
    expect(askDay.kind).toBe('clarify');
    expect(askDay.text).toContain('Which day');
    expect(askDay.choices?.length).toBeGreaterThan(0);
    const askTime = pick(h, askDay.choices?.[0]);
    expect(askTime.kind).toBe('clarify');
    expect(askTime.text).toContain('What time');
    const preview = h.session.send('07:45');
    expect(preview.kind).toBe('preview');
    expect(h.dispatchCount).toBe(0);
    expect(preview.card?.kind).toBe('review');
  });

  it('keeps asking after an invalid guided value', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const askDay = h.session.send('Add a day break');
    expect(askDay.kind).toBe('clarify');
    const askMinutes = pick(h, askDay.choices?.[0]);
    expect(askMinutes.text).toContain('How long');
    const invalid = h.session.send('0');
    expect(invalid.kind).toBe('clarify');
    expect(invalid.text).toContain('between 1 and 480');
    const preview = h.session.send('30');
    expect(preview.kind).toBe('preview');
    expect(h.dispatchCount).toBe(0);
  });

  it('moves a scene and adds notes/durations through the existing preview plans', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const askScene = h.session.send('Move a scene');
    expect(askScene.kind).toBe('clarify');
    const askDay = h.session.send('1');
    expect(askDay.kind).toBe('clarify');
    // Pick a different day than the scene's current Day 1.
    const preview = pick(h, askDay.choices?.[1]);
    expect(preview.kind).toBe('preview');
    expect(h.dispatchCount).toBe(0);

    const h2 = createCorpusHarness(makeCorpusProject());
    const askNoteDay = h2.session.send('Add a day note');
    const askNote = pick(h2, askNoteDay.choices?.[0]);
    expect(askNote.kind).toBe('clarify');
    const notePreview = h2.session.send('Check permits, then move scene 2');
    expect(notePreview.kind).toBe('preview');
    expect(h2.dispatchCount).toBe(0);

    const h3 = createCorpusHarness(makeCorpusProject());
    const tasks: [string, string, string][] = [];
    const askDur = h3.session.send('Set a scene duration');
    const askDurMinutes = h3.session.send('1');
    expect(askDur.kind).toBe('clarify');
    expect(askDurMinutes.kind).toBe('clarify');
    const durPreview = h3.session.send('45');
    expect(durPreview.kind).toBe('preview');
    expect(h3.dispatchCount).toBe(0);
    expect(tasks).toEqual([]);
  });

  it('moves selected scenes only when a selection exists', () => {
    const project = makeCorpusProject();
    const selection = () => ({ sceneIds: ['s1'] });
    const h = createCorpusHarness(project, { selection });
    const askDay = h.session.send(GUIDED_FLOWS['move-selected'].prompt);
    expect(askDay.kind).toBe('clarify');
    const preview = pick(h, askDay.choices?.[1]);
    expect(preview.kind).toBe('preview');
    expect(h.dispatchCount).toBe(0);

    setVioletSelection({ sceneIds: ['s1'] }, 'test-guided');
    expect(getVioletSelection().sceneIds).toEqual(['s1']);
    expect(matchGuidedFlow('Move selected scenes')).toBe('move-selected');
  });

  it('prepares booking terms, links, availability rules and crew roles as drafts (no writes)', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const askCast = h.session.send('Prepare booking terms');
    expect(askCast.kind).toBe('clarify');
    expect(askCast.choices?.[0].value).toBe('cast 1');
    const draft = pick(h, askCast.choices?.[0]);
    expect(draft.kind).toBe('preview');
    expect(draft.card?.kind).toBe('review');
    expect(draft.card?.actions?.map(action => action.label)).toContain('Review change');
    expect(h.dispatchCount).toBe(0);

    const h2 = createCorpusHarness(makeCorpusProject());
    expect(h2.session.send('Prepare a link').kind).toBe('clarify');
    expect(h2.session.send('cast 1').kind).toBe('clarify');
    const link = h2.session.send('prop GUN');
    expect(link.kind).toBe('preview');
    expect(h2.dispatchCount).toBe(0);

    const h3 = createCorpusHarness(makeCorpusProject());
    const askRuleCast = h3.session.send('Prepare an availability rule');
    expect(askRuleCast.kind).toBe('clarify');
    const askRuleDate = pick(h3, askRuleCast.choices?.[0]);
    expect(askRuleDate.kind).toBe('clarify');
    const rule = pick(h3, askRuleDate.choices?.[0]);
    expect(['preview', 'answer', 'unavailable']).toContain(rule.kind);
    expect(h3.dispatchCount).toBe(0);

    const h4 = createCorpusHarness(makeCorpusProject());
    expect(h4.session.send('Create a crew role').kind).toBe('clarify');
    expect(h4.session.send('Night Gaffer').kind).toBe('clarify');
    const role = h4.session.send('Camera');
    expect(['preview', 'answer', 'unavailable']).toContain(role.kind);
    expect(h4.dispatchCount).toBe(0);
  });

  it('resolves link endpoints as they are typed, including crew and category choices', () => {
    const project = makeCorpusProject();
    (project.crew.gaffer as unknown as { id: string; name: string }[]).push({ id: 'c-makis', name: 'Makis Goudoumis' });
    (project.breakdownElements as unknown as Record<string, unknown[]>).vehicles = [
      { id: 'v-car', name: "Bailey's Car", boardId: '1' },
    ];
    const h = createCorpusHarness(project);
    const askFrom = h.session.send('Prepare a link');
    expect(askFrom.kind).toBe('clarify');
    expect(askFrom.text).toContain('crew member');
    // Unknown first endpoint is rejected immediately (not after the second question).
    const bad = h.session.send('nobody at all');
    expect(bad.kind).toBe('clarify');
    expect(bad.text).toContain('No element, crew member, location or department matches');
    expect(bad.text).not.toContain('should it link to');
    // “makis” resolves to the crew person; then “vehicles” offers the category's elements.
    const askTo = h.session.send('makis');
    expect(askTo.kind).toBe('clarify');
    expect(askTo.text).toContain('should it link to');
    const askVehicle = h.session.send('vehicles');
    expect(askVehicle.kind).toBe('clarify');
    const car = askVehicle.choices?.find(choice => choice.label.includes("Bailey's Car"));
    expect(car).toBeTruthy();
    const draft = h.session.choose(car!.id);
    expect(draft.kind).toBe('preview');
    expect(draft.card?.kind).toBe('review');
    expect(draft.card?.title).toContain("Bailey's Car");
    expect(draft.card?.title).toContain('Makis Goudoumis');
    expect(h.dispatchCount).toBe(0);
    const review = draft.card?.actions?.find(action => action.label === 'Review change');
    expect(review).toBeTruthy();
    const preview = h.session.act(review!.id);
    expect(preview.kind).toBe('preview');
    expect(h.session.send('yes').kind).toBe('outcome');
    expect((h.project.links || []).some(link =>
      link.anchorKind === 'element' && link.anchorCategory === 'vehicles' && link.anchorValue === "Bailey's Car"
      && link.linkedKind === 'crew' && link.linkedValue === 'c-makis')).toBe(true);
    expect(h.dispatchCount).toBe(1);
  });

  it('offers follow-up actions on entity info answers and clickable ambiguous choices', () => {
    const project = makeCorpusProject();
    project.links = [{ id: 'l1', anchorKind: 'element', anchorCategory: 'cast', anchorValue: '1', linkedKind: 'element', linkedCategory: 'props', linkedValue: 'GUN' }];
    const h = createCorpusHarness(project);
    const reply = h.session.send('Who is cast MARA?');
    expect(reply.kind).toBe('answer');
    const labels = (reply.actions || []).map(action => action.label);
    expect(labels).toContain('Show 2 scenes');
    expect(labels).toContain('Show 1 shoot day');
    expect(labels).toContain('Call on a day…');
    expect(labels).toContain('Show 1 link');
    const links = reply.actions!.find(action => action.label === 'Show 1 link')!;
    const linksReply = h.session.act(links.id);
    expect(linksReply.kind).toBe('answer');
    expect(linksReply.card?.kind).toBe('collection');
    expect(h.dispatchCount).toBe(0);
    // Follow-up actions are live on their own reply only; a fresh ask expands scenes.
    const hScenes = createCorpusHarness(project);
    const fresh = hScenes.session.send('Who is cast MARA?');
    const scenes = fresh.actions!.find(action => action.label === 'Show 2 scenes')!;
    expect(hScenes.session.act(scenes.id).kind).toBe('answer');
    expect(hScenes.dispatchCount).toBe(0);

    const p2 = makeCorpusProject();
    p2.castMembers = [...p2.castMembers, { id: '7', name: 'MARA' }];
    const h2 = createCorpusHarness(p2);
    const ask = h2.session.send('Who is cast MARA?');
    expect(ask.kind).toBe('clarify');
    const choiceLabels = (ask.choices || []).map(choice => choice.label).join(' ');
    expect(choiceLabels).toContain('1. MARA');
    expect(choiceLabels).toContain('7. MARA');
    const first = ask.choices!.find(choice => choice.label.startsWith('1.'))!;
    const picked = h2.session.choose(first.id);
    expect(picked.kind).toBe('answer');
    expect(picked.card?.kind).toBe('record');
    expect(picked.card?.title).toContain('MARA');
    expect((picked.actions || []).map(action => action.label).join(' ')).toContain('Show 2 scenes');
    expect(h2.dispatchCount).toBe(0);

    // The schema-read route (“cast officer crane”) also offers clickable choices,
    // and typing the shared name again keeps the question with the options.
    const p3 = makeCorpusProject();
    p3.castMembers = [...p3.castMembers, { id: '7', name: 'OFFICER CRANE' }, { id: '15', name: 'OFFICER CRANE' }];
    const h3 = createCorpusHarness(p3);
    const readAsk = h3.session.send('cast officer crane');
    expect(readAsk.kind).toBe('clarify');
    const readLabels = (readAsk.choices || []).map(choice => choice.label).join(' ');
    expect(readLabels).toContain('15. OFFICER CRANE');
    expect(readLabels).toContain('7. OFFICER CRANE');
    const retyped = h3.session.send('OFFICER CRANE');
    expect(retyped.kind).toBe('clarify');
    expect(retyped.choices?.length).toBe(2);
    const readPicked = h3.session.choose(retyped.choices![0].id);
    expect(readPicked.kind).toBe('answer');
    expect(readPicked.text).toContain('OFFICER CRANE');
    expect(h3.dispatchCount).toBe(0);
  });

  it('remembers the picked record for the next same-name question', () => {
    const project = makeCorpusProject();
    project.castMembers = [...project.castMembers, { id: '7', name: 'MARA' }];
    const h = createCorpusHarness(project);
    const ask = h.session.send('Who is cast MARA?');
    expect(ask.kind).toBe('clarify');
    const first = ask.choices!.find(choice => choice.label.startsWith('1.'))!;
    expect(h.session.choose(first.id).kind).toBe('answer');
    const days = h.session.send('Which days is Cast MARA working?');
    expect(days.kind).toBe('answer');
    expect(days.card?.kind).toBe('collection');
    expect(h.dispatchCount).toBe(0);

    // The schema-read path remembers its chosen record as well.
    const p2 = makeCorpusProject();
    p2.castMembers = [...p2.castMembers, { id: '7', name: 'OFFICER CRANE' }, { id: '15', name: 'OFFICER CRANE' }];
    p2.scenes[0].cast = '1,2,15';
    const h2 = createCorpusHarness(p2);
    const readAsk = h2.session.send('cast officer crane');
    expect(readAsk.kind).toBe('clarify');
    const fifteen = readAsk.choices!.find(choice => choice.label.startsWith('15.'))!;
    expect(h2.session.choose(fifteen.id).kind).toBe('answer');
    const working = h2.session.send('Which days is Cast OFFICER CRANE working?');
    expect(working.kind).toBe('answer');
    expect(working.text).toContain('OFFICER CRANE');
    expect(h2.dispatchCount).toBe(0);
  });

  it('adds related follow-up chips after open actions and applied changes', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const wiki = h.session.send('How do I build and edit a call sheet?');
    const open = wiki.actions!.find(action => action.label === 'Open Call Sheet')!;
    const opened = h.session.act(open.id);
    expect(opened.kind).toBe('answer');
    expect(opened.examples?.length).toBeGreaterThan(0);
    expect(opened.examples!.some(example => example.startsWith('Brief me on '))).toBe(true);

    const h2 = createCorpusHarness(makeCorpusProject());
    const preview = h2.session.send('Set Day 2 day call to 09:15');
    expect(preview.kind).toBe('preview');
    const done = h2.session.send('yes');
    expect(done.kind).toBe('outcome');
    expect(done.examples).toContain('Brief me on 2026-12-22');
    expect(done.examples).toContain('Who’s working 2026-12-22?');
    // Every chip is a real, answerable follow-up.
    for (const prompt of done.examples || []) {
      const next = createCorpusHarness(makeCorpusProject());
      expect(['answer', 'clarify']).toContain(next.session.send(prompt).kind);
    }

    const h3 = createCorpusHarness(makeCorpusProject());
    const modal = h3.session.send('Open call times');
    expect(modal.kind).toBe('answer');
    expect(modal.examples?.length).toBeGreaterThan(0);
    consumeVioletHandoff(['callTimes']);
  });

  it('routes short day prep requests to that day’s checklist', () => {
    for (const phrase of ['prep day 2', 'prepare for day 2', 'plan day 2', 'day 2 prep', 'day 2 checklist']) {
      const h = createCorpusHarness(makeCorpusProject());
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.card?.kind, phrase).toBe('checklist');
      expect(reply.text, phrase).toContain('Day 2');
      expect(h.dispatchCount, phrase).toBe(0);
    }
  });

  it('runs call-sheet checklist and department report draft flows', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const askSheet = h.session.send('Prepare a call sheet checklist');
    const sheet = pick(h, askSheet.choices?.[0]);
    expect(sheet.kind).toBe('answer');
    expect(sheet.card?.kind).toBe('checklist');
    expect(h.dispatchCount).toBe(0);

    const h2 = createCorpusHarness(makeCorpusProject());
    const askDept = h2.session.send('Prepare a department report draft');
    expect(askDept.kind).toBe('clarify');
    const dept = h2.session.send('Camera');
    expect(dept.kind).toBe('answer');
    expect(h2.dispatchCount).toBe(0);
  });

  it('opens Scene Sheet and Call Sheet at the requested target', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Open a scene in Scene Sheet').kind).toBe('clarify');
    const openScene = h.session.send('1');
    expect(openScene.kind).toBe('answer');
    expect(h.navigateCalls.at(-1)).toEqual({ tab: 'breakdown', sub: 'sheet', sceneId: 's1' });

    const h2 = createCorpusHarness(makeCorpusProject());
    const askDay = h2.session.send('Open a call sheet');
    const opened = pick(h2, askDay.choices?.[0]);
    expect(opened.kind).toBe('answer');
    expect(h2.navigateCalls.at(-1)).toMatchObject({ tab: 'production', sub: 'days', mode: 'callsheet' });
  });

  it('requests modal handoffs for call times, events and crew members', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const callTimes = h.session.send('Open call times');
    expect(callTimes.kind).toBe('answer');
    expect(peekVioletHandoff()).toEqual({ kind: 'callTimes' });
    expect(h.navigateCalls.at(-1)).toMatchObject({ tab: 'production', sub: 'days', mode: 'manager' });
    expect(consumeVioletHandoff(['callTimes'])).toEqual({ kind: 'callTimes' });
    expect(peekVioletHandoff()).toBeNull();

    const h2 = createCorpusHarness(makeCorpusProject());
    const askEventDay = h2.session.send('Add a calendar event');
    expect(askEventDay.kind).toBe('clarify');
    const eventReply = pick(h2, askEventDay.choices?.[0]);
    expect(eventReply.kind).toBe('answer');
    expect(peekVioletHandoff()).toEqual({ kind: 'event', date: '2026-12-21' });
    expect(consumeVioletHandoff(['event'])).toBeTruthy();

    const h3 = createCorpusHarness(makeCorpusProject());
    expect(h3.session.send('Add a crew member').kind).toBe('answer');
    expect(peekVioletHandoff()).toEqual({ kind: 'addCrew' });
  });

  it('offers a contextual Do it action on actionable wiki answers', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const reply = h.session.send('How do I change a day’s call time?');
    expect(reply.kind).toBe('answer');
    const doIt = reply.actions?.find(action => action.label.startsWith('Do it:'));
    expect(doIt).toBeTruthy();
    const asked = h.session.act(doIt!.id);
    expect(asked.kind).toBe('clarify');
    expect(h.dispatchCount).toBe(0);
  });

  it('filters palette templates by capability availability and every template is reachable', () => {
    const project = makeCorpusProject();
    const scope = createCorpusHarness(project).scope;
    const all = actionTemplatesFor('schedule', id => capabilitiesForScope(scope).find(entry => entry.capability.id === id)?.enabled ?? false);
    expect(all.some(template => template.id === 'set-day-call')).toBe(true);
    const readOnly = actionTemplatesFor('schedule', id => capabilitiesForScope({ ...scope, readOnly: true }).find(entry => entry.capability.id === id)?.enabled ?? false);
    expect(readOnly.some(template => template.id === 'set-day-call')).toBe(false);
    expect(readOnly.some(template => template.id === 'open-call-times')).toBe(true);

    for (const template of all) {
      const h = createCorpusHarness(project);
      if (template.prefill) {
        expect(template.prompt.endsWith(' ')).toBe(true);
        continue;
      }
      const reply = h.session.send(template.prompt);
      if (matchGuidedFlow(template.prompt)) {
        expect(['clarify', 'answer']).toContain(reply.kind);
      } else {
        expect(reply.kind, template.prompt).toBe('answer');
      }
      expect(h.dispatchCount, template.prompt).toBe(0);
      consumeVioletHandoff(['callTimes', 'event', 'addCrew']);
    }
  });
});
