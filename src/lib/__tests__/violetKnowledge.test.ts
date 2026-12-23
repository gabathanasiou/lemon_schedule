import { describe, expect, it } from 'vitest';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import type { VioletReply } from '../violet/types';

/** Fresh session per query so pending state never leaks between cases. */
function ask(phrase: string): { reply: VioletReply; dispatchCount: number } {
  const h = createCorpusHarness(makeCorpusProject());
  const reply = h.session.send(phrase);
  return { reply, dispatchCount: h.dispatchCount };
}

describe('Violet knowledge answers — wiki + glossary rephrasings', () => {
  it.each([
    ['how do I start collaborating?', 'Collaborate'],
    ['how to start collab', 'Collaborate'],
    ['multiplayer', 'Collaborate'],
    ['how do I do multiplayer', 'Collaborate'],
    ['what is multiplayer', 'Collaborate'],
    ['I want to share a project with a friend', 'Collaborate'],
    ['invite someone to my project', 'Shared Project'],
    ['what is a color rule?', 'Color rule'],
    ['what is a colour rule?', 'Color rule'],
    ['colour rule', 'Color rule'],
    ['how do I set custom colors for strips?', 'Scene Strip Colors'],
    ['how do I schedule a scene to a day?', 'Boneyard'],
    ['how do I change a day call time?', 'START OF DAY'],
    ['how do I add a day break', 'Day Breaks'],
    ['how do I use schedule versions', 'Schedule version picker'],
    ['how do I sort the stripboard', 'Sort criterion'],
    ['how do I add a banner', 'Banners'],
    ['how do I save a pdf', 'Export PDF'],
    ['how do I print the schedule', 'ribbon layout'],
    ['how do I copy a day to another day', 'source day'],
    ['how do I undo', 'Trash'],
    ['restore deleted scene', 'Trash'],
    ['why cant i edit', 'Read-only'],
    ['what is a fringe?', 'Fringe'],
    ['what is a lock', 'Locks a budget version'],
    ['what is a banner?', 'Banner'],
    ['what\'s a break?', 'Break'],
    ['what is a day out of days?', 'Day Out of Days'],
    ['how do I add a line below?', 'directly below'],
    ['what does LINK_QTY mean?', 'schedule quantity'],
  ])('%s → answer containing "%s"', (phrase, expected) => {
    const { reply, dispatchCount } = ask(phrase);
    expect(reply.kind, phrase).toBe('answer');
    expect(reply.text, phrase).toContain(expected);
    expect(reply.text).not.toContain('Your pending question');
    expect(dispatchCount).toBe(0);
  });

  it('does not repeat questions already asked or chips already shown in the conversation', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const first = h.session.send('How do I write a formula or use a global on a budget line?');
    expect(first.kind).toBe('answer');
    const second = h.session.send('How do I link a budget line to the schedule?');
    expect(second.kind).toBe('answer');
    expect(second.examples || []).not.toContain('How do I write a formula or use a global on a budget line?');
    expect(second.examples?.length).toBeGreaterThan(0);
    // Chips dedupe words the user just asked in the next turn.
    const third = h.session.send(second.examples![0]);
    expect(third.kind).toBe('answer');
    expect(third.examples || []).not.toContain(second.examples![0]);
  });

  it('never leaves an empty-promise fallback row after earlier chips were shown', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const first = h.session.send('day1.sayschenecount');
    expect(first.kind).toBe('unavailable');
    expect(first.examples?.length).toBeGreaterThan(0);
    const second = h.session.send('zzz qqq www');
    expect(second.kind).toBe('unavailable');
    expect(second.examples?.length).toBeGreaterThan(0);
    // Even after all fallback prompts have been offered, another unknown keeps chips.
    let latest = second;
    for (let i = 0; i < 5; i += 1) latest = h.session.send(`unknown gibberish ${i}`);
    expect(latest.examples?.length).toBeGreaterThan(0);
  });

  it('treats make/create/build/set up budget as the same how-to as start a budget', () => {
    for (const phrase of [
      'how can i make a budget',
      'how do i create a budget',
      'how do i build a budget',
      'how do i set up a budget',
    ]) {
      const h = createCorpusHarness(makeCorpusProject());
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.source, phrase).toContain('Wiki');
      expect(reply.text, phrase).toContain('Open the Budget tab');
      expect(reply.examples?.length, phrase).toBeGreaterThan(0);
    }
  });

  it('prefers the wiki how-to over a bare Help control row unless the row is more specific', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const add = h.session.send('how can i add a line');
    expect(add.kind).toBe('answer');
    expect(add.source).toContain('Wiki');
    expect(add.text).toContain('Add line');
    expect(add.sections?.some(section => section.title === 'Steps')).toBe(true);
    expect(add.examples?.length).toBeGreaterThan(0);

    const elsewhere = createCorpusHarness(makeCorpusProject(), { scope: { activeTab: 'schedule' } });
    const below = elsewhere.session.send('How do I add a line below?');
    expect(below.kind).toBe('answer');
    expect(below.source).toContain('Budget Help');
    expect(below.text).toContain('directly below');
    expect((below.actions || []).map(action => action.label)).toContain('Open Budget');
    expect(below.examples?.length).toBeGreaterThan(0);
  });

  it('explains how fringes/groups affect cost and picks related follow-ups', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const reply = h.session.send('How do fringes and groups affect a line’s cost?');
    expect(reply.kind).toBe('answer');
    expect(reply.text).toMatch(/cost adds/i);
    expect(reply.text).toMatch(/fringe/i);
    expect(reply.text).toMatch(/group/i);
    expect(reply.text).toMatch(/count 0/i);
    expect(reply.examples).toContain('How do markups and estimated incentives change the total?');
    expect(reply.examples).not.toContain('How do I change a budget cell by a percentage?');
    expect(reply.examples).toContain('What is Fringe?');
    expect(reply.examples).toContain('What is Per-unit fringe basis?');
    const next = h.session.send(reply.examples![0]);
    expect(next.kind).toBe('answer');
    expect(next.source).toContain('Wiki');
  });

  it('shapes wiki answers as answer + collapsible steps/gotchas + source + destination action + related chips', () => {
    // Asked away from Schedule so the destination action is offered.
    const h = createCorpusHarness(makeCorpusProject(), { scope: { activeTab: 'calendar', activeSubTab: 'calendar' } });
    const reply = h.session.send('how do I schedule a scene to a day?');
    expect(reply.source).toContain('Wiki › Schedule');
    expect(reply.sections?.map(section => section.title)).toEqual(['Steps', 'Watch out']);
    expect(reply.sections?.[0].lines.length).toBeGreaterThan(1);
    expect(reply.details).toBeUndefined();
    expect(reply.text).not.toContain('1. ');
    const open = reply.actions?.find(action => action.label === 'Open Schedule');
    expect(open).toBeTruthy();
    const opened = h.session.act(open!.id);
    expect(opened.text).toContain('Opening Schedule');
    expect(opened.navigation?.place.tab).toBe('schedule');
    expect(reply.examples?.length).toBeGreaterThan(0);
    // Clicking a related question answers it in the same transcript.
    const related = h.session.send(reply.examples![0]);
    expect(related.kind).toBe('answer');
    expect(related.source).toContain('Wiki');
  });

  it('answers budget-specific glossary terms instead of guessing nearby articles', () => {
    expect(ask('what is a budget group').reply.text).toContain('Budget group');
    expect(ask('what is a budget account').reply.text).toContain('Budget account');
    expect(ask('what is a budget link').reply.text).toContain('Budget link');
    expect(ask('what is a budget category').reply.text).toContain('Budget category');
    expect(ask('what is the budget inspector').reply.text).toContain('Inspector');
    expect(ask('how to print the budget').reply.text).toContain('Export PDF');
    expect(ask('budget print').reply.text).toContain('Export PDF');
    expect(ask('what is an account').reply.text).toContain('sign-in identity');
    expect(ask('what is a group').reply.kind).toBe('answer');
  });

  it('answers screenshot phrasing fixes: AI identity, day for cast, add a prop', () => {
    const ai = ask('are you AI?').reply;
    expect(ai.kind).toBe('answer');
    expect(ai.text).toContain('not an AI model');
    const prop = ask('how to add a prop').reply;
    expect(prop.kind).toBe('answer');
    expect(prop.text).toContain('Sheet sub-tab');
    const day = ask('what is day 1 for cast 1').reply;
    expect(day.kind).toBe('answer');
    expect(day.text).toContain('starts at');
    const working = ask('is cast 1 working day 1').reply;
    expect(working.kind).toBe('answer');
    expect(working.text).toContain('Day 1');
    const dayOf = ask('what is day 2 of cast 2').reply;
    expect(dayOf.kind).toBe('answer');
    expect(dayOf.text).toContain('Day 2');
    const castNameDay = ask('what is day 1 of MARA').reply;
    expect(castNameDay.kind).toBe('answer');
    expect(castNameDay.text).toContain('starts at');
    const castWorkingDay = ask("what is MARA's 1st working day").reply;
    expect(castWorkingDay.kind).toBe('answer');
    expect(castWorkingDay.text).toContain('Day 1');
  });

  it('supports other breakdown elements for working-day and day-of queries', () => {
    const prop = ask("what is prop 7's 1st working day").reply;
    expect(prop.kind).toBe('answer');
    expect(prop.text).toContain('GUN');
    expect(prop.text).toContain('Day 1');
    const propOf = ask('what is day 1 of prop 7').reply;
    expect(propOf.kind).toBe('answer');
    expect(propOf.text).toContain('GUN');
    const set = ask('what is the first day for set ROOFTOP').reply;
    expect(set.kind).toBe('answer');
    expect(set.text).toContain('ROOFTOP');
    const outOfRange = ask("what is prop 7's 5th working day").reply;
    expect(outOfRange.kind).toBe('invalid');
    expect(outOfRange.text).toContain('out of range');
  });

  it('answers first day and first scene for an element, and "how to make a report"', () => {
    const day = ask('what is the first day for cast 1').reply;
    expect(day.kind).toBe('answer');
    expect(day.text).toContain('first shoot day');
    expect(day.text).toContain('Day 1');
    const lastDay = ask('what is the last day for cast 1').reply;
    expect(lastDay.text).toContain('last shoot day');
    const scene = ask('what is the first scene for cast 1').reply;
    expect(scene.kind).toBe('answer');
    expect(scene.text).toContain('first scheduled scene');
    const report = ask('how to make a report').reply;
    expect(report.kind).toBe('answer');
    expect(report.text).toContain('Reports Designer');
    expect(report.source).toContain('Wiki');
  });

  it('resolves a bare cast name after a crew-role miss', () => {
    const project = makeCorpusProject();
    project.castMembers = [{ id: '1', name: 'JOEY', performer: 'Ada One' } as never];
    const h = createCorpusHarness(project);
    const reply = h.session.send('who is joey');
    expect(reply.kind).toBe('answer');
    expect(reply.text).toContain('JOEY');
  });

  it('answers unknown or general-knowledge questions honestly', () => {
    for (const phrase of ['What is the capital of France?', 'How do I bake a cake?', 'zzzz not a thing']) {
      const { reply, dispatchCount } = ask(phrase);
      expect(reply.kind, phrase).toBe('unavailable');
      expect(dispatchCount).toBe(0);
    }
  });

  it('never turns an edit request into a knowledge answer', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const before = JSON.stringify(h.project);
    expect(h.session.send('Move scene 1 to Day 2').kind).toBe('preview');
    expect(h.session.send('no').kind).toBe('outcome');
    expect(JSON.stringify(h.project)).toBe(before);
    expect(h.dispatchCount).toBe(0);
  });
});

describe('Violet knowledge clarification — “Do you mean…?”', () => {
  it('asks when two wiki articles are genuinely close, then answers the clicked choice', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const askPrint = h.session.send('how do I print');
    expect(askPrint.kind).toBe('clarify');
    const labels = (askPrint.choices || []).map(choice => choice.label);
    expect(labels).toEqual(['Change the stripboard look or print it', 'Print or save a PDF', 'Not these — let me rephrase']);
    const pdfChoice = askPrint.choices!.find(choice => choice.label === 'Print or save a PDF')!;
    const answer = h.session.choose(pdfChoice.id);
    expect(answer.kind).toBe('answer');
    expect(answer.source).toContain('Wiki');
    expect(answer.text).toContain('Export PDF');
    expect(h.dispatchCount).toBe(0);
  });

  it('clarifies schedule vs calendar versions and accepts a typed word or ordinal', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const first = h.session.send('how do I use versions');
    expect(first.kind).toBe('clarify');
    expect((first.choices || []).map(c => c.label).slice(0, 2)).toEqual(['Use calendar versions', 'Use schedule versions']);
    const picked = h.session.send('2');
    expect(picked.kind).toBe('answer');
    expect(picked.text).toContain('Schedule version picker');

    const h2 = createCorpusHarness(makeCorpusProject());
    const second = h2.session.send('how do I use versions');
    expect(second.kind).toBe('clarify');
    const typed = h2.session.send('schedule');
    expect(typed.kind).toBe('answer');
    expect(typed.text).toContain('Schedule version picker');
  });

  it('lets a new question cancel the choice and “Not these” hand control back', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('how do I print').kind).toBe('clarify');
    const newQuestion = h.session.send('how do I add a banner');
    expect(newQuestion.kind).toBe('answer');
    expect(newQuestion.text).toContain('Banners');
    // The clarification is gone after a new question.
    expect(h.session.send('yes').kind).toBe('unavailable');

    const h2 = createCorpusHarness(makeCorpusProject());
    const askVersions = h2.session.send('how do I use versions');
    const none = askVersions.choices!.find(c => c.label === 'Not these — let me rephrase')!;
    const rephrased = h2.session.choose(none.id);
    expect(rephrased.kind).toBe('answer');
    expect(rephrased.text).toContain('another way');
    const fresh = h2.session.send('how do I add a banner');
    expect(fresh.kind).toBe('answer');
    expect(fresh.text).toContain('Banners');
  });

  it('typed fragments resolve the pending choice instead of becoming a new question', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('how do I print').kind).toBe('clarify');
    const viaPdf = h.session.send('pdf');
    expect(viaPdf.kind).toBe('answer');
    expect(viaPdf.text).toContain('Export PDF');
  });
});
