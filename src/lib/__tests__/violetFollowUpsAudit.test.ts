import { describe, expect, it } from 'vitest';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { consumeVioletHandoff } from '../violet/handoff';
const NOW = new Date(2026, 11, 20, 12, 0, 0);
import { violetSuggestions } from '../violet/suggestions';

function projectWithFirstAd() {
  const p = makeCorpusProject();
  p.crewRoles = [...p.crewRoles, { key: 'firstAD', label: '1st AD', builtin: true } as never];
  p.crew = {
    ...p.crew,
    firstAD: [{ id: 'sam', name: 'SAM PATEL', rateCents: 50000, rateUnit: 'day' }] as never,
  };
  (p.crewTemplate as unknown as { slots: unknown[] }).slots.push({ id: 'slot-first', role: 'firstAD', personId: 'sam' });
  return p;
}

describe('Violet follow-up audit (RM-542)', () => {
  it('understands bare and crew-prefixed role names with digits and aliases', () => {
    const p = projectWithFirstAd();
    for (const phrase of ['1st AD', 'first ad', '1st Assistant Director', 'crew 1st AD']) {
      const h = createCorpusHarness(p);
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.card?.kind, phrase).toBe('record');
      expect(reply.card?.title, phrase).toContain('1st AD');
      expect(h.dispatchCount).toBe(0);
    }
    // Existing director role still resolves.
    const d = createCorpusHarness(p);
    expect(d.session.send('director').kind).toBe('answer');
    expect(d.session.send('day 2').text).toContain('Day 2');
  });

  it('accepts terse “days with cast N” and “scenes with cast N” questions', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const working = h.session.send('days with cast 2');
    expect(working.kind).toBe('answer');
    expect(working.card?.kind).toBe('collection');
    expect(working.text).toContain('works on');
    const notWorking = h.session.send('days with cast 6');
    expect(notWorking.kind).toBe('answer');
    expect(notWorking.text).toContain('not scheduled on any shoot day');
    const scenes = h.session.send('scenes with cast 1');
    expect(scenes.kind).toBe('answer');
    expect(scenes.card?.kind).toBe('collection');
    expect(scenes.text).toContain('2 scenes with');
    const filtered = createCorpusHarness(makeCorpusProject()).session.send('scenes with cast 1 and no location');
    expect(filtered.kind).toBe('answer');
    expect(filtered.card?.kind).toBe('collection');
    expect(h.dispatchCount).toBe(0);
  });

  it('accepts terse days/scenes queries for elements, crew roles and locations', () => {
    const p = projectWithFirstAd();
    for (const [phrase, expected] of [
      ['scenes with prop 7', 'scene'],
      ['days with prop 7', 'works on'],
      ['scenes with set 1', 'scene'],
      ['days with set 1', 'works on'],
      ['scenes with cast 2', 'scenes with'],
      ['days with cast 2', 'works on'],
      ['scenes with location STAGE A', 'at STAGE A'],
      ['days with location STAGE A', 'Scenes at STAGE A'],
      ['scenes at STAGE A', 'at STAGE A'],
      ['days at STAGE A', 'Scenes at STAGE A'],
      ['days with crew SAM PATEL', 'SAM PATEL'],
      ['days with 1st AD', '1st AD'],
    ] as [string, string][]) {
      const h = createCorpusHarness(p);
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.card?.kind, phrase).toBe('collection');
      expect(reply.text, phrase).toContain(expected);
      expect(h.dispatchCount, phrase).toBe(0);
    }
    const missing = createCorpusHarness(p).session.send('days with location Nowhere');
    expect(missing.kind).toBe('unavailable');
    expect(missing.text).toContain('No location matches');
  });

  it('answers crew working days with a single reply and no stray element error', () => {
    const h = createCorpusHarness(projectWithFirstAd());
    const reply = h.session.send('Which days is SAM PATEL working?');
    expect(reply.kind).toBe('answer');
    expect(reply.card?.kind).toBe('collection');
    const violetReplies = h.session.getHistory().filter(message => message.role === 'violet');
    expect(violetReplies).toHaveLength(1);
    expect(violetReplies[0].reply.text).not.toContain('No element matches');
    expect(violetReplies[0].reply.text).toContain('SAM PATEL works on');
  });

  it('shows department, shoot days, rate and working-day follow-ups on crew cards', () => {
    const h = createCorpusHarness(projectWithFirstAd());
    const reply = h.session.send('1st AD');
    expect(reply.kind).toBe('answer');
    expect(reply.card?.kind).toBe('record');
    const facts = reply.card?.kind === 'record' ? reply.card.facts : [];
    const byLabel = Object.fromEntries(facts.map(fact => [fact.label, fact.value]));
    expect(byLabel.Department).toBeTruthy();
    expect(Number(byLabel['Shoot days'])).toBeGreaterThan(0);
    expect(byLabel.Rate).toContain('500');
    expect(byLabel.Rate).toContain('/day');
    expect(reply.examples).toContain('Which days is SAM PATEL working?');

    const days = h.session.send('Which days is SAM PATEL working?');
    expect(days.kind).toBe('answer');
    expect(days.card?.kind).toBe('collection');
    expect(days.text).toContain('SAM PATEL works on');
    const byRole = h.session.send('Which days is the 1st AD working?');
    expect(byRole.kind).toBe('answer');
    expect(byRole.card?.kind).toBe('collection');

    const person = createCorpusHarness(projectWithFirstAd()).session.send('crew SAM PATEL');
    expect(person.kind).toBe('answer');
    const personFacts = person.card?.kind === 'record' ? person.card.facts.map(fact => fact.label) : [];
    expect(personFacts).toContain('Department');
    expect(personFacts).toContain('Rate');
  });

  it('uses the current mini-tab for fallback follow-ups', () => {
    const project = makeCorpusProject();
    const script = createCorpusHarness(project, { scope: { activeTab: 'breakdown', activeSubTab: 'script' } });
    const calc = script.session.send('What is 2 + 2?');
    expect(calc.kind).toBe('answer');
    expect(calc.examples?.join(' ')).toMatch(/screenplay|script|scene/i);

    const budget = createCorpusHarness(project, { scope: { activeTab: 'budget', activeSubTab: 'cost' } });
    const sum = budget.session.send("What's our budget?");
    expect(sum.examples?.join(' ')).toMatch(/budget|rate/i);

    // Follow-ups normally stay in the mini-tab but occasionally offer a
    // related prompt from a neighbouring surface so the row never runs dry.
    const scriptSuggestions = new Set<string>();
    for (let rotation = 0; rotation < 8; rotation += 1) {
      for (const item of violetSuggestions('breakdown', project, NOW, 'script', undefined, rotation)) {
        scriptSuggestions.add(item.request);
      }
    }
    const calc1 = script.session.send('What is 3 + 3?');
    const calc2 = script.session.send('What is 4 + 4?');
    expect(calc1.examples?.length).toBeGreaterThan(0);
    expect(calc2.examples?.length).toBeGreaterThan(0);
    expect(calc1.examples?.some(prompt => /^What is (?:Script body|Scene split|Cut scenes)\?$/.test(prompt))).toBe(true);
    const combined = [...(calc1.examples || []), ...(calc2.examples || [])];
    expect(combined.some(prompt => !scriptSuggestions.has(prompt) && !prompt.startsWith('What is '))).toBe(true);
  });

  it('every common answer type gives at least one sensible follow-up chip', () => {
    const project = projectWithFirstAd();
    const prompts = [
      '1st AD',
      'director',
      'Who is cast 1?',
      'What’s Day 2’s call?',
      'Who’s working Day 2?',
      'Brief me on Day 2',
      'What scenes is cast 1 in?',
      'Which days is cast 1 working?',
      'What is linked to cast 1?',
      'What’s our budget?',
      'Show budget formula errors',
      'Who is missing a rate?',
      'Rank cast rates per day',
      'Any conflicts this week?',
      'How many shoot days do we have?',
      'What is scene 2?',
      'Which scenes with cast 1?',
      'What is the day call on Day 2?',
      'What is 15% of our budget?',
      'Who is working in Camera department?',
    ];
    for (const prompt of prompts) {
      const h = createCorpusHarness(project);
      const reply = h.session.send(prompt);
      if (reply.kind !== 'answer') continue;
      const chips = [...(reply.examples || []), ...(reply.actions || []).map(action => action.label), ...(reply.card?.actions || []).map(action => action.label)];
      expect(chips.length, `${prompt} → ${reply.text}`).toBeGreaterThan(0);
      // Every text chip is a real follow-up prompt (buttons are session actions).
      for (const chip of reply.examples || []) {
        const next = createCorpusHarness(project);
        const follow = next.session.send(chip);
        expect(['answer', 'clarify'], `${prompt} → chip “${chip}”`).toContain(follow.kind);
        consumeVioletHandoff(['callTimes', 'event', 'addCrew']);
      }
      consumeVioletHandoff(['callTimes', 'event', 'addCrew']);
    }
  });
});
