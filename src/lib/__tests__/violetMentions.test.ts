import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { buildVioletQueryContext } from '../violet/query/context';
import { buildMentionCatalog, fieldMentionSuggestions, fieldsForMentionSubject } from '../violet/mentions/catalog';
import { parseMentionQuery, resolveBoundMention, searchMentions, suggestionToBinding } from '../violet/mentions/search';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — headless mention catalog, search and typed query bindings (RM-517/518)', () => {
  it('builds a project mention catalog with canonical identities and disclosure-filtered fields', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    const catalog = buildMentionCatalog(ctx);
    expect(catalog.some(item => item.namespace === 'day' && item.label.includes('Day 1'))).toBe(true);
    expect(catalog.some(item => item.namespace === 'scene' && item.label.includes('Scene 1'))).toBe(true);
    expect(catalog.some(item => item.namespace === 'cast' && item.label.includes('MARA'))).toBe(true);
    expect(catalog.some(item => item.namespace === 'prop' && item.label.includes('GUN'))).toBe(true);
    expect(catalog.some(item => item.namespace === 'set' && item.label.includes('ROOFTOP'))).toBe(true);
    expect(catalog.some(item => item.namespace === 'crew' && item.label.includes('CAM TWO'))).toBe(true);
    expect(catalog.some(item => item.namespace === 'role' && item.label === 'Director')).toBe(true);
    expect(catalog.some(item => item.namespace === 'dept' && item.id === 'Camera')).toBe(true);
    expect(catalog.some(item => item.namespace === 'location' && item.label === 'STAGE A')).toBe(true);
    expect(catalog.some(item => item.namespace === 'line' && item.label === 'Camera days')).toBe(true);
    expect(catalog.some(item => item.namespace === 'account' && item.label.includes('Camera'))).toBe(true);
    expect(catalog.some(item => item.namespace === 'global' && item.label === 'CONTINGENCY')).toBe(true);

    const fields = fieldMentionSuggestions(ctx);
    expect(fields.some(field => field.id === 'scenes:pageCount')).toBe(true);
    expect(fields.some(field => field.id === 'document:pageCount')).toBe(false);
    expect(fields.some(field => /phone|email/i.test(field.label))).toBe(false);
    expect(fields.some(field => /rate/i.test(field.label) && (field.extra?.scope === 'cast' || field.extra?.scope === 'crew'))).toBe(false);
    const castFields = fieldsForMentionSubject(ctx, 'cast');
    expect(castFields.some(field => field.key === 'castPerformer')).toBe(true);
    expect(castFields.some(field => field.key === 'castPhone' || field.key === 'castRate')).toBe(false);
  });

  it('searches by namespace and turns a suggestion into a validated scope-bound ref', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    expect(parseMentionQuery('@scene:12')).toEqual({ namespace: 'scene', query: '12' });
    expect(parseMentionQuery('@prop:GUN')).toEqual({ namespace: 'prop', query: 'GUN' });
    expect(searchMentions('@scene:1', { ctx }).some(item => item.namespace === 'scene' && item.label.includes('Scene 1'))).toBe(true);
    expect(searchMentions('director', { ctx, namespace: 'role' })[0]).toMatchObject({ namespace: 'role', label: 'Director' });
    expect(searchMentions('camera', { ctx, namespace: 'dept' })[0]).toMatchObject({ namespace: 'dept', id: 'Camera' });
    const suggestion = searchMentions('@cast:MARA', { ctx })[0];
    expect(suggestion.namespace).toBe('cast');
    const binding = suggestionToBinding(suggestion, project, 'scope-a');
    expect(resolveBoundMention(binding, project, 'scope-a')).toMatchObject({ ok: true });
    expect(resolveBoundMention(binding, project, 'scope-b')).toMatchObject({ ok: false });
    const stale = { ...project, scenes: project.scenes.filter(scene => scene.id !== 's1') };
    const sceneBinding = suggestionToBinding(searchMentions('@scene:1', { ctx })[0], project, 'scope-a');
    expect(resolveBoundMention(sceneBinding, stale, 'scope-a')).toMatchObject({ ok: false });
  });

  it('accepts typed mention forms in plain-text read queries equivalently', () => {
    const h = createCorpusHarness(makeCorpusProject());
    for (const [mention, plain] of [
      ['@day:2 call', 'day 2 call'],
      ['@scene:1 location', 'scene 1 location'],
      ['@cast:1 rate', 'cast 1 rate'],
      ['@prop:7', 'prop 7'],
    ]) {
      const a = h.session.send(mention);
      const b = h.session.send(plain);
      expect(a.kind, mention).toBe(b.kind);
      expect(a.text, mention).toBe(b.text);
      expect(h.dispatchCount).toBe(0);
    }
  });
});
