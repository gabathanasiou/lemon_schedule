import { afterEach, describe, expect, it } from 'vitest';
import { clearVioletSelection } from '../violet/selection';
import { resetVioletWorkspace } from '../violet/workspace';
import { createCorpusHarness, makeCorpusProject } from './violetCorpus';
import { interpretViolet } from '../violet/interpret';
import { DEFAULT_COLOR_PALETTE } from '../sceneColors';
import { normalizeSceneTypeKey, resolveSceneTypeOption, sceneTypeCatalog, sceneTypeEquals } from '../violet/sceneTypes';
import { buildVioletQueryContext } from '../violet/query/context';
import { buildMentionCatalog, fieldsForMentionSubject } from '../violet/mentions/catalog';
import { applyMentionSuggestion, approvedFieldSuggestions } from '../violet/mentions/editing';

afterEach(() => {
  clearVioletSelection();
  resetVioletWorkspace();
});

function withSceneTypes() {
  const project = makeCorpusProject();
  project.colorPalette = {
    ...DEFAULT_COLOR_PALETTE,
    intExtOptions: ['INT', 'EXT', 'INT/EXT', 'STOCK'],
    dayNightOptions: ['DAY', 'NIGHT', 'MORNING', 'EVENING', 'DUSK', 'GOLDEN HOUR'],
    sceneColors: [...DEFAULT_COLOR_PALETTE.sceneColors],
  };
  project.scenes = project.scenes.map(scene => {
    if (scene.id === 's1') return { ...scene, intExt: 'EXT', dayNight: 'DUSK', location: '' };
    if (scene.id === 's2') return { ...scene, intExt: 'INT', dayNight: 'GOLDEN HOUR', location: '' };
    if (scene.id === 's3') return { ...scene, intExt: 'INT/EXT', dayNight: 'DUSK', location: 'STAGE C' };
    if (scene.id === 's4') return { ...scene, intExt: 'STOCK', dayNight: 'DAY', location: '' };
    return { ...scene, intExt: 'STOCK', dayNight: 'NIGHT', location: '' };
  });
  return project;
}

describe('Violet — scene types from Colors tab (RM-527)', () => {
  it('builds a live catalog from palette options, scene values and color-rule matrices', () => {
    const project = withSceneTypes();
    const catalog = sceneTypeCatalog(project);
    expect(catalog.intExt).toEqual(['INT', 'EXT', 'INT/EXT', 'STOCK']);
    expect(catalog.dayNight).toEqual(['DAY', 'NIGHT', 'MORNING', 'EVENING', 'DUSK', 'GOLDEN HOUR']);
    expect(resolveSceneTypeOption(project, 'interior', 'intExt')).toBe('INT');
    expect(resolveSceneTypeOption(project, 'exterior', 'intExt')).toBe('EXT');
    expect(resolveSceneTypeOption(project, 'int / ext', 'intExt')).toBe('INT/EXT');
    expect(resolveSceneTypeOption(project, 'dusk', 'dayNight')).toBe('DUSK');
    expect(resolveSceneTypeOption(project, 'Golden  hour', 'dayNight')).toBe('GOLDEN HOUR');
    expect(resolveSceneTypeOption(project, 'nope', 'dayNight')).toBeNull();
    expect(sceneTypeEquals('golden hour', 'GOLDEN HOUR', 'dayNight')).toBe(true);
    expect(sceneTypeEquals('INT/EXT', 'INT/EXT', 'intExt')).toBe(true);
    expect(normalizeSceneTypeKey('interior', 'intExt')).toBe('int');

    const customScene = makeCorpusProject();
    customScene.scenes = customScene.scenes.map(scene => scene.id === 's1' ? { ...scene, intExt: 'DRONE', dayNight: 'BLUE HOUR' } : scene);
    const live = sceneTypeCatalog(customScene);
    expect(live.intExt).toContain('DRONE');
    expect(live.dayNight).toContain('BLUE HOUR');

    const matrixProject = makeCorpusProject();
    matrixProject.colorPalette = {
      ...DEFAULT_COLOR_PALETTE,
      colorRules: [{
        id: 'rule-1',
        name: 'Matrix',
        enabled: true,
        conditions: [{ category: 'props', elementId: 'GUN' }],
        override: { type: 'matrix', sceneColors: [{ intExt: 'STUNT', dayNight: 'TWILIGHT', background: '#000000', text: '#ffffff' }] },
      }],
    };
    expect(sceneTypeCatalog(matrixProject).intExt).toContain('STUNT');
    expect(sceneTypeCatalog(matrixProject).dayNight).toContain('TWILIGHT');
  });

  it('parses custom and built-in scene-type words into scene filters', () => {
    const project = withSceneTypes();
    const h = createCorpusHarness(project);
    const parse = (input: string) => interpretViolet(input, { allowEdits: true, project });

    expect(parse('which STOCK scenes?')).toMatchObject({ intent: 'query.scenes', slots: { intExt: 'STOCK' } });
    expect(parse('which DUSK scenes?')).toMatchObject({ intent: 'query.scenes', slots: { dayNight: 'DUSK' } });
    expect(parse('which STOCK DUSK scenes?')).toMatchObject({ intent: 'query.scenes', slots: { intExt: 'STOCK', dayNight: 'DUSK' } });
    expect(parse('which INT/EXT scenes?')).toMatchObject({ intent: 'query.scenes', slots: { intExt: 'INT/EXT' } });
    expect(parse('which scenes are DUSK?')).toMatchObject({ intent: 'query.scenes', slots: { dayNight: 'DUSK' } });
    expect(parse('which scenes are golden hour?')).toMatchObject({ intent: 'query.scenes', slots: { dayNight: 'GOLDEN HOUR' } });
    expect(parse('show me STOCK scenes')).toMatchObject({ intent: 'query.scenes', slots: { intExt: 'STOCK' } });
    expect(parse('which DUSK scenes have no location?')).toMatchObject({
      intent: 'query.scenes', slots: { dayNight: 'DUSK', missing: 'location' },
    });
    // Case/punctuation-insensitive matching and unknown values never silently zero-filter.
    expect(parse('which stock scenes?')).toMatchObject({ intent: 'query.scenes', slots: { intExt: 'STOCK' } });
    expect(parse('which BOGUS scenes?').intent).not.toBe('query.scenes');
    // Built-in date words remain dates, not scene types.
    expect(parse('what is next Monday?').intent).not.toBe('query.scenes');
    expect(h.session.send('which STOCK scenes?').kind).toBe('answer');
    expect(h.dispatchCount).toBe(0);
  });

  it('filters scene lists and counts using live palette values', () => {
    const h = createCorpusHarness(withSceneTypes());
    const stock = h.session.send('which STOCK scenes?');
    expect(stock.kind).toBe('answer');
    expect(stock.card?.kind).toBe('collection');
    if (stock.card?.kind === 'collection') {
      expect(stock.card.table.total).toBe(2);
      expect(stock.card.table.rows.map(row => row.cells.scene).join(' ')).toContain('Scene 4');
    }
    const dusk = h.session.send('which DUSK scenes?');
    expect(dusk.kind).toBe('answer');
    if (dusk.card?.kind === 'collection') {
      expect(dusk.card.table.total).toBe(2);
      expect(dusk.card.table.rows.map(row => row.cells.scene).join(' ')).toContain('Scene 1');
      expect(dusk.card.table.rows.map(row => row.cells.scene).join(' ')).toContain('Scene 3');
    }
    const intExt = h.session.send('which INT/EXT scenes?');
    expect(intExt.kind).toBe('answer');
    if (intExt.card?.kind === 'collection') {
      expect(intExt.card.table.total).toBe(1);
      expect(intExt.card.table.rows[0].cells.scene).toContain('Scene 3');
    }
    const golden = h.session.send('which scenes are golden hour?');
    expect(golden.kind).toBe('answer');
    if (golden.card?.kind === 'collection') expect(golden.card.table.rows[0].cells.scene).toContain('Scene 2');
    const duskNoLocation = h.session.send('which DUSK scenes have no location?');
    expect(duskNoLocation.kind).toBe('answer');
    if (duskNoLocation.card?.kind === 'collection') {
      expect(duskNoLocation.card.table.total).toBe(1);
      expect(duskNoLocation.card.table.rows[0].cells.scene).toContain('Scene 1');
    }
    const dayOneDusk = h.session.send('which DUSK scenes on Day 1?');
    expect(dayOneDusk.kind).toBe('answer');
    if (dayOneDusk.card?.kind === 'collection') {
      expect(dayOneDusk.card.table.total).toBe(1);
      expect(dayOneDusk.card.table.rows[0].cells.scene).toContain('Scene 1');
    }
    const count = h.session.send('how many DUSK scenes?');
    expect(count.kind).toBe('answer');
    expect(count.text).toContain('2 scenes');
    const stockCount = h.session.send('how many STOCK scenes?');
    expect(stockCount.kind).toBe('answer');
    expect(stockCount.text).toContain('2 scenes');
    const pages = h.session.send('total pages across DUSK scenes');
    expect(pages.kind).toBe('answer');
    // Scene records keep custom values visible.
    const record = h.session.send('scene 2');
    expect(record.kind).toBe('answer');
    expect(record.text).toContain('GOLDEN HOUR');
    expect(h.dispatchCount).toBe(0);
  });

  it('answers which scene types are configured with usage counts', () => {
    const h = createCorpusHarness(withSceneTypes());
    const reply = h.session.send('what scene types are there?');
    expect(reply.kind).toBe('answer');
    expect(reply.text).toContain('INT/EXT');
    expect(reply.text).toContain('GOLDEN HOUR');
    expect(reply.card?.kind).toBe('collection');
    if (reply.card?.kind === 'collection') {
      const rows = reply.card.table.rows;
      expect(rows.find(row => row.cells.type === 'STOCK')?.cells.scenes).toBe('2');
      expect(rows.find(row => row.cells.type === 'GOLDEN HOUR')?.cells.scenes).toBe('1');
    }
    expect(h.session.send('show scene types').kind).toBe('answer');
    expect(h.session.send('list scene types').kind).toBe('answer');
    expect(h.dispatchCount).toBe(0);
  });

  it('reads and completes scene I/E and day/night attributes from the Colors vocabulary', () => {
    const project = withSceneTypes();
    const h = createCorpusHarness(project);
    const typeReply = h.session.send('scene 2 type');
    expect(typeReply.kind).toBe('answer');
    expect(typeReply.text).toContain('INT');
    expect(typeReply.text).toContain('GOLDEN HOUR');
    const intExt = h.session.send('scene 3 int/ext');
    expect(intExt.kind).toBe('answer');
    expect(intExt.text).toContain('INT/EXT');
    const dayNight = h.session.send('scene 2 day/night');
    expect(dayNight.kind).toBe('answer');
    expect(dayNight.text).toContain('GOLDEN HOUR');
    const mention = h.session.send('@scene:1.intExt');
    expect(mention.kind).toBe('answer');
    expect(mention.text).toContain('EXT');
    const dMention = h.session.send('@scene:1.dayNight');
    expect(dMention.kind).toBe('answer');
    expect(dMention.text).toContain('DUSK');

    const ctx = buildVioletQueryContext(project);
    const catalog = buildMentionCatalog(ctx);
    const scene = catalog.find(item => item.namespace === 'scene' && item.id === 's2')!;
    const inserted = applyMentionSuggestion('', { start: 0, end: 0 }, scene, project, 'scope-a');
    const fields = fieldsForMentionSubject(ctx, 'scene');
    const approved = approvedFieldSuggestions(fields, inserted.bindings[scene.token], '');
    expect(approved.some(field => field.key === 'intExt')).toBe(true);
    expect(approved.some(field => field.key === 'dayNight')).toBe(true);
    expect(h.dispatchCount).toBe(0);
  });
});
