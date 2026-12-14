import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildNonShootSet, computeRowData } from '../daybreakUtils';
import {
  buildReportCtx,
  resolveCollection,
  resolveCollectionItems,
  ancestorSceneScope,
  type ReportCtx,
} from '../reportData';
import { composeLookupKey, composeLookupPathKey, elementLookupKey, referenceOffer, getReportFieldDefs, getReportFieldMap, reportFieldValueByKey, resolveReportTokens, resolveReportTokensHtml, type LookupPath } from '../reportFields';
import { resolveReportGridGroups, skeletonReportGridGroups } from '../reportGrids';
import { buildElementBreakdownRows } from '../elementBreakdown';
import { scopeLookupTarget } from '../reportLookup';

// Resolver-level coverage for the day-scoped report collections, built from the
// committed hermetic seed via the SAME pure pipeline the app uses
// (`computeRowData` → `buildReportCtx`). The single-test report specs keep one
// rendering check each; the resolution semantics live here.

const SEED = fileURLToPath(new URL('../../../e2e/fixtures/seed.lemon', import.meta.url));

function seedProject(mutate?: (p: any) => void): any {
  const project = JSON.parse(fs.readFileSync(SEED, 'utf8'));
  mutate?.(project);
  return project;
}

function buildCtx(project: any): ReportCtx {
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
  const daybreak = computeRowData(containerRows, project.scenes, startDate, nonShootSet, firstDaybreak?.daybreakCallTime);
  return buildReportCtx(project, version, calendar, { sections: daybreak.sections, computedRows: daybreak.computedRows });
}

describe('resolveCollection — days / scenes', () => {
  const ctx = buildCtx(seedProject());

  it('resolves one item per production day (pinned section excluded)', () => {
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    expect(days.length).toBeGreaterThan(0);
    expect(days.every(d => d.chronoDay >= 1)).toBe(true);
    // Every non-pinned computed section has a day, in order.
    expect(days.map(d => d.chronoDay)).toEqual(days.map((_, i) => i + 1));
  });

  it('scopes scenes of a day to that day\'s section only', () => {
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const day1 = days[0];
    const scenes = resolveCollection(ctx, 'scenesOfDay', undefined, day1) as any[];
    expect(scenes.length).toBeGreaterThan(0);
    expect(scenes.every(s => s.sectionIndex === day1.section.index)).toBe(true);
    // resolving scenes without a parent yields nothing
    expect(resolveCollection(ctx, 'scenesOfDay', undefined, undefined)).toEqual([]);
  });
});

describe('resolveCollection — day-scoped call-sheet collections', () => {
  it('locationsOfDay resolves the governing daybreak location', () => {
    const project = seedProject((p) => {
      p.locations = [{ id: 'loc-test', name: 'TEST LOCATION', type: 'set' }];
      for (const v of p.versions || []) {
        const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
        if (gov) gov.daybreakMeta = { ...(gov.daybreakMeta || {}), locationId: 'loc-test' };
      }
    });
    const ctx = buildCtx(project);
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const locations = resolveCollection(ctx, 'locationsOfDay', undefined, days[0]) as any[];
    expect(locations.map(l => l.name)).toContain('TEST LOCATION');
  });

  it('departmentCallsOfDay resolves a precall against the day call time', () => {
    const project = seedProject((p) => {
      p.crewTemplate = { departmentPrecalls: { Camera: '-30m' } };
    });
    const ctx = buildCtx(project);
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const depts = resolveCollection(ctx, 'departmentCallsOfDay', undefined, days[0]) as any[];
    const camera = depts.find(d => d.key === 'Camera');
    expect(camera).toBeTruthy();
    expect(camera.callTime).toBeTruthy();
  });

  it('elementCallsOfDay resolves call columns for the day\'s cast', () => {
    const ctx = buildCtx(seedProject());
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const calls = resolveCollection(ctx, 'elementCallsOfDay', undefined, days[0]) as any[];
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(c => c.name && c.callTimes && typeof c.callTimes === 'object')).toBe(true);
    // Each resolved call carries a stage key → { time } entry.
    expect(Object.keys(calls[0].callTimes).length).toBeGreaterThan(0);
    // Without a parent day there is nothing to resolve.
    expect(resolveCollection(ctx, 'elementCallsOfDay', undefined, undefined)).toEqual([]);
  });

  it('elementCallsOfDay includes elements added to the day with no scene (item 164)', () => {
    const project = seedProject((p) => {
      p.castMembers = [...(p.castMembers || []), { id: '99', name: 'FITTING DOUBLE' }];
      for (const v of p.versions || []) {
        const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
        if (gov) {
          gov.daybreakMeta = {
            ...(gov.daybreakMeta || {}),
            extraElements: { cast: ['99'] },
          };
        }
      }
    });
    const ctx = buildCtx(project);
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const calls = resolveCollection(ctx, 'elementCallsOfDay', undefined, days[0]) as any[];
    const added = calls.find(c => c.id === '99');
    expect(added).toMatchObject({ name: 'FITTING DOUBLE', category: 'cast', firstScene: '' });
    // Its chain anchors on the day's base call, so the call-sheet columns resolve.
    expect(Object.keys(added.callTimes).length).toBeGreaterThan(0);
    expect(Object.values(added.callTimes).every((v: any) => typeof v.time === 'string' && v.time.length > 0)).toBe(true);
  });

  it('crewOfDay with no explicit crew resolves the template crew', () => {
    const ctx = buildCtx(seedProject());
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const crew = resolveCollection(ctx, 'crewOfDay', undefined, days[0]) as any[];
    // Always an array; each crew item carries a resolved call time.
    expect(Array.isArray(crew)).toBe(true);
    expect(crew.every(c => typeof c.callTime === 'string')).toBe(true);
  });

  it('crew grid resolves ONE flat group in canonical order (item 225)', () => {
    const project = seedProject();
    const ctx = buildCtx(project);
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const fieldMap = getReportFieldMap(project);
    const groups = resolveReportGridGroups(ctx, 'crewOfDay', undefined, days[0], fieldMap);
    // One flat table: no per-department groups/bars, fixed CREW_FIXED columns.
    expect(groups).toHaveLength(1);
    expect(groups[0].columns.map(c => c.field)).toEqual(['crewName', 'role', 'crewCallTime', 'phone', 'email']);
    // Rows keep the canonical crewOfDay order (no department re-grouping).
    const crew = resolveCollection(ctx, 'crewOfDay', undefined, days[0]) as any[];
    expect(groups[0].items.map((i: any) => i.id)).toEqual(crew.map(c => c.id));
    // The designer skeleton stays one flat group too.
    const skeleton = skeletonReportGridGroups(project, 'crewOfDay', undefined, fieldMap);
    expect(skeleton).toHaveLength(1);
  });

  it('crew grid adds the opt-in Report To column with layered values (item 156)', () => {
    const project = seedProject((p) => {
      p.locations = [
        { id: 'loc-unit', name: 'Unit Base', type: 'unitBase' },
        { id: 'loc-stage5', name: 'Stage 5', type: 'set' },
        { id: 'loc-site', name: 'Site office', type: 'office' },
      ];
      p.crewTemplate = { ...(p.crewTemplate || {}), reportToId: 'loc-unit', departmentReportTo: { Camera: 'loc-stage5' } };
      // Day-level override wins over the template for the whole crew.
      const v = p.versions.find((x: any) => x.id === p.activeVersionId) || p.versions[0];
      const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      if (gov) gov.daybreakMeta = { ...(gov.daybreakMeta || {}), reportToId: 'loc-site' };
    });
    const ctx = buildCtx(project);
    const day = (resolveCollection(ctx, 'days', undefined, undefined) as any[])[0];
    const fieldMap = getReportFieldMap(project);
    // Off by default — existing crew tables keep their five columns.
    const off = resolveReportGridGroups(ctx, 'crewOfDay', undefined, day, fieldMap);
    expect(off[0].columns.map(c => c.field)).not.toContain('reportTo');
    // Opted in: before Call, mirroring the live board.
    const on = resolveReportGridGroups(ctx, 'crewOfDay', undefined, day, fieldMap, { showReportTo: true });
    expect(on[0].columns.map(c => c.field)).toEqual(['crewName', 'role', 'reportTo', 'crewCallTime', 'phone', 'email']);
    const crew = on[0].items as any[];
    const camera = crew.find((c: any) => c.department === 'Camera');
    const other = crew.find((c: any) => c.department !== 'Camera');
    expect(camera?.reportTo).toBe('Stage 5');
    expect(other?.reportTo).toBe('Site office');
    // The designer skeleton shows the column shape too.
    const skeleton = skeletonReportGridGroups(project, 'crewOfDay', undefined, fieldMap, { showReportTo: true });
    expect(skeleton[0].columns.map(c => c.field)).toContain('reportTo');
  });

  it('precalls grid resolves one flat group over departmentCallsOfDay (item 159)', () => {
    const project = seedProject((p) => {
      p.crewTemplate = { departmentPrecalls: { Camera: '-30m' } };
    });
    const ctx = buildCtx(project);
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const fieldMap = getReportFieldMap(project);
    const groups = resolveReportGridGroups(ctx, 'departmentCallsOfDay', undefined, days[0], fieldMap);
    expect(groups).toHaveLength(1);
    expect(groups[0].columns.map(c => c.field)).toEqual(['departmentLabel', 'departmentCallTime']);
    // Default: only departments carrying a pre-call.
    expect(groups[0].items.every((i: any) => i.key === 'Camera')).toBe(true);
    const camera = groups[0].items.find((i: any) => i.key === 'Camera') as any;
    expect(camera).toBeTruthy();
    expect(camera.callTime).toBeTruthy();
    // includeAll: every department on the day; no pre-call rows show the day call.
    const all = resolveReportGridGroups(ctx, 'departmentCallsOfDay', undefined, days[0], fieldMap, { includeAll: true });
    expect(all[0].items.length).toBeGreaterThan(groups[0].items.length);
    const noPrecall = all[0].items.find((i: any) => i.key !== 'Camera') as any;
    expect(noPrecall.callTime).toBe(days[0].callTime);
    // All + include narrows to the picked departments only.
    const picked = resolveReportGridGroups(ctx, 'departmentCallsOfDay', undefined, days[0], fieldMap, { includeAll: true, include: ['Camera'] });
    expect(picked[0].items.every((i: any) => i.key === 'Camera')).toBe(true);
    // No day in scope → designer skeleton keeps the shape, no rows.
    const skeleton = skeletonReportGridGroups(project, 'departmentCallsOfDay', undefined, fieldMap);
    expect(skeleton).toHaveLength(1);
    expect(skeleton[0].items).toEqual([]);
  });

  it('precalls grid drops day-excluded departments', () => {
    const project = seedProject((p) => {
      p.crewTemplate = { departmentPrecalls: { Camera: '-30m' } };
      for (const v of p.versions || []) {
        const gov = v.rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
        if (gov) gov.daybreakMeta = { ...(gov.daybreakMeta || {}), excludedCrewDepts: ['Camera'] };
      }
    });
    const ctx = buildCtx(project);
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const groups = resolveReportGridGroups(ctx, 'departmentCallsOfDay', undefined, days[0], getReportFieldMap(project), { includeAll: true });
    expect(groups[0].items.some((i: any) => i.key === 'Camera')).toBe(false);
  });
});

describe('resolveCollectionItems — day-scoped categories', () => {
  const ctx = buildCtx(seedProject());

  it('returns every category at the top level', () => {
    const all = resolveCollectionItems(ctx, 'categories', undefined, undefined, undefined);
    expect(all.length).toBeGreaterThan(0);
  });

  it('scopes categories to the ones actually used in the ancestor day', () => {
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const day = days[0];
    const scoped = resolveCollectionItems(ctx, 'categories', undefined, day, undefined, {} as any, [day]) as any[];
    const all = resolveCollectionItems(ctx, 'categories', undefined, undefined, undefined) as any[];
    expect(scoped.length).toBeGreaterThan(0);
    expect(scoped.length).toBeLessThanOrEqual(all.length);
    const dayScenes = resolveCollection(ctx, 'scenesOfDay', undefined, day) as any[];
    for (const category of scoped) {
      const used = dayScenes.some(si => ctx.sceneFieldItems(si.scene, category.key).length > 0);
      expect(used).toBe(true);
    }
  });
});

describe('resolveCollectionItems — element lists under LEGO', () => {
  it('a category lists ALL its elements at the top level, including unused catalog entries', () => {
    const project = seedProject((p) => {
      p.breakdownElements = p.breakdownElements || {};
      p.breakdownElements.props = [...(p.breakdownElements.props || []), { id: 'el-unused-prop', name: 'NEVER PLACED PROP', boardId: '999' }];
    });
    const ctx = buildCtx(project);
    const props = (resolveCollectionItems(ctx, 'categories', undefined, undefined, undefined) as any[]).find(c => c.key === 'props');
    expect(props).toBeTruthy();
    const rows = resolveCollectionItems(ctx, 'elementsOfCategory', undefined, props, undefined, { collection: 'elementsOfCategory' } as any, [props]) as any[];
    expect(rows.map(e => e.name)).toContain('NEVER PLACED PROP');
    expect(rows.length).toBe(props.elementCount);
  });

  it('still intersects an outer scene ancestor (Lego context)', () => {
    const ctx = buildCtx(seedProject());
    const scenes = resolveCollection(ctx, 'scenes', undefined, undefined) as any[];
    const scene = scenes.find(s => ctx.sceneFieldItems(s.scene, 'props').length > 1);
    expect(scene).toBeTruthy();
    const props = (resolveCollectionItems(ctx, 'categories', undefined, undefined, undefined) as any[]).find(c => c.key === 'props');
    const rows = resolveCollectionItems(ctx, 'elementsOfCategory', undefined, props, undefined, { collection: 'elementsOfCategory' } as any, [props, scene]) as any[];
    const sceneProps = new Set(ctx.sceneFieldItems(scene!.scene, 'props').map(v => v.toLowerCase()));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(props.elementCount);
    for (const e of rows) expect(sceneProps.has(String(e.name).toLowerCase())).toBe(true);
  });
});

describe('categoryItems — Element List follows the outer Lego context', () => {
  const project = seedProject();
  const ctx = buildCtx(project);
  const fieldMap = getReportFieldMap(project);
  const props = (resolveCollectionItems(ctx, 'categories', undefined, undefined, undefined) as any[]).find(c => c.key === 'props');

  it('lists the whole category at the top level', () => {
    expect(reportFieldValueByKey(ctx, fieldMap, 'categoryItems', props)).toBe(props.items.join(', '));
  });

  it("lists only the current scene's elements inside scenes → categories", () => {
    const scenes = resolveCollection(ctx, 'scenes', undefined, undefined) as any[];
    const scene = scenes.find(s => ctx.sceneFieldItems(s.scene, 'props').length > 1);
    expect(scene).toBeTruthy();
    const value = reportFieldValueByKey(ctx, fieldMap, 'categoryItems', props, {
      outerSceneScope: ancestorSceneScope(ctx, [scene]),
    });
    const labels = value.split(',').map(x => x.trim()).filter(Boolean);
    const names = new Set(ctx.sceneFieldItems(scene!.scene, 'props').map(v => v.toLowerCase()));
    expect(labels.length).toBe(names.size);
    for (const label of labels) {
      const name = label.replace(/^\d+\.\s*/, '');
      expect(names.has(name.toLowerCase())).toBe(true);
    }
  });
});

describe('crew day scoping', () => {
  const ctx = buildCtx(seedProject());
  const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
  const day = days[0];

  it('crewOfDay is not re-filtered by role categories', () => {
    const raw = resolveCollection(ctx, 'crewOfDay', undefined, day) as any[];
    expect(raw.length).toBeGreaterThan(0);
    const scoped = resolveCollectionItems(ctx, 'crewOfDay', undefined, day, undefined, { collection: 'crewOfDay' } as any, [day]) as any[];
    expect(scoped.length).toBe(raw.length);
  });

  it("a global crew table inside a day repeat lists that day's assigned crew", () => {
    const raw = resolveCollection(ctx, 'crewOfDay', undefined, day) as any[];
    const dayIds = new Set(raw.map((c: any) => c.id));
    const crew = resolveCollectionItems(ctx, 'crew', undefined, day, undefined, { collection: 'crew' } as any, [day]) as any[];
    expect(crew.length).toBeGreaterThan(0);
    for (const c of crew) expect(dayIds.has(c.id)).toBe(true);
  });
});

describe('ancestorSceneScope', () => {
  const ctx = buildCtx(seedProject());

  it('is null without ancestors (no scoping)', () => {
    expect(ancestorSceneScope(ctx, undefined)).toBeNull();
    expect(ancestorSceneScope(ctx, [])).toBeNull();
  });

  it('is exactly the ancestor day\'s scene ids', () => {
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const day = days[0];
    const scope = ancestorSceneScope(ctx, [day])!;
    const expected = resolveCollection(ctx, 'scenesOfDay', undefined, day).map((s: any) => s.scene.id);
    expect([...scope].sort()).toEqual([...expected].sort());
  });

  it('intersects nested ancestors (day + category ⊂ day)', () => {
    const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
    const day = days[0];
    const dayIds = ancestorSceneScope(ctx, [day])!;
    const category = (resolveCollectionItems(ctx, 'categories', undefined, day, undefined, {} as any, [day]) as any[])[0];
    const nested = ancestorSceneScope(ctx, [day, category])!;
    expect(nested.size).toBeLessThanOrEqual(dayIds.size);
    for (const id of nested) expect(dayIds.has(id)).toBe(true);
  });
});

describe('lookup pair suppression — the 121 reference + attribute pair', () => {
  const project = seedProject((p) => {
    p.crewRoles = [{ key: 'gaffer', label: 'Gaffer' }];
    p.crew = { gaffer: [{ id: 'p-test', name: 'BOB', phone: '555-0134', email: 'bob@example.com' }] };
  });
  const ctx = buildCtx(project);
  const fieldMap = getReportFieldMap(project);
  const ref = composeLookupKey('crew', 'crewName', 'p-test');
  const phone = composeLookupKey('crew', 'phone', 'p-test');

  it('an adjacent pair prints the attribute only (reference is the anchor)', () => {
    expect(resolveReportTokens(ctx, fieldMap, `{{${ref}}}{{${phone}}}`, null)).toBe('555-0134');
    // the HTML path shares the same pair pass (phone stays a tel link)
    expect(resolveReportTokensHtml(ctx, fieldMap, `<p>{{${ref}}}{{${phone}}}</p>`, null)).toContain('555-0134');
  });

  it('deleting the attribute leaves the reference resolving to the name', () => {
    expect(resolveReportTokens(ctx, fieldMap, `{{${ref}}}`, null)).toBe('BOB');
  });

  it('deleting the reference leaves the attribute resolving on its own', () => {
    expect(resolveReportTokens(ctx, fieldMap, `{{${phone}}}`, null)).toBe('555-0134');
  });

  it('text between the tokens stops the suppression', () => {
    expect(resolveReportTokens(ctx, fieldMap, `{{${ref}}} at {{${phone}}}`, null)).toBe('BOB at 555-0134');
  });

  it('a dangling reference prints #REF! and an unknown attribute #VALUE!', () => {
    expect(resolveReportTokens(ctx, fieldMap, '{{lookup.crew.crewName.gone}}', null)).toBe('#REF!');
    expect(resolveReportTokens(ctx, fieldMap, `{{lookup.crew.nope.p-test}}`, null)).toBe('#VALUE!');
  });
});

describe('lookup contextual resolution (roadmap 195)', () => {
  const project = seedProject();
  const ctx = buildCtx(project);
  const fieldMap = getReportFieldMap(project);
  const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
  const day = days[0];
  const sceneScope = ancestorSceneScope(ctx, [day])!;
  const propsItems = composeLookupKey('categories', 'categoryItems', 'props');

  it('a category ref inside a day prints that day\'s union (≡ {{props}})', () => {
    const viaRef = resolveReportTokens(ctx, fieldMap, `{{${propsItems}}}`, day, { sceneScope });
    const viaUnion = resolveReportTokens(ctx, fieldMap, '{{props}}', day, { sceneScope });
    expect(viaUnion).not.toBe('');
    expect(viaRef).toBe(viaUnion);
  });

  it('a bare category ref outside any repeater stays project-wide', () => {
    const projectWide = resolveReportTokens(ctx, fieldMap, `{{${propsItems}}}`, null);
    const scoped = resolveReportTokens(ctx, fieldMap, `{{${propsItems}}}`, day, { sceneScope });
    expect(projectWide).toBe(ctx.categoryInfos.find(c => c.key === 'props')!.items.join(', '));
    expect(scoped).not.toBe(projectWide);
  });

  it('an element ref scopes its scene-derived fields to the day', () => {
    const cast = resolveCollection(ctx, 'cast', undefined, undefined) as any[];
    const el = cast.find(e => e.sceneIds.some((id: string) => sceneScope.has(id)) && e.sceneIds.some((id: string) => !sceneScope.has(id)));
    expect(el).toBeTruthy();
    const key = composeLookupKey('elements', 'attachedScenes', elementLookupKey('cast', el.id));
    const scoped = resolveReportTokens(ctx, fieldMap, `{{${key}}}`, day, { sceneScope });
    const global = resolveReportTokens(ctx, fieldMap, `{{${key}}}`, null);
    const numberById = new Map(ctx.sceneInfos.map(si => [si.scene.id, si.scene.sceneNumber]));
    expect(scoped).toBe(el.sceneIds.filter((id: string) => sceneScope.has(id)).map((id: string) => numberById.get(id)).join(', '));
    expect(scoped).not.toBe('');
    expect(scoped).not.toBe(global);
  });
});

describe('reference navigation — chained lookups (roadmap 196)', () => {
  const project = seedProject();
  const ctx = buildCtx(project);
  const fieldMap = getReportFieldMap(project);
  const fields = getReportFieldDefs(project);
  const days = resolveCollection(ctx, 'days', undefined, undefined) as any[];
  const day = days[0];
  const dayScenes = resolveCollection(ctx, 'scenesOfDay', undefined, day) as any[];
  const dayRoot = { collection: 'days', itemKey: String(day.section.index) };
  const firstScenePath = { v: 1 as const, root: dayRoot, hops: [{ collection: 'scenes' as const, pick: 'first' as const }] };

  it('walks day → first/last/specific scene', () => {
    const first = composeLookupPathKey('scenes', 'sceneLabel', firstScenePath);
    expect(resolveReportTokens(ctx, fieldMap, `{{${first}}}`, null)).toBe(`Scene ${dayScenes[0].scene.sceneNumber}`);
    const lastPath = { v: 1 as const, root: dayRoot, hops: [{ collection: 'scenes' as const, pick: 'last' as const }] };
    const last = composeLookupPathKey('scenes', 'sceneLabel', lastPath);
    expect(resolveReportTokens(ctx, fieldMap, `{{${last}}}`, null)).toBe(`Scene ${dayScenes[dayScenes.length - 1].scene.sceneNumber}`);
    const target = dayScenes[Math.min(1, dayScenes.length - 1)];
    const specific = composeLookupPathKey('scenes', 'sceneLabel', { v: 1, root: dayRoot, hops: [{ collection: 'scenes', key: target.scene.id }] });
    expect(resolveReportTokens(ctx, fieldMap, `{{${specific}}}`, null)).toBe(`Scene ${target.scene.sceneNumber}`);
  });

  it('resolves an attribute through the chain (day → first scene → Int/Ext)', () => {
    const intExt = composeLookupPathKey('scenes', 'intExt', firstScenePath);
    expect(resolveReportTokens(ctx, fieldMap, `{{${intExt}}}`, null)).toBe(dayScenes[0].scene.intExt);
  });

  it('a chain resolves the final item against its OWN path context', () => {
    // A foreign containing scope must not leak into the chain (the path defines it).
    const foreign = new Set(ctx.sceneInfos.filter(si => si.sectionIndex !== day.section.index).slice(0, 1).map(si => si.scene.id));
    expect(foreign.size).toBeGreaterThan(0);
    const intExt = composeLookupPathKey('scenes', 'intExt', firstScenePath);
    expect(resolveReportTokens(ctx, fieldMap, `{{${intExt}}}`, day, { sceneScope: foreign })).toBe(dayScenes[0].scene.intExt);
  });

  it('scopes a chained category to its path ancestors (crew → wardrobe)', () => {
    const p = seedProject((proj) => {
      proj.crewRoles = [{ key: 'costumeDesigner', label: 'Costume Designer' }];
      proj.crew = { costumeDesigner: [{ id: 'c-1', name: 'EDITH' }] };
    });
    const c = buildCtx(p);
    const fm = getReportFieldMap(p);
    const wardrobePath: LookupPath = { v: 1, root: { collection: 'crew', itemKey: 'c-1' }, hops: [{ collection: 'categories', key: 'wardrobe' }] };
    const scoped = resolveReportTokens(c, fm, `{{${composeLookupPathKey('categories', 'categoryItems', wardrobePath)}}}`, null);
    // Expected: the wardrobe items across the member's scenes (case-insensitive union).
    const seen = new Set<string>();
    const parts: string[] = [];
    for (const si of c.sceneInfos) {
      for (const v of c.sceneFieldItems(si.scene, 'wardrobe')) {
        const k = v.toLowerCase();
        if (!seen.has(k)) { seen.add(k); parts.push(v); }
      }
    }
    const globalWardrobe = (c.categoryInfos.find(x => x.key === 'wardrobe') as any).items.join(', ');
    expect(parts.join(', ')).not.toBe(globalWardrobe);
    expect(scoped).toBe(parts.join(', '));
  });

  it('scopes an element reached via day → scene → element to the day', () => {
    const withEls = dayScenes.find(si => (resolveCollection(ctx, 'elementsOfScene', undefined, si) as any[]).length > 0);
    expect(withEls).toBeTruthy();
    const el = (resolveCollection(ctx, 'elementsOfScene', undefined, withEls) as any[])[0];
    const path: LookupPath = { v: 1, root: dayRoot, hops: [{ collection: 'scenes', key: withEls.scene.id }, { collection: 'elements', pick: 'first' }] };
    const count = resolveReportTokens(ctx, fieldMap, `{{${composeLookupPathKey('elements', 'sceneCount', path)}}}`, null);
    const expected = (el.sceneIds as string[]).filter(id => dayScenes.some((si: any) => si.scene.id === id)).length;
    expect(expected).toBeGreaterThan(0);
    expect(count).toBe(String(expected));
  });

  it('anchor + chain suppress like the 121 pair; chain + attribute print the value', () => {
    const root = composeLookupKey('days', 'dayLabel', String(day.section.index));
    const chain = composeLookupPathKey('scenes', 'sceneLabel', firstScenePath);
    const chainVal = resolveReportTokens(ctx, fieldMap, `{{${chain}}}`, null);
    expect(resolveReportTokens(ctx, fieldMap, `{{${root}}}{{${chain}}}`, null)).toBe(chainVal);
    const intExt = composeLookupPathKey('scenes', 'intExt', firstScenePath);
    expect(resolveReportTokens(ctx, fieldMap, `{{${chain}}}{{${intExt}}}`, null)).toBe(dayScenes[0].scene.intExt);
  });

  it('walks deeper: day → a scene → its first element', () => {
    const withEls = dayScenes.find(si => (resolveCollection(ctx, 'elementsOfScene', undefined, si) as any[]).length > 0);
    expect(withEls).toBeTruthy();
    const els = resolveCollection(ctx, 'elementsOfScene', undefined, withEls) as any[];
    const sceneHop = { collection: 'scenes' as const, key: withEls.scene.id };
    const path: LookupPath = { v: 1, root: dayRoot, hops: [sceneHop, { collection: 'elements', pick: 'first' }] };
    const name = composeLookupPathKey('elements', 'elementName', path);
    expect(resolveReportTokens(ctx, fieldMap, `{{${name}}}`, null)).toBe(els[0].name);
    // The full anchor + scene + element run suppresses down to the element identity.
    const sceneChain = composeLookupPathKey('scenes', 'sceneLabel', { v: 1, root: dayRoot, hops: [sceneHop] });
    expect(resolveReportTokens(ctx, fieldMap, `{{${composeLookupKey('days', 'dayLabel', String(day.section.index))}}}{{${sceneChain}}}{{${name}}}`, null)).toBe(els[0].name);
  });

  it('walks category → elements', () => {
    const propsEls = resolveCollection(ctx, 'elements', 'props', undefined, undefined) as any[];
    expect(propsEls.length).toBeGreaterThan(0);
    const path: LookupPath = { v: 1, root: { collection: 'categories', itemKey: 'props' }, hops: [{ collection: 'elements', pick: 'first' }] };
    expect(resolveReportTokens(ctx, fieldMap, `{{${composeLookupPathKey('elements', 'elementName', path)}}}`, null)).toBe(propsEls[0].name);
  });

  it('walks crew → categories (their position\'s categories)', () => {
    const p = seedProject((proj) => {
      proj.crewRoles = [{ key: 'costumeDesigner', label: 'Costume Designer' }];
      proj.crew = { costumeDesigner: [{ id: 'c-1', name: 'EDITH' }] };
    });
    const c = buildCtx(p);
    const fm = getReportFieldMap(p);
    const path: LookupPath = { v: 1, root: { collection: 'crew', itemKey: 'c-1' }, hops: [{ collection: 'categories', pick: 'first' }] };
    expect(resolveReportTokens(c, fm, `{{${composeLookupPathKey('categories', 'categoryLabel', path)}}}`, null)).toBeTruthy();
  });

  it('referenceOffer lists attributes + First/Last + specific children, query-narrowed', () => {
    const offer = referenceOffer(fields, ctx, { collection: 'days', itemKey: String(day.section.index) }, '');
    expect(offer.item).toBeTruthy();
    expect(offer.attributes.map(f => f.key)).toContain('dayCallTime');
    expect(offer.attributes.map(f => f.key)).not.toContain('company');
    const labels = offer.children.map(c => c.label);
    expect(labels).toContain('→ First scene');
    expect(labels).toContain('→ Last scene');
    expect(offer.children.filter(c => c.group === 'Scenes').length).toBeLessThanOrEqual(2 + 8);
    const sceneNumber = dayScenes[0].scene.sceneNumber;
    const narrowed = referenceOffer(fields, ctx, { collection: 'days', itemKey: String(day.section.index) }, sceneNumber);
    expect(narrowed.children.some(c => c.path.hops[0].key === dayScenes[0].scene.id)).toBe(true);
  });
});

describe('scene lookup — the Scene identity label', () => {
  const project = seedProject();
  const ctx = buildCtx(project);
  const fieldMap = getReportFieldMap(project);

  it('resolves to "Scene {number}" so the chip and the print agree', () => {
    const scene = ctx.sceneInfos[0].scene;
    const key = composeLookupKey('scenes', 'sceneLabel', scene.id);
    expect(resolveReportTokens(ctx, fieldMap, `{{${key}}}`, null)).toBe(`Scene ${scene.sceneNumber}`);
  });

  it('resolves scenes that are NOT on the stripboard (schedule fields blank)', () => {
    const scheduled = new Set(ctx.sceneInfos.map(si => si.scene.id));
    const off = project.scenes.find(sc => !scheduled.has(sc.id));
    expect(off).toBeTruthy();
    const intExt = composeLookupKey('scenes', 'intExt', off!.id);
    const day = composeLookupKey('scenes', 'day', off!.id);
    expect(resolveReportTokens(ctx, fieldMap, `{{${intExt}}}`, null)).toBe(off!.intExt);
    expect(resolveReportTokens(ctx, fieldMap, `{{${day}}}`, null)).toBe('');
  });
});

describe('base departments collection (roadmap 220)', () => {
  it('lists project departments that carry crew or a pre-call', () => {
    const ctx = buildCtx(seedProject());
    const keys = (resolveCollection(ctx, 'departments', undefined, undefined) as any[]).map(d => d.key);
    expect(keys).toContain('Camera');
    expect(keys).toContain('Production');
    expect(keys).toContain('Above the Line');
    expect(keys).not.toContain('Art');   // nobody in the pool, no pre-call
    expect(keys).not.toContain('Other');
  });

  it('adds a department that only carries a template pre-call', () => {
    const project = seedProject((p) => { p.crewTemplate = { departmentPrecalls: { Sound: '-1h' } }; });
    const ctx = buildCtx(project);
    const keys = (resolveCollection(ctx, 'departments', undefined, undefined) as any[]).map(d => d.key);
    expect(keys).toContain('Sound');
  });

  it('narrows to the day\'s departments when a day parent is in scope', () => {
    const project = seedProject((p) => {
      p.crewTemplate = { departmentPrecalls: { Camera: '-30m', Sound: '-1h' }, excludedCrewDepts: ['Sound'] };
    });
    const ctx = buildCtx(project);
    const day = (resolveCollection(ctx, 'days', undefined, undefined) as any[])[0];
    const keys = (resolveCollection(ctx, 'departments', undefined, day) as any[]).map(d => d.key);
    expect(keys).toContain('Camera');
    expect(keys).not.toContain('Sound'); // excluded for the day
    expect(keys).not.toContain('Art');   // nobody working, no pre-call
  });

  it('resolves the crew list from the day\'s assigned slots inside a day repeat', () => {
    const project = seedProject((p) => {
      const cameraPerson = p.crew.cameraOperator[0];
      // Day 1's governing daybreak (pinned) carries an explicit roster:
      // one camera operator, nobody else.
      const gov = p.versions[0].rows.find((r: any) => r.type === 'DAYBREAK' && r.pinned);
      gov.daybreakMeta = {
        ...(gov.daybreakMeta || {}),
        crewSlots: [{ id: 'slot-camera', role: 'cameraOperator', personId: cameraPerson.id }],
      };
    });
    const ctx = buildCtx(project);
    const fieldMap = getReportFieldMap(project);
    const day = (resolveCollection(ctx, 'days', undefined, undefined) as any[])[0];
    const camera = (resolveCollection(ctx, 'departments', undefined, day) as any[]).find(d => d.key === 'Camera');
    const person = project.crew.cameraOperator[0];
    const aux = { dayDate: day.date };
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptCrew', camera, aux)).toBe(person.name);
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptCrewCount', camera, aux)).toBe('1');
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptCrewRoles', camera, aux)).toBe(`${person.name} (Camera Operator)`);
  });

  it('uses the project roster and template pre-call outside a day repeat', () => {
    const project = seedProject((p) => { p.crewTemplate = { departmentPrecalls: { Camera: '-30m' } }; });
    const ctx = buildCtx(project);
    const fieldMap = getReportFieldMap(project);
    const camera = (resolveCollection(ctx, 'departments', undefined, undefined) as any[]).find(d => d.key === 'Camera');
    // Roster order follows the crew roles: Camera Operator, then 2nd AC.
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptCrew', camera)).toBe('People, Frank Capra');
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptCrewRoles', camera)).toBe('People (Camera Operator), Frank Capra (2nd AC)');
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptCrewCount', camera)).toBe('2');
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptPrecall', camera)).toBe('-30m');
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptCall', camera)).toBe('');
  });

  it('resolves the day call from the pre-call against the day\'s general call', () => {
    const project = seedProject((p) => { p.crewTemplate = { departmentPrecalls: { Camera: '-30m' } }; });
    const ctx = buildCtx(project);
    const fieldMap = getReportFieldMap(project);
    const day = (resolveCollection(ctx, 'days', undefined, undefined) as any[])[0];
    const camera = (resolveCollection(ctx, 'departments', undefined, day) as any[]).find(d => d.key === 'Camera');
    const call = reportFieldValueByKey(ctx, fieldMap, 'deptCall', camera, { dayDate: day.date });
    expect(call).toBeTruthy();
    expect(call).not.toBe(day.callTime);
    expect(reportFieldValueByKey(ctx, fieldMap, 'deptPrecall', camera, { dayDate: day.date })).toBe('-30m');
  });

  it('resolves @Camera attributes through the one registry (project context)', () => {
    const project = seedProject((p) => { p.crewTemplate = { departmentPrecalls: { Camera: '-30m' } }; });
    const ctx = buildCtx(project);
    const fieldMap = getReportFieldMap(project);
    const labelKey = composeLookupKey('departments', 'deptLabel', 'Camera');
    const crewKey = composeLookupKey('departments', 'deptCrew', 'Camera');
    expect(resolveReportTokens(ctx, fieldMap, `{{${labelKey}}}`, null)).toBe('Camera');
    expect(resolveReportTokens(ctx, fieldMap, `{{${crewKey}}}`, null)).toBe('People, Frank Capra');
    // Day context comes through the same auxiliary channel as normal fields.
    const day = (resolveCollection(ctx, 'days', undefined, undefined) as any[])[0];
    const callKey = composeLookupKey('departments', 'deptCall', 'Camera');
    const call = resolveReportTokens(ctx, fieldMap, `{{${callKey}}}`, null, { dayDate: day.date });
    expect(call).toBeTruthy();
  });
});

describe('element breakdown counts — unscheduled work and unique shoot days (roadmap 412)', () => {
  it('counts unscheduled scenes and unique shoot days alongside the scheduled set', () => {
    const project = seedProject((p: any) => {
      const version = p.versions.find((v: any) => v.id === p.activeVersionId) || p.versions[0];
      const stripRows = version.rows.filter((r: any) => r.type === 'SCENE' && r.containerId === 1);
      const boneyardRow = version.rows.find((r: any) => r.type === 'SCENE' && r.containerId == null);
      expect(stripRows.length).toBeGreaterThanOrEqual(2);
      expect(boneyardRow).toBeTruthy();
      // Two scenes in the SAME first section (same shoot day) + one boneyard scene.
      for (const row of [stripRows[0], stripRows[1], boneyardRow!]) {
        const scene = p.scenes.find((s: any) => s.id === row.sceneId);
        expect(scene).toBeTruthy();
        scene.props = scene.props ? `${scene.props}, TEST MIXED PROP` : 'TEST MIXED PROP';
      }
      p.breakdownElements = p.breakdownElements || {};
      p.breakdownElements.props = [...(p.breakdownElements.props || []), { id: 'TEST MIXED PROP', name: 'TEST MIXED PROP', boardId: '777' }];
    });
    const ctx = buildCtx(project);
    const fieldMap = getReportFieldMap(project);
    const el = (resolveCollection(ctx, 'elements', 'props', undefined, undefined) as any[])
      .find(e => e.name === 'TEST MIXED PROP');
    expect(el).toBeTruthy();
    expect(el.sceneCount).toBe(2);
    expect(el.unscheduledSceneCount).toBe(1);
    // Two scenes on the same section are ONE unique shoot day.
    expect(el.shootDayCount).toBe(1);
    expect(reportFieldValueByKey(ctx, fieldMap, 'unscheduledSceneCount', el)).toBe('1');
    expect(reportFieldValueByKey(ctx, fieldMap, 'shootDayCount', el)).toBe('1');

    // Every seed element's shoot-day count equals its distinct scheduled sections.
    const castEls = resolveCollection(ctx, 'cast', undefined, undefined) as any[];
    for (const c of castEls.slice(0, 8)) {
      const sectionIndices = new Set(
        c.sceneIds.map((id: string) => ctx.sceneInfos.find(si => si.scene.id === id)!.sectionIndex),
      );
      expect(c.shootDayCount).toBe(sectionIndices.size);
    }
  });

  it('agrees across Element Breakdown, report elements and scoped lookups for undated sections', () => {
    const project = seedProject();
    const version = project.versions.find((v: any) => v.id === project.activeVersionId) || project.versions[0];
    const calendar = (project.calendarVersions || []).find((c: any) => c.id === project.activeCalendarVersionId) || project.calendarVersions[0];
    const containerRows = version.rows
      .filter((r: any) => r.containerId != null && r.containerId !== -1)
      .sort((a: any, b: any) => (a.containerId || 0) - (b.containerId || 0) || a.order - b.order);
    const daybreak = computeRowData(
      containerRows, project.scenes, calendar?.productionStart || '2026-01-01',
      buildNonShootSet(calendar?.nonShootDates), containerRows.find((r: any) => r.type === 'DAYBREAK')?.daybreakCallTime,
    );
    const daySections = daybreak.sections.filter(s => !s.isPinned && s.rows.some(r => r.type === 'SCENE' && r.sceneId));
    expect(daySections.length).toBeGreaterThanOrEqual(2);
    const rowA = daySections[0].rows.find(r => r.type === 'SCENE' && r.sceneId)!;
    const rowB = daySections[1].rows.find(r => r.type === 'SCENE' && r.sceneId)!;
    const boneyardRow = version.rows.find((r: any) => r.type === 'SCENE' && r.containerId == null);
    expect(boneyardRow).toBeTruthy();
    for (const row of [rowA, rowB, boneyardRow!]) {
      const scene = project.scenes.find((s: any) => s.id === row.sceneId);
      scene.props = scene.props ? `${scene.props}, TEST UNDATED PROP` : 'TEST UNDATED PROP';
    }
    project.breakdownElements = project.breakdownElements || {};
    project.breakdownElements.props = [
      ...(project.breakdownElements.props || []),
      { id: 'TEST UNDATED PROP', name: 'TEST UNDATED PROP', boardId: '778' },
    ];
    // The second production section loses its date → its scene is unscheduled.
    daySections[1].date = '';
    const ctx = buildReportCtx(project, version, calendar, { sections: daybreak.sections, computedRows: daybreak.computedRows });
    const fieldMap = getReportFieldMap(project);
    const element = (resolveCollection(ctx, 'elements', 'props', undefined, undefined) as any[])
      .find(e => e.name === 'TEST UNDATED PROP');
    expect(element).toBeTruthy();
    // Scheduled set/pages stay the dated placed scene only; the undated-section
    // scene and the boneyard scene both count as unscheduled.
    expect(element.sceneCount).toBe(1);
    expect(element.sceneIds).toEqual([rowA.sceneId]);
    expect(element.unscheduledSceneCount).toBe(2);
    expect(element.shootDayCount).toBe(1);

    const sceneToSection = new Map<string, number>();
    for (const s of daybreak.sections) {
      for (const r of s.rows) {
        if (r.type === 'SCENE' && r.sceneId) sceneToSection.set(r.sceneId, s.index);
      }
    }
    const breakdown = buildElementBreakdownRows({
      scenes: project.scenes,
      category: 'props',
      project,
      placement: {
        sceneToSection,
        hasSectionDate: index => !!daybreak.sections.find(s => s.index === index)?.date,
        formatSectionDate: index => `Section ${index}`,
      },
    }).find(r => r.key === 'TEST UNDATED PROP')!;
    expect(breakdown.sceneCount).toBe(3);
    expect(breakdown.scheduledCount).toBe(1);
    expect(breakdown.unscheduledCount).toBe(2);
    expect(breakdown.shootDayCount).toBe(1);

    // Scoped lookup counts only matching scenes inside the scope, classified
    // by the same placement rule (an undated-scope scene is unscheduled).
    const undatedScope = scopeLookupTarget(ctx, fieldMap, 'elements', element, new Set([rowB.sceneId])) as any;
    expect(undatedScope.sceneCount).toBe(0);
    expect(undatedScope.unscheduledSceneCount).toBe(1);
    expect(undatedScope.shootDayCount).toBe(0);
    const datedScope = scopeLookupTarget(ctx, fieldMap, 'elements', element, new Set([rowA.sceneId])) as any;
    expect(datedScope.sceneCount).toBe(1);
    expect(datedScope.unscheduledSceneCount).toBe(0);
    expect(datedScope.shootDayCount).toBe(1);
    const mixedScope = scopeLookupTarget(ctx, fieldMap, 'elements', element, new Set([rowA.sceneId, rowB.sceneId])) as any;
    expect(mixedScope.sceneCount).toBe(1);
    expect(mixedScope.unscheduledSceneCount).toBe(1);
    expect(mixedScope.shootDayCount).toBe(1);
  });
});
