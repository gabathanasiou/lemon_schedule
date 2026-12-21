import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { buildVioletQueryContext } from '../violet/query/context';
import { buildMentionCatalog } from '../violet/mentions/catalog';
import { applyMentionSuggestion } from '../violet/mentions/editing';
import { reconcileFormulaBindings } from '../violet/mentions/formulaAdapter';
import { resolveFriendlyLineRefs } from '../violet/budgetQuery';
import {
  applyFormulaMenuItem, buildFormulaCompletionContext, buildFormulaMenuModel, formulaRangesFor,
  isFormulaComposerText, serializeFormulaComposerText, splitFormulaText, type PendingFormulaBase,
} from '../violet/mentions/formulaAdapter';
import {
  formulaRefArrowSelection, formulaRefBackspace, formulaRefDelete, formulaRefForSelection,
} from '../budget/formulaRefEditing';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

describe('Violet — formula mode autocomplete and reference editing (RM-523)', () => {
  it('builds completion context from the shared formula book/line picker and detects formula mode', () => {
    const project = makeCorpusProject();
    const ctx = buildFormulaCompletionContext(project);
    expect(ctx.knownLineIds.has('line-cam')).toBe(true);
    expect(ctx.targets[0]).toMatchObject({ id: 'line-cam', description: 'Camera days' });
    expect(ctx.labels['line-cam']).toBe('Camera days');
    expect(ctx.book.some(entry => entry.kind === 'system' && entry.key === 'SHOOT_DAYS')).toBe(true);
    expect(ctx.book.some(entry => entry.kind === 'project' && entry.key === 'CONTINGENCY')).toBe(true);
    expect(ctx.book.some(entry => entry.kind === 'function' && entry.key === 'ROUND')).toBe(true);

    expect(isFormulaComposerText('Evaluate @Camera days.Qty * 2')).toBe(true);
    expect(isFormulaComposerText('= SHOOT_DAYS + 2')).toBe(true);
    expect(isFormulaComposerText('@Camera days.Total')).toBe(true);
    expect(isFormulaComposerText('SHOOT_DAYS', true)).toBe(true);
    expect(isFormulaComposerText('What is Day 1 call?')).toBe(false);
    expect(splitFormulaText('evaluate SHOOT_DAYS + 2')).toMatchObject({ command: 'evaluate', expression: 'SHOOT_DAYS + 2' });
    expect(splitFormulaText('= 2 + 2')).toMatchObject({ leadingEquals: true, expression: '2 + 2' });
  });

  it('completes globals/functions and line→property references, serializes canonical ids and preserves formula evaluation', () => {
    const project = makeCorpusProject();
    const ctx = buildFormulaCompletionContext(project);
    const book = buildFormulaMenuModel({ text: 'evaluate ', caret: 9, context: ctx });
    expect(book?.mode).toBe('book');
    expect(book?.items.some(item => item.label === 'SHOOT_DAYS')).toBe(true);
    expect(book?.items.some(item => item.label === 'CONTINGENCY')).toBe(true);
    const typedBook = buildFormulaMenuModel({ text: 'evaluate SH', caret: 11, context: ctx });
    expect(typedBook?.items[0]?.label).toBe('SHOOT_DAYS');
    const bookApplied = applyFormulaMenuItem({
      text: 'evaluate SH', caret: 11, bindings: {}, context: ctx, item: typedBook!.items[0],
    });
    expect(bookApplied.text).toBe('evaluate SHOOT_DAYS');

    const lineMenu = buildFormulaMenuModel({ text: 'evaluate @Cam', caret: 14, context: ctx });
    expect(lineMenu?.mode).toBe('line');
    expect(lineMenu?.items.some(item => item.label === 'Camera days')).toBe(true);
    const lineItem = lineMenu!.items.find(item => item.label === 'Camera days')!;
    const afterLine = applyFormulaMenuItem({
      text: 'evaluate @Cam', caret: 14, bindings: {}, context: ctx, item: lineItem,
    });
    expect(afterLine.text).toBe('evaluate @Camera days.');
    expect(afterLine.pendingBase).toEqual({ base: '@Camera days', lineId: 'line-cam' });
    const caret = afterLine.caret;
    const propertyMenu = buildFormulaMenuModel({
      text: afterLine.text, caret, context: ctx, bindings: afterLine.bindings, pendingBase: afterLine.pendingBase,
    });
    expect(propertyMenu?.mode).toBe('property');
    expect(propertyMenu?.items.map(item => item.label)).toEqual(['Qty', 'Rate', 'Mult', 'Total']);
    const rate = propertyMenu!.items.find(item => item.label === 'Rate')!;
    const afterProperty = applyFormulaMenuItem({
      text: afterLine.text, caret, bindings: afterLine.bindings, pendingBase: afterLine.pendingBase, context: ctx, item: rate,
    });
    expect(afterProperty.text).toBe('evaluate @Camera days.Rate');
    expect(afterProperty.bindings['@Camera days.Rate']).toBe('line-cam');
    expect(afterProperty.pendingBase).toBeNull();
    const serialized = serializeFormulaComposerText({ text: afterProperty.text, bindings: afterProperty.bindings, context: ctx });
    expect(serialized).toMatchObject({ ok: true, text: 'evaluate @line-cam.Rate', canonical: '@line-cam.Rate' });

    const friendly = serializeFormulaComposerText({ text: 'Evaluate @Camera days.Qty * 2', bindings: {}, context: ctx });
    expect(friendly).toMatchObject({ ok: true, text: 'Evaluate @line-cam.Qty * 2' });
    const h = createCorpusHarness(project);
    expect(h.session.send(friendly.ok ? friendly.text : '').kind).toBe('answer');
    expect(h.session.send('Evaluate @Camera days.Qty * 2').kind).toBe('answer');
    expect(h.session.send('Evaluate @line-cam.Total * 2').text).toContain('2,000');
    expect(h.dispatchCount).toBe(0);
  });

  it('refuses unresolved/unknown references clearly and never resolves report-token syntax', () => {
    const project = makeCorpusProject();
    const ctx = buildFormulaCompletionContext(project);
    const unknownLine = serializeFormulaComposerText({ text: 'evaluate @Missing line.Qty * 2', bindings: {}, context: ctx });
    expect('error' in unknownLine).toBe(true);
    if ('error' in unknownLine) expect(unknownLine.error).toMatch(/Unresolved line reference|Unknown line property|Unknown or edited line reference/);
    const badProperty = serializeFormulaComposerText({ text: 'evaluate @Camera days.Bogus', bindings: {}, context: ctx });
    expect('error' in badProperty).toBe(true);
    if ('error' in badProperty) expect(badProperty.error).toMatch(/Unknown or edited line reference|Unknown line property/);
    expect(serializeFormulaComposerText({ text: 'evaluate = ', bindings: {}, context: ctx }).ok).toBe(false);
    const reportToken = buildFormulaMenuModel({ text: 'evaluate {{secretField}}', caret: 23, context: ctx });
    expect(reportToken).toBeNull();
    const reportSerialized = serializeFormulaComposerText({ text: 'evaluate {{secretField}}', bindings: {}, context: ctx });
    if (reportSerialized.ok) expect(reportSerialized.canonical).not.toContain('lookup.');
  });

  it('steps over full references atomically (arrows/Shift, Backspace peel/remove, Delete, Enter property picker)', () => {
    const project = makeCorpusProject();
    const ctx = buildFormulaCompletionContext(project);
    const bindings = { '@Camera days.Qty': 'line-cam' };
    const text = 'evaluate @Camera days.Qty * 2';
    const ranges = formulaRangesFor(text, ctx, bindings);
    expect(ranges).toHaveLength(1);
    expect(ranges[0]).toMatchObject({ base: '@Camera days', lineId: 'line-cam', property: 'Qty' });
    const start = ranges[0].start;
    const end = ranges[0].end;
    expect(formulaRefArrowSelection(ranges, { start: end, end }, 'ArrowLeft', false)).toEqual({ start, end: start });
    expect(formulaRefArrowSelection(ranges, { start, end: start }, 'ArrowRight', false)).toEqual({ start: end, end });
    expect(formulaRefArrowSelection(ranges, { start, end: start }, 'ArrowRight', true)).toEqual({ start, end });
    expect(formulaRefForSelection(ranges, { start, end })).toBeTruthy();
    expect(formulaRefForSelection(ranges, { start, end: end - 1 })).toBeNull();
    const owners = { '@Camera days': 'line-cam' };
    const peeled = formulaRefBackspace(text, ranges, end, owners);
    expect(peeled?.draft).toBe('evaluate @Camera days. * 2');
    expect(peeled?.selection.start).toBe(start + '@Camera days'.length + 1);
    const removed = formulaRefBackspace('evaluate @Camera days. * 2', formulaRangesFor('evaluate @Camera days. * 2', ctx, bindings), start + '@Camera days'.length + 1, owners);
    expect(removed?.draft).toBe('evaluate  * 2');
    const deleted = formulaRefDelete(text, ranges, { start, end: start });
    expect(deleted?.draft).toBe('evaluate  * 2');
  });

  it('keeps typed mention fields and existing formula syntax equivalent in session reads/evals', () => {
    const project = makeCorpusProject();
    const h = createCorpusHarness(project);
    const ctx = buildVioletQueryContext(project);
    const scene = buildMentionCatalog(ctx).find(item => item.namespace === 'scene' && item.id === 's1')!;
    const inserted = applyMentionSuggestion('', { start: 0, end: 0 }, scene, project, 'scope-a');
    const text = `${inserted.text.trimEnd()}.location`;
    const reply = h.session.send(text);
    expect(reply.kind).toBe('answer');
    expect(reply.text).toContain('STAGE A');
    const day = h.session.send('@day:2.dayCallTime');
    expect(day.kind).toBe('answer');
    expect(day.text).toContain('7:30 AM');
    const performer = h.session.send('@cast:1.castPerformer');
    expect(performer.kind).toBe('answer');
    expect(performer.text).toContain('Ada One');
    const pending: PendingFormulaBase = { base: '@Camera days', lineId: 'line-cam' };
    expect(pending.lineId).toBe('line-cam');
    expect(h.dispatchCount).toBe(0);
  });

  it('completes canonical @lineId properties, validates stale bindings and blocks deleted canonical ids', () => {
    const project = makeCorpusProject();
    const ctx = buildFormulaCompletionContext(project);
    const propertyMenu = buildFormulaMenuModel({ text: 'evaluate @line-cam.', caret: 19, context: ctx, bindings: {}, pendingBase: null });
    expect(propertyMenu?.mode).toBe('property');
    expect(propertyMenu?.items.map(item => item.label)).toEqual(['Qty', 'Rate', 'Mult', 'Total']);
    const rateItem = propertyMenu!.items.find(item => item.label === 'Rate')!;
    const applied = applyFormulaMenuItem({ text: 'evaluate @line-cam.', caret: 19, bindings: {}, context: ctx, item: rateItem });
    expect(applied.text).toBe('evaluate @line-cam.Rate');
    expect(applied.bindings['@line-cam.Rate']).toBe('line-cam');
    expect(serializeFormulaComposerText({ text: applied.text, bindings: applied.bindings, context: ctx }))
      .toMatchObject({ ok: true, canonical: '@line-cam.Rate' });

    // A surviving line whose description equals the deleted id must not be
    // resolved from a canonical @line-cam.Property reference.
    const survivor = {
      ...project.budget!.versions[0].lines[0],
      id: 'line-other',
      description: 'line-cam',
    };
    const after = {
      ...project,
      budget: {
        ...project.budget!,
        versions: project.budget!.versions.map((version, index) => index === 0
          ? { ...version, lines: [survivor] }
          : version),
      },
    };
    const staleCtx = buildFormulaCompletionContext(after);
    const staleBinding = serializeFormulaComposerText({
      text: 'evaluate @Camera days.Qty * 2',
      bindings: { '@Camera days.Qty': 'line-cam' },
      context: staleCtx,
    });
    expect(staleBinding.ok).toBe(false);
    const canonicalDeleted = serializeFormulaComposerText({ text: 'evaluate @line-cam.Qty * 2', bindings: {}, context: staleCtx });
    expect(canonicalDeleted.ok).toBe(false);
    if ('error' in canonicalDeleted) expect(canonicalDeleted.error).toContain('line-cam');
    expect(resolveFriendlyLineRefs('@line-cam.Qty * 2', after).ok).toBe(false);
    expect(resolveFriendlyLineRefs('@Camera days.Qty * 2', project)).toMatchObject({ ok: true, expression: '@line-cam.Qty * 2' });
    expect(reconcileFormulaBindings('evaluate 3 + 3', { '@Camera days.Qty': 'line-cam' }, { base: '@Camera days', lineId: 'line-cam' }))
      .toEqual({ bindings: {}, pendingBase: null });
  });

  it('offers only valid time units, wraps HOURS outside unit arguments and rejects prose containing formula-like refs', () => {
    const project = makeCorpusProject();
    project.budget!.units = [
      { id: 'unit-day', name: 'Day', plural: 'Days', type: 'time', hours: 8 },
      { id: 'unit-hour', name: 'Hour', plural: 'Hours', type: 'time', hours: 1 },
      { id: 'unit-each', name: 'Each', plural: 'Each', type: 'flat' },
    ] as never;
    const ctx = buildFormulaCompletionContext(project);
    const unitArg = 'evaluate HOURS(';
    const inside = buildFormulaMenuModel({ text: unitArg, caret: unitArg.length, context: ctx });
    expect(inside?.mode).toBe('book');
    const insideLabels = inside!.items.map(item => item.label);
    expect(insideLabels).toContain('Day');
    expect(insideLabels).toContain('Hour');
    expect(insideLabels).not.toContain('Each');
    const dayItem = inside!.items.find(item => item.label === 'Day')!;
    const insideApplied = applyFormulaMenuItem({ text: unitArg, caret: unitArg.length, bindings: {}, context: ctx, item: dayItem });
    expect(insideApplied.text).toBe('evaluate HOURS(Day)');

    const prefix = 'evaluate Da';
    const outside = buildFormulaMenuModel({ text: prefix, caret: prefix.length, context: ctx });
    expect(outside?.items.some(item => item.label === 'Day')).toBe(true);
    expect(outside?.items.some(item => item.label === 'Each')).toBe(false);
    const outsideDay = outside!.items.find(item => item.label === 'Day')!;
    expect(applyFormulaMenuItem({ text: prefix, caret: prefix.length, bindings: {}, context: ctx, item: outsideDay }).text)
      .toBe('evaluate HOURS(Day)');

    expect(isFormulaComposerText('scenes with @prop:1.costume?')).toBe(false);
    expect(isFormulaComposerText('show me @Camera days.Qty for Day 1')).toBe(false);
  });
});
