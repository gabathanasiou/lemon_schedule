import { describe, expect, it } from 'vitest';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { violetSuggestions } from '../violet/suggestions';
import { GUIDED_FLOWS, matchGuidedFlow } from '../violet/actionTemplates';
import { consumeVioletHandoff } from '../violet/handoff';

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

  it('uses the mini-tab: Reports Designer offers blocks, free tables, repeats and call sheets', () => {
    const project = makeCorpusProject();
    const designer = violetSuggestions('design', project, NOW, 'designer').map(item => item.request);
    expect(designer).toEqual([
      'How do I build a custom report?',
      'How do report fields, tokens and free tables work?',
      'How do repeats, tables and scopes work?',
      'How do I build and edit a call sheet?',
    ]);
    const colors = violetSuggestions('design', project, NOW, 'colors').map(item => item.request);
    expect(colors[0]).toContain('custom colors');
    const script = violetSuggestions('breakdown', project, NOW, 'script').map(item => item.request);
    expect(script[0]).toContain('tag elements');
    const dayTypes = violetSuggestions('calendar', project, NOW, 'dayTypes').map(item => item.request);
    expect(dayTypes[0]).toContain('mark a day off');
    expect(dayTypes).toContain('How do I use calendar versions?');
    const callsheet = violetSuggestions('production', project, NOW, 'days', 'callsheet').map(item => item.request);
    expect(callsheet[0]).toContain('call sheet');
    const report = violetSuggestions('production', project, NOW, 'days', 'report').map(item => item.request);
    expect(report[0]).toContain('Daily Report');
    const cost = violetSuggestions('budget', project, NOW, 'cost').map(item => item.request);
    expect(cost[0]).toContain('Cost Report');
    const library = violetSuggestions('budget', project, NOW, 'library').map(item => item.request);
    expect(library[0]).toContain('fringes');
  });

  it('every mini-tab suggestion gets a real answer in the corpus project and rotates', () => {
    const project = makeCorpusProject();
    const sections: [string, string, string | undefined][] = [
      ['schedule', '', undefined],
      ['calendar', 'calendar', undefined],
      ['calendar', 'dayTypes', undefined],
      ['breakdown', 'elements', undefined],
      ['breakdown', 'sheet', undefined],
      ['breakdown', 'glide', undefined],
      ['breakdown', 'script', undefined],
      ['design', 'colors', undefined],
      ['design', 'ribbons', undefined],
      ['design', 'designer', undefined],
      ['reports', 'doods', undefined],
      ['reports', 'elementBreakdown', undefined],
      ['budget', 'budget', undefined],
      ['budget', 'cost', undefined],
      ['budget', 'expenses', undefined],
      ['budget', 'library', undefined],
      ['production', 'days', 'manager'],
      ['production', 'days', 'callsheet'],
      ['production', 'days', 'report'],
      ['production', 'crew', 'manager'],
      ['production', 'locations', 'manager'],
      ['rules', '', undefined],
    ];
    for (const [tab, subTab, subMode] of sections) {
      const requests = new Set<string>();
      const windows = new Set<string>();
      for (let rotation = 0; rotation < 8; rotation++) {
        const suggestions = violetSuggestions(tab, project, NOW, subTab || undefined, subMode, rotation);
        expect(suggestions.length, `${tab}/${subTab}/${subMode || ''} rotation ${rotation}`).toBe(4);
        expect(new Set(suggestions.map(item => item.request)).size).toBe(4);
        windows.add(suggestions.map(item => item.request).join('|'));
        for (const suggestion of suggestions) requests.add(suggestion.request);
      }
      expect(windows.size, `${tab}/${subTab}/${subMode || ''} rotates`).toBeGreaterThan(1);
      for (const request of requests) {
        const suggestion = violetSuggestions(tab, project, NOW, subTab || undefined, subMode, 0).find(item => item.request === request);
        // Prefill actions only fill the composer; they are not sent as-is.
        if (suggestion?.prefill || request.endsWith(' ')) continue;
        const h = createCorpusHarness(project);
        const reply = h.session.send(request);
        const guided = matchGuidedFlow(request);
        if (guided) {
          expect(['clarify', 'answer'], `${tab}/${subTab}/${subMode || ''}: ${request}`).toContain(reply.kind);
          if (GUIDED_FLOWS[guided].steps.length) {
            expect(reply.kind, `${tab}/${subTab}/${subMode || ''}: ${request}`).toBe('clarify');
            expect(reply.choices?.length || reply.examples?.length, `${tab}/${subTab}/${subMode || ''}: ${request}`).toBeGreaterThan(0);
          }
        } else {
          expect(reply.kind, `${tab}/${subTab}/${subMode || ''}: ${request}`).toBe('answer');
        }
        expect(h.dispatchCount).toBe(0);
        consumeVioletHandoff(['callTimes', 'event', 'addCrew']);
      }
    }
  });

  it('adds contextual action chips for the live selection', () => {
    const project = makeCorpusProject();
    const sceneSelected = violetSuggestions('schedule', project, NOW, undefined, undefined, 0, { sceneIds: ['s1'] });
    expect(sceneSelected[0]).toMatchObject({ label: 'Move selected scene…', request: 'Move selected scenes' });
    expect(sceneSelected[1].request).toBe("Who's in scene 1?");
    const h = createCorpusHarness(project);
    const who = h.session.send(sceneSelected[1].request);
    expect(who.kind).toBe('answer');
    expect(h.dispatchCount).toBe(0);

    const daySelected = violetSuggestions('production', project, NOW, 'days', 'manager', 0, { dayDate: '2026-12-21' });
    expect(daySelected[0].label).toContain('Brief');
    expect(daySelected[1].request).toBe('Prepare a call sheet checklist for 2026-12-21');
    expect(daySelected[2]).toMatchObject({ request: 'Add a note to 2026-12-21: ', prefill: true });
    const checklist = createCorpusHarness(project).session.send(daySelected[1].request);
    expect(checklist.kind).toBe('answer');

    const multi = violetSuggestions('schedule', project, NOW, undefined, undefined, 0, { sceneIds: ['s1', 's2'] });
    expect(multi[0].request).toBe('Move selected scenes');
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
