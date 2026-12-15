import { CastMember, CustomCategoryDef, ScriptAnnotation } from '../../types';
import { ImportResult } from './shared';
import { buildNewScene, buildSceneFields } from './sceneFields';
import { emitImportSetup, collectImportedSets } from './commitShared';
import { normalizeSceneNumber } from '../script';
import { generateUUID } from '../utils';
import type { SceneDiffEntry } from './scriptDiff';

/**
 * Per-entry user decision in the script-diff acceptance stage (roadmap 38):
 * - `apply`  modified pair → take the script's field values (keep current id)
 * - `keep`   modified/removed → leave the current scene untouched (default for
 *            removed — the stripboard/schedule investment survives)
 * - `add`    added scene → append to the boneyard
 * - `skip`   unchanged / ignored
 * - `remove` removed scene → delete (goes to trash; user-confirmed)
 */
export type DiffDecision = 'apply' | 'keep' | 'add' | 'skip' | 'remove';

export function defaultDecision(entry: SceneDiffEntry): DiffDecision {
  // A probable collision (same number, no content overlap) is never auto-applied.
  if (entry.collision) return 'keep';
  switch (entry.status) {
    case 'modified': return 'apply';
    case 'added': return 'add';
    case 'removed': return 'keep';
    default: return 'skip';
  }
}

export interface CommitScriptDiffParams {
  dispatch: (action: any) => void;
  result: ImportResult;
  entries: SceneDiffEntry[];
  /** Parallel to `entries`; missing → defaultDecision. */
  decisions: (DiffDecision | undefined)[];
  castIdMap: Map<string, string>;
  newCustomCategories: string[];
  existingCastMembers: CastMember[];
  /** Cast renames detected by the diff: the new name maps to the EXISTING
   *  member id (so the member is renamed, not duplicated). */
  castRenames?: { from: string; to: string }[];
  /** Per-entry set of Scene field keys to KEEP (not take from the script).
   *  Absent/empty = take every changed field (the default). The screenplay
   *  body is always taken from the new script. */
  fieldKeeps?: (Set<string> | undefined)[];
  /** Raw → canonical INT-EXT / day-night values (roadmap 127) applied to the
   *  incoming scene values at commit time. */
  headingValues?: { intExt?: Record<string, string>; dayNight?: Record<string, string> };
  /** Tags re-anchored through the body replacement (roadmap 132 Part F); the
   *  modal computes these from the block alignment. Written AFTER the SET (which
   *  drops the old body's positional tags). */
  finalAnnotations?: ScriptAnnotation[];
  projectTitle?: string;
  reEnableCategories?: string[];
  existingCustomCategoryKeys?: string[];
  customCategories?: CustomCategoryDef[];
}

/** Apply an accepted script diff in place — matched scenes keep their ids (and
 *  their stripboard rows / call times / ribbons); added scenes land in the
 *  boneyard; removals are opt-in. One undo entry for the whole accept. */
export function commitScriptDiff({
  dispatch,
  result,
  entries,
  decisions,
  castIdMap,
  newCustomCategories,
  existingCastMembers,
  castRenames = [],
  fieldKeeps = [],
  headingValues,
  projectTitle,
  reEnableCategories = [],
  existingCustomCategoryKeys = [],
  finalAnnotations = [],
  customCategories = [],
}: CommitScriptDiffParams): void {
  const addedSceneIdByNumber = new Map<string, string>();
  dispatch({ type: 'BATCH_START' });
  try {
    if (projectTitle) {
      dispatch({ type: 'UPDATE_PROJECT', payload: { title: projectTitle } });
    }
    // A renamed character keeps its member id: map the new name to the existing
    // id so `emitImportSetup` renames (never adds a duplicate / orphan).
    const resolvedCastIdMap = new Map(castIdMap);
    for (const rename of castRenames) {
      const existing = existingCastMembers.find(c => c.name.toUpperCase() === rename.from.toUpperCase());
      if (existing) resolvedCastIdMap.set(rename.to, String(existing.id));
    }
    emitImportSetup({
      dispatch,
      result,
      castIdMap: resolvedCastIdMap,
      newCustomCategories,
      existingCastMembers,
      reEnableCategories,
      existingCustomCategoryKeys,
      customCategories,
    });

    const importedSets = new Set<string>();
    const mappedScene = (ps: import('./shared').ParsedScene): import('./shared').ParsedScene => headingValues
      ? {
          ...ps,
          intExt: headingValues.intExt?.[(ps.intExt || '').toUpperCase()] || ps.intExt,
          dayNight: headingValues.dayNight?.[(ps.dayNight || '').toUpperCase()] || ps.dayNight,
        }
      : ps;
    entries.forEach((entry, index) => {
      const decision = decisions[index] ?? defaultDecision(entry);
      if (entry.status === 'modified' && decision === 'apply' && entry.oldScene && entry.newScene) {
        const incoming = mappedScene(entry.newScene);
        const full = buildSceneFields(incoming, resolvedCastIdMap) as Record<string, unknown>;
        const keep = fieldKeeps[index];
        const patch: Record<string, unknown> = { id: entry.oldScene.id };
        // The number is diffable too — keep yours when unchecking it.
        if (!keep?.has('sceneNumber')) patch.sceneNumber = full.sceneNumber;
        for (const [key, value] of Object.entries(full)) {
          if (key === 'id' || key === 'sceneNumber' || key === 'pageCount' || key === 'pageCountDecimal') continue;
          if (keep?.has(key)) continue; // user keeps their current value for this field
          patch[key] = value;
        }
        if (!keep?.has('pageCount')) {
          if ('pageCount' in full) patch.pageCount = full.pageCount;
          if ('pageCountDecimal' in full) patch.pageCountDecimal = full.pageCountDecimal;
        }
        dispatch({ type: 'UPDATE_SCENE', payload: patch });
        for (const name of collectImportedSets(entry.newScene)) importedSets.add(name);
      } else if (entry.status === 'added' && decision === 'add' && entry.newScene) {
        const scene = buildNewScene(mappedScene(entry.newScene), resolvedCastIdMap);
        addedSceneIdByNumber.set(normalizeSceneNumber(entry.newScene.sceneNumber), scene.id);
        dispatch({ type: 'ADD_SCENE', payload: scene });
        for (const name of collectImportedSets(entry.newScene)) importedSets.add(name);
      } else if (entry.status === 'removed' && decision === 'remove' && entry.oldScene) {
        dispatch({ type: 'DELETE_SCENE', payload: entry.oldScene.id });
      }
    });
    for (const name of importedSets) {
      dispatch({ type: 'ADD_ELEMENT', payload: { category: 'set', element: { id: name, name } } });
    }
    if (result.script) {
      dispatch({ type: 'SET_SCRIPT_DOCUMENT', payload: { document: result.script } });
    }
    // Tags re-anchored through the body replacement (roadmap 132 Part F) …
    for (const annotation of finalAnnotations) {
      dispatch({ type: 'ADD_SCRIPT_ANNOTATION', payload: { annotation } });
    }
    // … and recognised spans seeded on newly-added scenes (no old body to remap).
    for (const seed of result.annotations || []) {
      const sceneId = addedSceneIdByNumber.get(normalizeSceneNumber(seed.sceneNumber));
      if (!sceneId) continue;
      dispatch({
        type: 'ADD_SCRIPT_ANNOTATION',
        payload: {
          annotation: {
            id: generateUUID(),
            sceneId,
            blockIndex: seed.blockIndex,
            start: seed.start,
            end: seed.end,
            text: seed.text,
            category: seed.category,
            elementKey: seed.elementKey,
            recognized: true,
          },
        },
      });
    }
  } finally {
    dispatch({ type: 'BATCH_COMMIT' });
  }
}
