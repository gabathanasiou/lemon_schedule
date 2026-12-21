import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import {
  VIOLET_CORPUS, classifyCorpusEntry, createCorpusHarness, lastReplyOf, makeCorpusProject,
} from './violetCorpus';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — deterministic regression corpus and transcript harness (RM-511)', () => {
  it('keeps reviewed baseline routing and transcript expectations green', () => {
    for (const entry of VIOLET_CORPUS) {
      const interpreted = classifyCorpusEntry(entry);
      if (entry.intent) {
        expect(interpreted.intent, `${entry.id}: routing`).toBe(entry.intent);
      }
    }
    for (const entry of VIOLET_CORPUS) {
      if (!entry.kind && entry.writes === undefined) continue;
      const project = makeCorpusProject(`Corpus ${entry.id}`);
      const before = JSON.stringify(project);
      const h = createCorpusHarness(project);
      const reply = h.session.send(entry.input);
      if (entry.kind) expect(reply.kind, `${entry.id}: kind (${reply.text})`).toBe(entry.kind);
      if (entry.writes === 0) {
        expect(h.dispatchCount, `${entry.id}: zero writes`).toBe(0);
        expect(JSON.stringify(h.project), `${entry.id}: project unchanged`).toBe(before);
      }
      // The corpus harness always exposes a deterministic last reply.
      expect(lastReplyOf(h).text.length).toBeGreaterThan(0);
    }
  });

  it('records terse, reference and formula fixtures for later phases', () => {
    const areas = new Set(VIOLET_CORPUS.map(entry => entry.area));
    expect(areas.has('terse')).toBe(true);
    expect(areas.has('formula')).toBe(true);
    const fixture = makeCorpusProject();
    expect(fixture.castMembers.map(member => member.name)).toContain('MARA');
    expect(fixture.versions[0].rows.some(row => row.type === 'DAYBREAK')).toBe(true);
    expect(classifyCorpusEntry({ id: 'f', area: 'formula', input: 'evaluate @line-cam.Qty * 2' }).intent).toBe('calculate');
  });
});
