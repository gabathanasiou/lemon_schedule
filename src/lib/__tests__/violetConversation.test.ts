import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — everyday conversational entry and immediate phrasing wins (RM-516)', () => {
  it('normalizes missing apostrophes, contractions, punctuation, wrappers and number words for reads', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const variants = [
      "What's Day 2's call?",
      'whats day 2 call',
      'Day 2 call',
      'Whats the day 2 call please',
      'Tell me what day 2 call is',
      'Can you tell me what Day 2 call is?',
    ];
    for (const phrase of variants) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.text, phrase).toContain('Day 2');
      expect(reply.text, phrase).toContain('7:30 AM');
    }

    const crew = h.session.send('Whos working on day two?');
    expect(crew.kind).toBe('answer');
    expect(crew.text).toContain('Day 2');
    const crew2 = h.session.send('Who are working on day two?');
    expect(crew2.kind).toBe('answer');
    expect(crew2.text).toContain('Day 2');
    const crew3 = h.session.send('Who works on Day 2.');
    expect(crew3.kind).toBe('answer');
    const tell = h.session.send('Can you tell me who is working on Day 2?');
    expect(tell.kind).toBe('answer');
    const showMe = h.session.send('Show me who is working on Day 2');
    expect(showMe.kind).toBe('answer');
    expect(h.dispatchCount).toBe(0);
  });

  it('handles greetings, thanks, identity, capabilities, frustration and out-of-scope recovery', () => {
    const h = createCorpusHarness(makeCorpusProject());
    expect(h.session.send('Hi Violet!').kind).toBe('answer');
    expect(h.session.send('Good morning').kind).toBe('answer');
    expect(h.session.send('Thank you!').text).toContain('welcome');
    expect(h.session.send('Who are you?').text.toLowerCase()).toContain('violet');
    const caps = h.session.send('What can I ask you?');
    expect(caps.kind).toBe('answer');
    expect(caps.card?.kind).toBe('checklist');
    expect(h.session.send("You're not helping").kind).toBe('clarify');
    const outOfScope = h.session.send("What's the weather?");
    expect(outOfScope.kind).toBe('unavailable');
    expect(outOfScope.text).toContain('Ask about a day, scene, cast, crew, schedule or budget');
    expect(outOfScope.text).not.toContain('Add line below');
    expect(h.dispatchCount).toBe(0);
  });

  it('answers role, performer and scene-roster phrasing without guessing', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const director = h.session.send('Who is the director?');
    expect(director.kind).toBe('answer');
    expect(director.text).toContain('Director');
    expect(director.text).toContain('DIRECTOR ONE');
    const camera = h.session.send('who is the camera operator?');
    expect(camera.kind).toBe('answer');
    expect(camera.text).toContain('CAM TWO');
    const unknown = h.session.send('who is the wizard?');
    expect(unknown.kind).toBe('unavailable');
    expect(unknown.text).toContain('No crew role matches');

    const plays = h.session.send('who plays MARA?');
    expect(plays.kind).toBe('answer');
    expect(plays.text).toContain('Ada One');
    const playedBy = h.session.send('who is MARA played by?');
    expect(playedBy.kind).toBe('answer');
    expect(playedBy.text).toContain('Ada One');
    const performer = h.session.send('who plays Ada One?');
    expect(performer.kind).toBe('answer');
    expect(performer.text).toContain('MARA');

    const roster = h.session.send('Which cast members are in scene 1?');
    expect(roster.kind).toBe('answer');
    expect(roster.text).toContain('2 cast members');
    const roster2 = h.session.send("who is cast in scene 2?");
    expect(roster2.kind).toBe('answer');
    expect(roster2.text).toContain('1 cast member');
    expect(h.dispatchCount).toBe(0);
  });

  it('keeps explicit Help strong while refusing unrelated fallback answers', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const help = h.session.send('How do I add a line below?');
    expect(help.kind).toBe('answer');
    expect(help.text).toContain('directly below');
    const formula = h.session.send('What does LINK_QTY mean?');
    expect(formula.kind).toBe('answer');
    expect(formula.text.toLowerCase()).toContain('schedule quantity');
    const nonsense = h.session.send("What's the best cryptocurrency?");
    expect(nonsense.kind).toBe('unavailable');
    expect(h.dispatchCount).toBe(0);
  });
});


describe('Violet — Batch 1 critic grammar and recovery regressions', () => {
  it('calibrates Help/dictionary fallback: definitions work, general knowledge does not', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const fringes = h.session.send('what are fringes?');
    expect(fringes.kind).toBe('answer');
    expect(fringes.text.toLowerCase()).toContain('fringe');
    for (const term of ['banner', 'break', 'wrap']) {
      const reply = h.session.send(`What's a ${term}?`);
      expect(reply.kind, term).toBe('answer');
      expect(reply.text.toLowerCase(), term).toContain(term.slice(0, 4));
    }
    for (const phrase of ['What is the capital of France?', 'What is the meaning of life', 'What if we move prop 7 to Day 2?', 'What time is it?']) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('unavailable');
      expect(reply.text, phrase).not.toMatch(/Right-click End of Day|Rename global|TOTAL_WEEKS|Call time: When a day starts/);
    }
    const firstScene = h.session.send('What is the first scene?');
    expect(firstScene.kind).toBe('answer');
    expect(firstScene.text).toContain('first scheduled scene');
    const dood = h.session.send('What is a day out of days?');
    expect(dood.kind).toBe('answer');
    expect(dood.text).toContain('Day Out of Days');
    const sceneCast = h.session.send('What cast is in scene 2?');
    expect(sceneCast.kind).toBe('answer');
    const lock = h.session.send('what is a lock');
    expect(lock.kind).toBe('answer');
    expect(lock.text.toLowerCase()).toContain('locks a budget version');
    const day = h.session.send('What are the call times for day 2');
    // The general help fallback must not answer a day-specific question with a glossary entry; day.call handles natural forms.
    expect(day.kind).toBe('answer');
  });

  it('normalizes greeting/thanks wrappers, show/tell read wrappers and compounds', () => {
    const h = createCorpusHarness(makeCorpusProject());
    for (const phrase of ['Hi, who is working on Day 2?', 'Hey Violet, what is Day 2 call?', 'Thanks, who is working on Day 2?', 'hi violet what\'s day 2 call', 'show me day 2 call', 'tell me day 2 call', 'can you tell me the call for day 2']) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.text, phrase).toMatch(/Day 2/);
    }
    expect(h.session.send('What is day 2s call').text).toContain('Day 2');
    expect(h.session.send('what is a day break').kind).toBe('answer');
  });

  it('answers role/date and performer variants, rejects ambiguous roles and performers', () => {
    const project = makeCorpusProject();
    project.castMembers.push({ id: '7', name: 'TWIN', performer: 'Ada One' });
    project.crewRoles.push({ key: 'cameraAssistant', label: 'Camera Assistant' } as never);
    const h = createCorpusHarness(project);
    const roleDay = h.session.send('who is the director on Day 2?');
    expect(roleDay.kind).toBe('answer');
    expect(roleDay.text).toContain('DIRECTOR ONE');
    const roleTomorrow = h.session.send('who is the director tomorrow?');
    expect(roleTomorrow.kind).toBe('answer');
    const gaffer = h.session.send('Who is the gaffer on Day 2?');
    expect(gaffer.kind).toBe('answer');
    expect(gaffer.text).toContain('GAFF THREE');
    const ambiguous = h.session.send('who is the camera?');
    expect(ambiguous.kind).toBe('unavailable');
    expect(h.session.send('who is ?').kind).toBe('unavailable');
    expect(h.session.send('who is -').kind).toBe('unavailable');

    const performerAmbiguous = h.session.send('who plays Ada One?');
    expect(performerAmbiguous.kind).toBe('unavailable');
    expect(performerAmbiguous.text).toContain('more than one');
    expect(performerAmbiguous.details?.join(' ')).toContain('MARA');
    expect(performerAmbiguous.details?.join(' ')).toContain('TWIN');
    expect(h.session.send("Who's playing MARA?").kind).toBe('answer');
    const reverse = h.session.send('Who is played by Ada One?');
    expect(reverse.kind).toBe('unavailable'); // ambiguous now
    const nonCast = h.session.send('who plays prop 7');
    expect(nonCast.kind).toBe('unavailable');
    expect(nonCast.text).not.toContain('is a Props');
    expect(h.session.send('Who acts in scene 1?').kind).toBe('answer');
    expect(h.session.send('Who features in scene 1?').kind).toBe('answer');
    expect(h.session.send('What cast is in scene 1?').kind).toBe('answer');
  });

  it('routes ordinary WHO roster variants and follow-ups without role-catchall errors', () => {
    const h = createCorpusHarness(makeCorpusProject());
    for (const phrase of [
      'Who is working on Day 2?',
      'Which cast members work on Day 2?',
      'Which crew works on Day 2?',
      'Who is assigned to Day 2?',
      'Who does work on Day 2?',
      'Who are the crew on Day 2?',
      "Who's on set on Day 2?",
    ]) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.text, phrase).toContain('Day 2');
      expect(reply.text, phrase).not.toContain('No crew role matches');
    }
    expect(h.session.send('Who is working on Day 2?').kind).toBe('answer');
    const followup = h.session.send('who of those work Day 2');
    expect(followup.kind).toBe('answer');
    expect(followup.text).not.toContain('No crew role matches');
    const won = h.session.send('Who won the game?');
    expect(won.text).not.toContain('No crew role matches');
    const zero = h.session.send('who is working on day zero');
    expect(zero.kind).toBe('invalid');
    expect(zero.text).toContain('Day 0');
  });

  it('handles orientation, frustration variants, ordinal edge cases and set anchor wording', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const where = h.session.send('where am I?');
    expect(where.kind).toBe('answer');
    expect(where.text).toContain('Violet Corpus');
    expect(where.text).toContain('schedule');
    for (const phrase of ["I'm frustrated", "I don't understand", "that's wrong", "it's broken", "this doesn't work"]) {
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('clarify');
    }
    const ordinal = h.session.send('who is working on the twenty-first day');
    expect(ordinal.text).not.toContain('twenty-day 1');
  });
});
