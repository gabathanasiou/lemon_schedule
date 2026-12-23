import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { buildVioletQueryContext } from '../violet/query/context';
import { buildMentionCatalog, fieldMentionSuggestions, fieldsForMentionSubject } from '../violet/mentions/catalog';
import { parseMentionQuery, resolveBoundMention, searchMentions, searchMentionsWithCounts, suggestionToBinding } from '../violet/mentions/search';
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
    expect(parseMentionQuery('@day')).toEqual({ namespace: 'day', query: '' });
    expect(parseMentionQuery('@day 1')).toEqual({ namespace: 'day', query: '1' });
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

  it('round-trips every catalog namespace, qualifies field tokens uniquely and rejects forged or denied field bindings', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    const catalog = buildMentionCatalog(ctx);
    const fields = fieldMentionSuggestions(ctx);
    const fieldTokens = fields.map(field => field.token);
    expect(new Set(fieldTokens).size).toBe(fieldTokens.length);
    expect(fields.every(field => /^@field:[^\s]+\.[^\s]+$/.test(field.token))).toBe(true);
    const h = createCorpusHarness(project);
    const seen = new Set<string>();
    for (const item of catalog) {
      if (seen.has(item.namespace)) continue;
      seen.add(item.namespace);
      const reply = h.session.send(item.token);
      expect(reply.kind, `${item.namespace}:${item.token}`).toBe('answer');
    }
    for (const namespace of ['crew', 'location', 'line', 'account', 'global']) {
      expect(seen.has(namespace as any), namespace).toBe(true);
    }
    const field = fields.find(entry => entry.id === 'scenes:pageCount')!;
    const fieldReply = h.session.send(field.token);
    expect(fieldReply.kind).toBe('answer');
    expect(fieldReply.text).toContain('scenes:pageCount');

    const fieldBinding = suggestionToBinding(field, project, 'scope-a');
    expect(resolveBoundMention(fieldBinding, project, 'scope-a')).toMatchObject({ ok: true });
    const forged = { ...fieldBinding, id: 'cast:castRateCents', label: 'Rate (numeric)', extra: { scope: 'cast', key: 'castRateCents' } };
    expect(resolveBoundMention(forged, project, 'scope-a')).toMatchObject({ ok: false });
    const hidden = { ...fieldBinding, id: 'days:dayNoteList', label: 'Note List', extra: { scope: 'days', key: 'dayNoteList' } };
    expect(resolveBoundMention(hidden, project, 'scope-a')).toMatchObject({ ok: false });
    const nonsense = { ...fieldBinding, id: 'nonsense:bogus', label: 'Bogus', extra: { scope: 'nonsense', key: 'bogus' } };
    expect(resolveBoundMention(nonsense, project, 'scope-a')).toMatchObject({ ok: false });
    const mismatched = { ...fieldBinding, extra: { scope: 'days', key: 'pageCount' } };
    expect(resolveBoundMention(mismatched, project, 'scope-a')).toMatchObject({ ok: false });
    expect(h.dispatchCount).toBe(0);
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
  it('balances bare @ results across groups instead of letting one long group crowd out categories', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    const balanced = searchMentionsWithCounts('@', { ctx, limit: 10, balanced: true, perGroup: 2 });
    const groups = new Set(balanced.items.map(item => item.group));
    expect(groups.size).toBeGreaterThan(3);
    expect(balanced.items.filter(item => item.namespace === 'day').length).toBeLessThanOrEqual(2);
    expect(balanced.counts.Days).toBeGreaterThanOrEqual(3);
  });
});
