import { describe, expect, it } from 'vitest';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { violetSuggestions } from '../violet/suggestions';

const NOW = new Date(2026, 11, 20, 12, 0, 0);
const TABS = ['schedule', 'calendar', 'breakdown', 'budget', 'design', 'reports', 'production', 'rules'];

describe('Violet suggestions — page and state aware', () => {
  it('changes starter prompts per tab and uses the next shoot day, cast and budget', () => {
    const project = makeCorpusProject();
    const byTab = Object.fromEntries(TABS.map(tab => [tab, violetSuggestions(tab, project, NOW).map(item => item.request)]));
    for (const tab of TABS) {
      expect(byTab[tab].length, tab).toBe(4);
      expect(new Set(byTab[tab]).size, tab).toBe(4);
    }
    expect(byTab.schedule).toContain('Brief me on 2026-12-21');
    expect(byTab.schedule.join(' ')).toContain('Who’s working 2026-12-21?');
    expect(byTab.budget).toContain('What’s our budget?');
    expect(byTab.breakdown).toContain('Who is cast 1?');
    expect(byTab.design.some(request => request.includes('custom colors'))).toBe(true);
    expect(byTab.reports.some(request => request.includes('custom report'))).toBe(true);
    expect(new Set(Object.values(byTab).map(list => list.join('|'))).size).toBeGreaterThan(4);
  });

  it('every suggestion on every tab gets a real answer in the corpus project', () => {
    const project = makeCorpusProject();
    for (const tab of TABS) {
      for (const suggestion of violetSuggestions(tab, project, NOW)) {
        const h = createCorpusHarness(project);
        const reply = h.session.send(suggestion.request);
        expect(reply.kind, `${tab}: ${suggestion.request}`).toBe('answer');
        expect(h.dispatchCount, `${tab}: ${suggestion.request}`).toBe(0);
      }
    }
  });

  it('uses the same page-aware suggestions for fallback examples', () => {
    const h = createCorpusHarness(makeCorpusProject());
    const greeting = h.session.send('Hi Violet');
    expect(greeting.examples?.[0]).toBe('Brief me on 2026-12-21');
  });

  it('treats “ok cool” and similar acknowledgements as thanks, not an unknown question', () => {
    for (const phrase of ['ok cool', 'cool', 'got it', 'makes sense', 'sounds good']) {
      const h = createCorpusHarness(makeCorpusProject());
      const reply = h.session.send(phrase);
      expect(reply.kind, phrase).toBe('answer');
      expect(reply.text.toLowerCase(), phrase).toContain('welcome');
      expect(reply.examples, phrase).toBeUndefined();
    }
  });
});
