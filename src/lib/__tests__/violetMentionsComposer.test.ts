import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { makeCorpusProject } from './violetCorpus';
import { buildVioletQueryContext } from '../violet/query/context';
import { buildMentionCatalog, fieldMentionSuggestions, fieldsForMentionSubject } from '../violet/mentions/catalog';
import {
  activeMentionAt, applyFieldSuggestion, applyMentionSuggestion, approvedFieldSuggestions,
  arrowMentionSelection, editMention, fieldCompletionAt, isLiteralPayloadAt, mentionRanges,
  reconcileMentionBindings, validateMentionBindings,
} from '../violet/mentions/editing';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — headless mention editing (RM-522)', () => {
  it('detects active @ queries by namespace, ignores emails, and recognizes literal note/announcement payloads', () => {
    expect(activeMentionAt('day 1 @da', 10)).toMatchObject({ start: 6, end: 9, raw: 'da', query: 'da' });
    expect(activeMentionAt('@', 1)).toMatchObject({ start: 0, end: 1, raw: '', query: '' });
    expect(activeMentionAt('@line:Camera days', 17)).toMatchObject({ namespace: 'line', query: 'Camera days' });
    expect(activeMentionAt('@day:2', 6)).toMatchObject({ namespace: 'day', query: '2' });
    expect(activeMentionAt('mail sam@example.com', 20)).toBeNull();
    expect(activeMentionAt('@day:2 ', 7)).toBeNull();
    const literal = 'Add a note to Day 2: ping @sam';
    expect(isLiteralPayloadAt(literal, literal.length)).toBe(true);
    expect(isLiteralPayloadAt('Who is @cast:1?', 13)).toBe(false);
  });

  it('inserts bound mention tokens, drops bindings on manual edit and rejects stale targets', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    const catalog = buildMentionCatalog(ctx);
    const day = catalog.find(item => item.namespace === 'day' && item.id === '2026-12-22')!;
    const inserted = applyMentionSuggestion('call ', { start: 5, end: 5 }, day, project, 'scope-a');
    expect(inserted.text).toBe('call @day:2');
    expect(inserted.caret).toBe(inserted.text.length);
    expect(Object.keys(inserted.bindings)).toEqual(['@day:2']);
    expect(inserted.bindings['@day:2']).toMatchObject({ kind: 'day', id: '2026-12-22', projectId: project.id, scopeKey: 'scope-a' });

    const manuallyEdited = 'call @day:22 ';
    expect(reconcileMentionBindings(manuallyEdited, inserted.bindings)).toEqual({});
    const pasted = applyMentionSuggestion('@cast:1 ', { start: 0, end: 0 }, catalog.find(item => item.namespace === 'cast')!, project, 'scope-a');
    expect(pasted.bindings['@cast:1']).toBeTruthy();

    expect(validateMentionBindings('call @day:2 ', inserted.bindings, project, 'scope-a')).toMatchObject({ ok: true });
    const wrongScope = validateMentionBindings('call @day:2 ', inserted.bindings, project, 'scope-b');
    expect(wrongScope.ok).toBe(false);
    expect(wrongScope.invalid[0].reason).toContain('another project or view');
    const afterDayChange = { ...project, calendarVersions: project.calendarVersions, versions: project.versions.map((version, i) => i === 0 ? { ...version, rows: version.rows.slice(0, 3) } : version) };
    const removed = validateMentionBindings('call @day:2 ', inserted.bindings, afterDayChange, 'scope-a');
    expect(removed.ok).toBe(false);
    expect(removed.invalid.length).toBe(1);
  });

  it('removes mentions atomically with Backspace/Delete, steps arrows over them and removes bindings', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    const catalog = buildMentionCatalog(ctx);
    const scene = catalog.find(item => item.namespace === 'scene')!;
    const inserted = applyMentionSuggestion('check ', { start: 6, end: 6 }, scene, project, 'scope-a');
    const text = inserted.text.trimEnd();
    expect(text).toContain(scene.token);
    const ranges = mentionRanges(text, inserted.bindings);
    expect(ranges.filter(range => range.bound)).toHaveLength(1);
    const atEnd = text.length;
    const back = editMention(text, atEnd, atEnd, 'Backspace', inserted.bindings);
    expect(back?.text).toBe('check ');
    expect(back?.bindings).toEqual({});
    const atStart = text.indexOf(scene.token);
    const del = editMention(text, atStart, atStart, 'Delete', inserted.bindings);
    expect(del?.text).toBe('check ');
    expect(editMention(text, 2, 2, 'Backspace', inserted.bindings)).toBeNull();
    const arrow = arrowMentionSelection(text, atEnd, atEnd, 'ArrowLeft', false, inserted.bindings);
    expect(arrow).toEqual({ start: atStart, end: atStart });
    const shift = arrowMentionSelection(text, atStart, atStart, 'ArrowRight', true, inserted.bindings);
    expect(shift).toEqual({ start: atStart, end: atEnd });
  });

  it('offers only approved/disclosed scoped fields after a bound `.` and serializes approved phrases', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    const catalog = buildMentionCatalog(ctx);
    const scene = catalog.find(item => item.namespace === 'scene' && item.id === 's1')!;
    const inserted = applyMentionSuggestion('', { start: 0, end: 0 }, scene, project, 'scope-a');
    const baseText = inserted.text.trimEnd();
    const withDot = `${baseText}.`;
    const fieldQuery = fieldCompletionAt(withDot, withDot.length, inserted.bindings);
    expect(fieldQuery).toMatchObject({ baseToken: '@scene:1', query: '' });
    const allFields = fieldsForMentionSubject(ctx, 'scene');
    const options = approvedFieldSuggestions(allFields, inserted.bindings['@scene:1'], '');
    expect(options.some(field => field.key === 'pageCount')).toBe(true);
    expect(options.some(field => field.key === 'location')).toBe(true);
    expect(options.some(field => /phone|email|rate|notes/i.test(field.key + field.label))).toBe(false);
    expect(options.some(field => field.key === 'dayCallTime')).toBe(false);
    const pageCount = options.find(field => field.key === 'pageCount')!;
    const applied = applyFieldSuggestion(withDot, { start: fieldQuery!.start, end: fieldQuery!.end }, pageCount);
    expect(applied.text).toBe('@scene:1.pageCount');
    expect(approvedFieldSuggestions(allFields, inserted.bindings['@scene:1'], 'page').every(field => /page/i.test(field.label + field.key))).toBe(true);

    // Disclosure still governs field suggestions for every catalog entry.
    const mentionFields = fieldMentionSuggestions(ctx);
    expect(mentionFields.some(field => ['cast:castPhone', 'cast:castRate', 'days:dayNoteList'].includes(field.id))).toBe(false);
  });
});
