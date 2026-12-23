import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { buildVioletQueryContext } from '../violet/query/context';
import { buildMentionCatalog, fieldMentionSuggestions, fieldsForMentionSubject } from '../violet/mentions/catalog';
import { splitMentionDisplay } from '../violet/mentions/display';
import { chipKeyPlainText, fieldChipKey, plainTextToChipKeys, plainToEditorHtml, splitFieldChipKey } from '../violet/mentions/richTokens';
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
    expect(activeMentionAt('@day 1', 6)).toMatchObject({ namespace: 'day', query: '1' });
    expect(activeMentionAt('@day', 4)).toMatchObject({ namespace: 'day', query: '' });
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
    expect(inserted.text).toBe('call @day:2 ');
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

  it('answers bare built-in/custom category queries and keeps custom category icons addressable in mention metadata', () => {
    const project = makeCorpusProject();
    project.customCategories = [{ key: 'drones', label: 'Drones', icon: 'Car', multiValue: true }];
    project.breakdownElements = {
      ...project.breakdownElements,
      drones: [{ id: 'drone-1', name: 'DRONE A', boardId: '1' }],
    } as never;
    const h = createCorpusHarness(project);
    const props = h.session.send('props');
    expect(props.kind).toBe('answer');
    expect(props.text).toContain('Props');
    expect(props.card?.kind).toBe('collection');
    const custom = h.session.send('Drones');
    expect(custom.kind).toBe('answer');
    expect(custom.text).toContain('Drones');
    expect(custom.card?.kind === 'collection' && custom.card.title).toBe('Drones · Category');
    expect(custom.card?.icon).toBe('Car');
    const ctx = buildVioletQueryContext(project);
    const drone = buildMentionCatalog(ctx).find(item => item.category === 'drones');
    expect(drone).toMatchObject({ namespace: 'element', category: 'drones', group: 'Drones' });
    expect(project.customCategories?.[0].icon).toBe('Car');
    expect(h.dispatchCount).toBe(0);
  });

  it('uses category icons on category/element reply cards and keeps which scenes/which days scoped to the last subject', () => {
    const project = makeCorpusProject();
    project.customCategories = [{ key: 'drones', label: 'Drones', icon: 'Car', multiValue: true }];
    project.breakdownElements = {
      ...project.breakdownElements,
      drones: [{ id: 'drone-1', name: 'DRONE A', boardId: '1' }],
    } as never;
    const h = createCorpusHarness(project);
    const prop = h.session.send('prop 7');
    expect(prop.kind).toBe('answer');
    expect(prop.card?.icon).toBe('props');
    const scenes = h.session.send('which scenes');
    expect(scenes.kind).toBe('answer');
    expect(scenes.text).toContain('GUN appears in 1 scene');
    expect(scenes.card?.kind).toBe('collection');
    const days = h.session.send('which days');
    expect(days.kind).toBe('answer');
    expect(days.text).toContain('GUN works on 1 shoot day');
    expect(days.card?.kind).toBe('collection');

    const cast = createCorpusHarness(makeCorpusProject());
    expect(cast.session.send('cast 1').kind).toBe('answer');
    expect(cast.session.send('which scenes').text).toContain('appears in 2 scenes');
    expect(cast.session.send('which days').text).toContain('works on 1 shoot day');

    const day = createCorpusHarness(makeCorpusProject());
    expect(day.session.send('day 1').kind).toBe('answer');
    const dayScenes = day.session.send('which scenes');
    expect(dayScenes.kind).toBe('answer');
    expect(dayScenes.text).toContain('has 2 scenes scheduled');
    const allDays = createCorpusHarness(makeCorpusProject()).session.send('which days');
    expect(allDays.kind).toBe('answer');
    expect(allDays.text).toContain('shoot day');
    expect(h.dispatchCount + cast.dispatchCount + day.dispatchCount).toBe(0);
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
    expect(applied.text).toBe('@scene:1.pageCount ');
    expect(approvedFieldSuggestions(allFields, inserted.bindings['@scene:1'], 'page').every(field => /page/i.test(field.label + field.key))).toBe(true);

    // Disclosure still governs field suggestions for every catalog entry.
    const mentionFields = fieldMentionSuggestions(ctx);
    expect(mentionFields.some(field => ['cast:castPhone', 'cast:castRate', 'days:dayNoteList'].includes(field.id))).toBe(false);
  });

  it('validates duplicate/renamed/renumbered tokens, field suffixes and resolves pasted unbound tokens', () => {
    const plain = makeCorpusProject();
    // Pasted/typed tokens are resolved and validated instead of running raw.
    const pasted = validateMentionBindings('check @scene:1 ', {}, plain, 'scope-a');
    expect(pasted.ok).toBe(true);
    expect(pasted.bindings['@scene:1']).toMatchObject({ kind: 'scene', id: 's1' });
    const unknown = validateMentionBindings('check @scene:999 ', {}, plain, 'scope-a');
    expect(unknown.ok).toBe(false);
    const pastedField = validateMentionBindings('@day:2.dayDate ', {}, plain, 'scope-a');
    expect(pastedField.ok).toBe(true);
    expect(pastedField.bindings['@day:2']).toMatchObject({ kind: 'day', id: '2026-12-22' });
    expect(validateMentionBindings('@day:2.bogus ', {}, plain, 'scope-a').ok).toBe(false);
    const literalDocument = validateMentionBindings('check @scene:1 ', {}, plain, 'scope-a');

    const project = makeCorpusProject();
    project.scenes[4].sceneNumber = '1'; // duplicate scene number with s1
    const ctx = buildVioletQueryContext(project);
    const catalog = buildMentionCatalog(ctx);
    const scenes = catalog.filter(item => item.namespace === 'scene');
    const sceneTokens = new Set(scenes.map(item => item.token));
    expect(sceneTokens.size).toBe(scenes.length);
    expect(scenes.find(item => item.id === 's1')!.token).toBe('@scene:s1');
    expect(scenes.find(item => item.id === 's5')!.token).toBe('@scene:s5');
    const s1 = scenes.find(item => item.id === 's1')!;
    const inserted = applyMentionSuggestion('check ', { start: 6, end: 6 }, s1, project, 'scope-a');
    expect(validateMentionBindings(`${inserted.text.trimEnd()} location`, inserted.bindings, project, 'scope-a').ok).toBe(true);
    const badField = validateMentionBindings(`${inserted.text.trimEnd()}.bogus`, inserted.bindings, project, 'scope-a');
    expect(badField.ok).toBe(false);
    expect(badField.invalid[0].token).toBe('@scene:s1.bogus');
    const goodField = validateMentionBindings(`${inserted.text.trimEnd()}.pageCount`, inserted.bindings, project, 'scope-a');
    expect(goodField.ok).toBe(true);
    const ambiguous = validateMentionBindings('check @scene:1 ', {}, project, 'scope-a');
    expect(ambiguous.ok).toBe(false); // duplicate number 1 now ambiguous
    expect(literalDocument.ok).toBe(true);

    // SQLite-style custom category tokens resolve too.
    project.customCategories = [{ key: 'drones', label: 'Drones', icon: 'Car', multiValue: true }];
    project.breakdownElements = { ...project.breakdownElements, drones: [{ id: 'drone-1', name: 'DRONE A', boardId: '1' }] } as never;
    (project.scenes[0] as any).drones = 'DRONE A';
    const customCatalog = buildMentionCatalog(buildVioletQueryContext(project));
    const drone = customCatalog.find(item => item.category === 'drones')!;
    expect(drone.token).toBe('@element:drones:1');
    const h = createCorpusHarness(project);
    expect(h.session.send(`${drone.token} scenes`).kind).toBe('answer');
    const customValid = validateMentionBindings(`${drone.token} `, {}, project, 'scope-a');
    expect(customValid.ok).toBe(true);

    // Renaming the target after insertion invalidates the binding.
    const renamedProject = makeCorpusProject();
    const crewCatalog = buildMentionCatalog(buildVioletQueryContext(renamedProject));
    const person = crewCatalog.find(item => item.namespace === 'crew' && item.id === 'c2')!;
    const crewInserted = applyMentionSuggestion('', { start: 0, end: 0 }, person, renamedProject, 'scope-a');
    expect(validateMentionBindings(crewInserted.text, crewInserted.bindings, renamedProject, 'scope-a').ok).toBe(true);
    renamedProject.crew = { ...renamedProject.crew, cameraOperator: [{ id: 'c2', name: 'RENAMED TWO' }] } as never;
    const afterRename = validateMentionBindings(crewInserted.text, crewInserted.bindings, renamedProject, 'scope-a');
    expect(afterRename.ok).toBe(false);
  });

  it('renders submitted mention tokens as readable chips in the user bubble', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    const day = buildMentionCatalog(ctx).find(item => item.namespace === 'day')!;
    const field = fieldsForMentionSubject(ctx, 'day').find(item => item.key === 'dayDate')!;
    const parts = splitMentionDisplay(`check ${day.token}.${field.key} please`, project);
    expect(parts[0]).toEqual({ kind: 'text', text: 'check ' });
    expect(parts[1]).toMatchObject({ kind: 'chip', label: day.label });
    expect(parts[2]).toMatchObject({ kind: 'chip', label: field.label, nested: true });
    expect(parts[3]).toEqual({ kind: 'text', text: ' please' });
    expect(splitMentionDisplay('Brief me on 2026-12-22', project)).toEqual([{ kind: 'text', text: 'Brief me on 2026-12-22' }]);
  });

  it('follows a day subject with which props/crew/cast/scenes follow-ups', () => {
    const project = makeCorpusProject();
    project.customCategories = [{ key: 'drones', label: 'Drones', icon: 'Car', multiValue: true }];
    project.breakdownElements = { ...project.breakdownElements, drones: [{ id: 'drone-1', name: 'DRONE A', boardId: '1' }] } as never;
    (project.scenes[0] as any).drones = 'DRONE A';
    const h = createCorpusHarness(project);
    expect(h.session.send('Day 1').kind).toBe('answer');
    const props = h.session.send('which props');
    expect(props.kind).toBe('answer');
    expect(props.text).toContain('GUN');
    const crew = h.session.send('which crew');
    expect(crew.kind).toBe('answer');
    expect(crew.text).toMatch(/crew member|scheduled/);
    const cast = h.session.send('which cast');
    expect(cast.kind).toBe('answer');
    expect(cast.text).toContain('cast member');
    const drones = h.session.send('which Drones');
    expect(drones.kind).toBe('answer');
    expect(drones.text).toContain('DRONE A');
    expect(h.session.send('which scenes').text).toContain('has 2 scenes scheduled');
    expect(h.dispatchCount).toBe(0);

    const callDay = createCorpusHarness(makeCorpusProject());
    expect(callDay.session.send('Day 2 call').text).toContain('7:30 AM');
    const dayTwoProps = callDay.session.send('which props');
    expect(dayTwoProps.kind).toBe('answer');
    expect(dayTwoProps.text).toContain('No props');
    expect(callDay.dispatchCount).toBe(0);
  });

  it('supports cast field completion, whitespace-before-dot collapse and hard literal-payload recognition', () => {
    const project = makeCorpusProject();
    const ctx = buildVioletQueryContext(project);
    const catalog = buildMentionCatalog(ctx);
    const cast = catalog.find(item => item.namespace === 'cast' && item.id === '1')!;
    const inserted = applyMentionSuggestion('', { start: 0, end: 0 }, cast, project, 'scope-a');
    const baseText = inserted.text.trimEnd();
    const withDot = `${baseText}.cast`;
    const fieldQuery = fieldCompletionAt(withDot, withDot.length, inserted.bindings)!;
    expect(fieldQuery.binding).toMatchObject({ kind: 'element', category: 'cast' });
    const fields = fieldsForMentionSubject(ctx, fieldQuery.binding.kind, fieldQuery.binding.category);
    const approved = approvedFieldSuggestions(fields, fieldQuery.binding, 'cast');
    expect(approved.some(field => field.key === 'castPerformer')).toBe(true);
    const performer = approved.find(field => field.key === 'castPerformer')!;
    const applied = applyFieldSuggestion(withDot, { start: fieldQuery.start, end: fieldQuery.end }, performer);
    expect(applied.text).toBe('@cast:1.castPerformer ');
    expect(validateMentionBindings(applied.text, inserted.bindings, project, 'scope-a').ok).toBe(true);
    const spacedDot = `${baseText} .`;
    const spacedQuery = fieldCompletionAt(spacedDot, spacedDot.length, inserted.bindings)!;
    expect(spacedQuery.start).toBe(baseText.length);
    expect(applyFieldSuggestion(spacedDot, { start: spacedQuery.start, end: spacedQuery.end }, performer).text)
      .toBe('@cast:1.castPerformer ');

    for (const payload of [
      'Add a note to Day 2: evaluate @line:1.Qty * 2',
      'Put a note on Day 2 ping @sam',
      'Prepare a day location draft for Day 2: @scene:1',
      'Draft an announcement for Day 2: @day:2 call is 7:30',
    ]) {
      expect(isLiteralPayloadAt(payload, payload.length), payload).toBe(true);
    }
    expect(isLiteralPayloadAt('Add a note', 10)).toBe(false);
  });
  it('round-trips kit token chip keys to plain mention text for submission', () => {
    const attr = fieldChipKey('@day:2', 'dayCallTime');
    expect(splitFieldChipKey(attr)).toEqual({ base: '@day:2', fieldKey: 'dayCallTime' });
    expect(chipKeyPlainText(attr)).toBe('.dayCallTime');
    const decoded = plainTextToChipKeys(`call {{@day:2}}${`{{${attr}}}`} please`);
    expect(decoded).toEqual({
      plain: 'call @day:2.dayCallTime please',
      keys: ['@day:2', attr],
    });
    expect(plainToEditorHtml('a < b & c')).toBe('<p>a &lt; b &amp; c</p>');
    expect(plainTextToChipKeys('{{yes}} {{apply}}').plain).toBe('{{yes}} {{apply}}');
    expect(plainTextToChipKeys('{{yes}}', key => key === 'yes').keys).toEqual(['yes']);
  });
});
