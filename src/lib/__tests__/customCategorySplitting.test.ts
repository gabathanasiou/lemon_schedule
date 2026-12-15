import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { deriveDood, getSceneElements } from '../nonShootStats';
import { getElementsFor, buildReportCtx } from '../reportData';
import { buildNonShootSet, computeRowData } from '../daybreakUtils';
import { buildDayViews } from '../dayView';
import { fieldContains, addValueToField, computePropagation } from '../elementLinks';
import { flattenLinkRows } from '../linkDrafts';
import { sceneToView, parsedToView, diffScripts } from '../import/scriptDiff';
import { parseCSV } from '../import/csv';
import { emitImportSetup } from '../import/commitShared';
import { formatBoardIdValues } from '../elements';
import { attachedRanges, planTagCommit } from '../scriptTagging';
import { addNewElements } from '../newCastNaming';
import { makeBlankProject } from '../../store/reducer';
import type { CustomCategoryDef, Link, Scene } from '../../types';

const SEED = fileURLToPath(new URL('../../../e2e/fixtures/seed.lemon', import.meta.url));

const UNIT_SINGLE: CustomCategoryDef = { key: 'unit', label: 'Unit', icon: 'Tag', multiValue: false };
const UNIT_MULTI: CustomCategoryDef = { key: 'unit', label: 'Unit', icon: 'Tag', multiValue: true };
const UNIT_VALUE = 'Main Unit, Splinter';

function seedProject(mutate?: (p: any) => void): any {
  const project = JSON.parse(fs.readFileSync(SEED, 'utf8'));
  mutate?.(project);
  return project;
}

function seedDaybreak(project: any) {
  const version = project.versions.find((v: any) => v.id === project.activeVersionId) || project.versions[0];
  const calendar =
    (project.calendarVersions || []).find((c: any) => c.id === project.activeCalendarVersionId) ||
    (project.calendarVersions || [])[0];
  const containerRows = version.rows
    .filter((r: any) => r.containerId != null && r.containerId !== -1)
    .sort((a: any, b: any) => (a.containerId || 0) - (b.containerId || 0) || a.order - b.order);
  const nonShootSet = buildNonShootSet(calendar?.nonShootDates);
  const startDate = calendar?.productionStart || '2026-01-01';
  const firstDaybreak = containerRows.find((r: any) => r.type === 'DAYBREAK');
  return {
    version,
    calendar,
    daybreak: computeRowData(containerRows, project.scenes, startDate, nonShootSet, firstDaybreak?.daybreakCallTime),
  };
}

/** Seed project with a custom `unit` category holding UNIT_VALUE on the first
 *  scheduled scene only. */
function projectWithUnit(multiValue: boolean): any {
  return seedProject((p) => {
    p.customCategories = [...(p.customCategories || []).filter((c: any) => c.key !== 'unit'), { ...UNIT_SINGLE, multiValue }];
    p.breakdownElements = { ...(p.breakdownElements || {}), unit: [] };
    for (const s of p.scenes) s.unit = '';
    const version = p.versions.find((v: any) => v.id === p.activeVersionId) || p.versions[0];
    const row = version.rows.find((r: any) => r.type === 'SCENE' && r.sceneId);
    const scene = p.scenes.find((s: any) => s.id === row.sceneId);
    scene.unit = UNIT_VALUE;
  });
}

describe('single-value custom category with a comma is never split (R2 #5)', () => {
  it('getSceneElements keeps the whole value for single-value and splits multi-value', () => {
    const scene = { unit: UNIT_VALUE } as unknown as Scene;
    expect(getSceneElements(scene, 'unit', [UNIT_SINGLE])).toEqual([UNIT_VALUE]);
    expect(getSceneElements(scene, 'unit', [UNIT_MULTI])).toEqual(['Main Unit', 'Splinter']);
  });

  it('deriveDood counts the single-value element as one work day, and workDayList agrees', () => {
    const scene = {
      id: 's1', sceneNumber: '1', intExt: 'INT', set: 'STAGE', dayNight: 'DAY',
      pageCount: '1', pageCountDecimal: 1, description: '', cast: '', notes: '',
      location: '', backgroundActors: '', stunts: '', vehicles: '', props: '',
      wardrobe: '', makeup: '', sfx: '', vfx: '', sound: '', music: '',
      animalsAndWranglers: '', weapons: '', greenery: '', artDept: '', unit: UNIT_VALUE,
    } as unknown as Scene;
    const rows = [
      { id: 'db0', type: 'DAYBREAK', containerId: 1, order: 0, pinned: true, daybreakCallTime: '08:00' },
      { id: 'r1', type: 'SCENE', containerId: 1, order: 1, sceneId: 's1' },
      { id: 'db1', type: 'DAYBREAK', containerId: 1, order: 2, daybreakCallTime: '08:00' },
    ] as any;

    const single = deriveDood(
      [scene], rows, '2026-08-10', [], [UNIT_VALUE], [1], true, 'unit',
      undefined, undefined, undefined, undefined, [UNIT_SINGLE],
    );
    expect(single.rows).toHaveLength(1);
    expect(single.rows[0].cells).toEqual(['SWF']);
    expect(single.totals.get(UNIT_VALUE)).toMatchObject({
      workDays: 1,
      workDayList: ['2026-08-10'],
    });

    // Legacy/omitted custom categories still split (backward-compatible default).
    const legacy = deriveDood([scene], rows, '2026-08-10', [], [UNIT_VALUE], [1], true, 'unit');
    expect(legacy.totals.get(UNIT_VALUE)?.workDays).toBe(0);

    // A multi-value custom category still splits into separate elements.
    const multi = deriveDood(
      [scene], rows, '2026-08-10', [], ['Main Unit', 'Splinter'], [1], true, 'unit',
      undefined, undefined, undefined, undefined, [UNIT_MULTI],
    );
    expect(multi.totals.get('Main Unit')?.workDays).toBe(1);
    expect(multi.totals.get('Splinter')?.workDays).toBe(1);
  });

  it('report elements surface workDays/workDayList without splitting', () => {
    const project = projectWithUnit(false);
    const { version, calendar, daybreak } = seedDaybreak(project);
    const ctx = buildReportCtx(project, version, calendar, { sections: daybreak.sections, computedRows: daybreak.computedRows });
    const elements = getElementsFor(ctx, 'unit');
    expect(elements).toHaveLength(1);
    expect(elements[0]).toMatchObject({ name: UNIT_VALUE });
    expect(elements[0].workDays).toBe(1);
    expect(elements[0].workDayList).toHaveLength(1);
  });

  it('dayView exposes the whole single-value element key', () => {
    const project = projectWithUnit(false);
    const { daybreak } = seedDaybreak(project);
    const days = buildDayViews({
      project,
      sections: daybreak.sections,
      productionSections: daybreak.sections.filter(s => !s.isPinned),
      sectionDateMap: daybreak.sectionDateMap,
      computedRows: daybreak.computedRows,
      sectionSums: daybreak.sectionSums,
    });
    const entries = days.flatMap(d => d.elements.unit || []);
    expect(entries.map(e => e.key)).toEqual([UNIT_VALUE]);
  });

  it('elementLinks matches and propagates single-value custom values as one item', () => {
    const custom = [UNIT_SINGLE];
    expect(fieldContains('unit', UNIT_VALUE, UNIT_VALUE, custom)).toBe(true);
    expect(fieldContains('unit', UNIT_VALUE, 'Main Unit', custom)).toBe(false);
    expect(addValueToField(custom, 'unit', UNIT_VALUE, 'Splinter')).toBeNull();
    expect(addValueToField(custom, 'unit', '', UNIT_VALUE)).toBe(UNIT_VALUE);

    const links: Link[] = [{
      id: 'l1', anchorKind: 'element', linkedKind: 'element',
      anchorCategory: 'props', anchorValue: 'GUN', linkedCategory: 'unit', linkedValue: UNIT_VALUE,
    }];
    const before = { id: 's1', props: '' } as unknown as Scene;
    const after = { id: 's1', props: 'GUN' } as unknown as Scene;
    expect(computePropagation(links, custom, before, after)).toEqual({ unit: UNIT_VALUE });
    // Single-value custom field already occupied is never clobbered.
    expect(computePropagation(links, custom, { ...before, unit: 'OTHER' } as any, { ...after, unit: 'OTHER' } as any)).toEqual({});
  });

  it('link drafts flatten a single-value custom row into one link', () => {
    const rows = [{ id: 'r1', linkedCategory: 'unit', linkedValue: UNIT_VALUE }];
    expect(flattenLinkRows('set', 'STAGE', rows, [UNIT_SINGLE])).toHaveLength(1);
    expect(flattenLinkRows('set', 'STAGE', rows, [UNIT_SINGLE])[0]).toMatchObject({ linkedValue: UNIT_VALUE });
    expect(flattenLinkRows('set', 'STAGE', rows, [UNIT_MULTI])).toHaveLength(2);
  });

  it('script tagging keeps the whole attached single-value element', () => {
    const p = makeBlankProject('Tag custom');
    p.customCategories = [UNIT_SINGLE];
    const scene = {
      id: 's1', sceneNumber: '1', intExt: 'INT', set: 'STAGE', dayNight: 'DAY',
      pageCount: '1', pageCountDecimal: 1, description: '', cast: '', notes: '',
      location: '', backgroundActors: '', stunts: '', vehicles: '', props: '',
      wardrobe: '', makeup: '', sfx: '', vfx: '', sound: '', music: '',
      animalsAndWranglers: '', weapons: '', greenery: '', artDept: '', unit: UNIT_VALUE,
    } as unknown as Scene;
    p.scenes = [scene];
    p.scriptDocument = {
      format: 'fdx',
      name: 'test.fdx',
      scenes: [{ sceneNumber: '1', blocks: [['action', `${UNIT_VALUE} works.`]] }],
    } as any;
    const spans = attachedRanges(p, scene);
    expect(spans.length).toBeGreaterThan(0);
    expect(spans.every(a => a.category === 'unit' && a.elementKey === UNIT_VALUE)).toBe(true);

    // Tagging into a single-value custom category replaces, never comma-appends.
    const plan = planTagCommit(
      { ...p, scriptDocument: { format: 'fdx', scenes: [{ sceneNumber: '1', blocks: [['action', 'SPLINTER']] }] } as any },
      { sceneId: 's1', blockIndex: 0, start: 0, end: 8, text: 'SPLINTER' },
      'unit',
    );
    expect(plan.scenePatch.unit).toBe('SPLINTER');
  });

  it('script diff compares single-value custom elements as one item', () => {
    const custom = [UNIT_SINGLE];
    const scene = {
      id: 's1', sceneNumber: '1', intExt: 'INT', set: 'STAGE', dayNight: 'DAY',
      pageCount: '1', pageCountDecimal: 1, description: '', cast: '', notes: '',
      location: '', backgroundActors: '', stunts: '', vehicles: '', props: '',
      wardrobe: '', makeup: '', sfx: '', vfx: '', sound: '', music: '',
      animalsAndWranglers: '', weapons: '', greenery: '', artDept: '', unit: UNIT_VALUE,
    } as unknown as Scene;
    const view = sceneToView(scene, new Map(), custom, '');
    expect(view.elements.unit).toEqual([UNIT_VALUE]);

    const parsed = {
      sceneNumber: '1', intExt: 'INT', set: 'STAGE', dayNight: 'DAY',
      description: '', characters: [], taggedElements: { unit: [UNIT_VALUE] },
      pageCountDecimal: 1, pageCount: '1',
    } as any;
    const diff = diffScripts([scene], [parsed], { castNameById: new Map(), customCategories: custom });
    expect(diff.entries[0].status).toBe('unchanged');
  });

  it('newCastNaming creates one element for a comma-containing single custom value', () => {
    const actions: any[] = [];
    const queue = () => {};
    addNewElements((a: any) => actions.push(a), queue, 'unit', UNIT_VALUE, [], [UNIT_SINGLE]);
    expect(actions).toHaveLength(1);
    expect(actions[0].payload).toEqual({ category: 'unit', element: { id: UNIT_VALUE, name: UNIT_VALUE } });
  });

  it('CSV import keeps a comma-containing single-value custom category whole and still splits multi-value', async () => {
    const csv = `Scene,Set,I/E,D/N,Description,Unit,Cast\n1,STAGE,INT,DAY,"Action","${UNIT_VALUE}",\n`;
    const file = { text: async () => csv } as unknown as File;
    const single = await parseCSV(file, [], [UNIT_SINGLE], { unit: 'Unit' });
    expect(single.scenes[0].taggedElements.unit).toEqual([UNIT_VALUE]);
    const multi = await parseCSV(file, [], [UNIT_MULTI], { unit: 'Unit' });
    expect(multi.scenes[0].taggedElements.unit).toEqual(['Main Unit', 'Splinter']);
    // Standard multi-value built-ins still split.
    const propsCsv = `Scene,Set,I/E,D/N,Description,Props\n1,STAGE,INT,DAY,Action,"GUN, ROPE"\n`;
    const props = await parseCSV({ text: async () => propsCsv } as unknown as File, [], [], {});
    expect(props.scenes[0].taggedElements.props).toEqual(['GUN', 'ROPE']);
  });

  it('script diff has no false diff when parsed fragments / CSV keep a single-value comma element', () => {
    const custom = [UNIT_SINGLE];
    const scene = {
      id: 's1', sceneNumber: '1', intExt: 'INT', set: 'STAGE', dayNight: 'DAY',
      pageCount: '1', pageCountDecimal: 1, description: '', cast: '', notes: '',
      location: '', backgroundActors: '', stunts: '', vehicles: '', props: '',
      wardrobe: '', makeup: '', sfx: '', vfx: '', sound: '', music: '',
      animalsAndWranglers: '', weapons: '', greenery: '', artDept: '', unit: UNIT_VALUE,
    } as unknown as Scene;
    const parsed = {
      sceneNumber: '1', intExt: 'INT', set: 'STAGE', dayNight: 'DAY',
      description: '', characters: [], taggedElements: { unit: ['Main Unit', 'Splinter'] },
      pageCountDecimal: 1, pageCount: '1',
    } as any;
    expect(parsedToView(parsed, custom, '').elements.unit).toEqual([UNIT_VALUE]);
    const diff = diffScripts([scene], [parsed], { castNameById: new Map(), customCategories: custom });
    expect(diff.entries[0].status).toBe('unchanged');
  });

  it('import setup creates one element for a single-value comma custom category', () => {
    const actions: any[] = [];
    emitImportSetup({
      dispatch: (action: any) => actions.push(action),
      result: {
        scenes: [{ taggedElements: { unit: ['Main Unit', 'Splinter'] } }],
        characters: [],
        unknownCategories: [],
      } as any,
      castIdMap: new Map(),
      newCustomCategories: [],
      existingCastMembers: [],
      existingCustomCategoryKeys: ['unit'],
      customCategories: [UNIT_SINGLE],
    });
    // Fragments are joined back into the one single-value element.
    const unitAdds = actions.filter(a => a.type === 'ADD_ELEMENT' && a.payload.category === 'unit');
    expect(unitAdds.map(a => a.payload.element)).toEqual([
      { id: UNIT_VALUE, name: UNIT_VALUE },
    ]);

    const multiActions: any[] = [];
    emitImportSetup({
      dispatch: (action: any) => multiActions.push(action),
      result: {
        scenes: [{ taggedElements: { unit: [UNIT_VALUE] } }],
        characters: [],
        unknownCategories: [],
      } as any,
      castIdMap: new Map(),
      newCustomCategories: [],
      existingCastMembers: [],
      existingCustomCategoryKeys: ['unit'],
      customCategories: [UNIT_MULTI],
    });
    const multiAdds = multiActions.filter(a => a.type === 'ADD_ELEMENT' && a.payload.category === 'unit');
    expect(multiAdds.map(a => a.payload.element.id)).toEqual(['Main Unit', 'Splinter']);
  });

  it('breakdown print Board IDs keep a comma-containing single-value custom value whole', () => {
    const boardIds = new Map<string, string>([
      [UNIT_VALUE.toLowerCase(), '5'],
      ['main unit', '9'],
      ['splinter', '6'],
    ]);
    expect(formatBoardIdValues(UNIT_VALUE, 'unit', boardIds, [UNIT_SINGLE])).toBe(`5. ${UNIT_VALUE}`);
    expect(formatBoardIdValues(UNIT_VALUE, 'unit', boardIds, [UNIT_MULTI])).toBe('9. Main Unit, 6. Splinter');
    expect(formatBoardIdValues(UNIT_VALUE, 'unit', undefined, [UNIT_SINGLE])).toBe(UNIT_VALUE);
  });
});
