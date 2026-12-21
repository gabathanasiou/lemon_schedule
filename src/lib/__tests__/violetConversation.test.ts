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
