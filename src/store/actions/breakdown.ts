import { Project, ProjectElement, ScheduleVersion, VersionTrashItem } from '../../types';
import { getSceneFieldValue } from '../reducer';
import type { Action, State } from '../reducer';
import { generateUUID } from '../../lib/utils';
import { cascadeCastInDayMeta } from '../../lib/dayMeta';
import { getFieldItems, isMultiValue } from '../../lib/categories';
import { nextBoardId } from '../../lib/boardIds';
import { dedupeLinks, renameElementInLinks } from '../../lib/links';
import { cascadeAnnotationRename } from '../../lib/scriptAnnotations';
import { reconcileCastPayIdentity, type CastPayIdentityChange } from '../../lib/payCastIdentity';
import type { RuleTrashItem, ElementTrashItem, CategoryTrashItem } from '../../types';

export type ApplyChange = (p: Project) => State;

export function caseAddRule(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_RULE') return state;
  return applyChange({
    ...state.present,
    rules: [...(state.present.rules || []), action.payload]
  });
}

export function caseUpdateRule(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_RULE') return state;
  return applyChange({
    ...state.present,
    rules: (state.present.rules || []).map(r => r.id === action.payload.id ? action.payload : r)
  });
}

export function caseDeleteRule(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_RULE') return state;
  const rule = (state.present.rules || []).find(r => r.id === action.payload);
  if (!rule) return state;
  const trashItem: RuleTrashItem = {
    rule: { ...rule },
    deletedAt: Date.now(),
  };
  return applyChange({
    ...state.present,
    rules: (state.present.rules || []).filter(r => r.id !== action.payload),
    rulesTrash: [...(state.present.rulesTrash || []), trashItem],
  });
}

export function caseRestoreRuleFromTrash(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RESTORE_RULE_FROM_TRASH') return state;
  const item = (state.present.rulesTrash || []).find(t => t.rule.id === action.payload);
  if (!item) return state;
  return applyChange({
    ...state.present,
    rules: [...(state.present.rules || []), item.rule],
    rulesTrash: (state.present.rulesTrash || []).filter(t => t.rule.id !== action.payload),
  });
}

function withCastPayIdentity(project: Project, change: CastPayIdentityChange): Project {
  return reconcileCastPayIdentity(project, change).project;
}

/** Follow/clear cast Board-ID keys in every scheduled day's call overrides
 *  and added-element lists (including version trash). */
function cascadeCastInProjectDayMeta(project: Project, fromId: string, toId?: string): Project {
  let changed = false;
  const mapVersion = (version: ScheduleVersion): ScheduleVersion => {
    let versionChanged = false;
    const rows = (version.rows || []).map(row => {
      if (!row.daybreakMeta) return row;
      const nextMeta = cascadeCastInDayMeta(row.daybreakMeta, fromId, toId);
      if (nextMeta === row.daybreakMeta) return row;
      versionChanged = true;
      if (nextMeta) return { ...row, daybreakMeta: nextMeta };
      const { daybreakMeta: _dropped, ...rest } = row;
      return rest;
    });
    if (!versionChanged) return version;
    changed = true;
    return { ...version, rows };
  };
  const versions = (project.versions || []).map(mapVersion);
  let versionTrash: VersionTrashItem[] | undefined = project.versionTrash;
  if (versionTrash && versionTrash.length > 0) {
    let trashChanged = false;
    const nextTrash = versionTrash.map(item => {
      const nextVersion = mapVersion(item.version);
      if (nextVersion === item.version) return item;
      trashChanged = true;
      return { ...item, version: nextVersion };
    });
    if (trashChanged) versionTrash = nextTrash;
  }
  if (!changed) return project;
  return { ...project, versions, ...(versionTrash ? { versionTrash } : {}) };
}

export function caseAddCastMember(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_CAST_MEMBER') return state;
  const existing = state.present.castMembers || [];
  const recycled = !existing.some(c => c.id === action.payload.id);
  const cms = [...existing, action.payload];
  const next: Project = {
    ...state.present,
    castMembers: cms,
  };
  return applyChange(recycled
    ? withCastPayIdentity(cascadeCastInProjectDayMeta(next, String(action.payload.id)), { kind: 'create', id: action.payload.id })
    : next);
}

export function caseUpdateCastMember(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_CAST_MEMBER') return state;
  // Merge, never replace: callers that patch one field (the naming modal sends
  // {id, name}) must not wipe the performer details (roadmap 157).
  const cms = (state.present.castMembers || []).map(c => c.id === action.payload.id ? { ...c, ...action.payload } : c);
  return applyChange({
    ...state.present,
    castMembers: cms,
  });
}

export function caseDeleteCastMember(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_CAST_MEMBER') return state;
  const id = action.payload;
  const cms = (state.present.castMembers || []).filter(c => c.id !== id);
  const next: Project = {
    ...state.present,
    scenes: state.present.scenes.map(scene => {
      const items = scene.cast.split(',').map(x => x.trim()).filter(x => x !== id);
      return { ...scene, cast: items.join(', ') };
    }),
    castMembers: cms,
  };
  const withMeta = cascadeCastInProjectDayMeta(next, String(id));
  return applyChange(withCastPayIdentity(withMeta, { kind: 'delete', id }));
}

export function caseAddElement(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_ELEMENT') return state;
  const { category, element } = action.payload;
  if (category === 'cast') {
    const existing = state.present.castMembers || [];
    const dup = existing.find(c => c.id === element.id);
    const updated = dup
      ? existing.map(c => c.id === element.id ? { ...c, ...element } : c)
      : [...existing, element];
    const next: Project = { ...state.present, castMembers: updated };
    return applyChange(dup
      ? next
      : withCastPayIdentity(cascadeCastInProjectDayMeta(next, String(element.id)), { kind: 'create', id: element.id }));
  }
  const existing = state.present.breakdownElements[category] || [];
  const dedupKey = element.id || element.name.toLowerCase();
  const existingIdx = existing.findIndex(e => (e.id || e.name.toLowerCase()) === dedupKey);
  if (existingIdx >= 0) {
    return applyChange({
      ...state.present,
      breakdownElements: { ...state.present.breakdownElements, [category]: existing.map(e => ((e.id || e.name.toLowerCase()) === dedupKey ? { ...e, ...element, id: element.id || e.id } : e)) },
    });
  }
  // Roadmap 257: every non-cast element is numbered on create (next after the
  // highest, never renumbering an explicit value). Cast allocates in its own
  // commit flow because its id IS the reference key.
  return applyChange({
    ...state.present,
    breakdownElements: { ...state.present.breakdownElements, [category]: [...existing, { ...element, boardId: element.boardId || nextBoardId(existing.map(e => e.boardId || '')) }] },
  });
}

export function caseUpdateElement(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_ELEMENT') return state;
  const { category, id, updates } = action.payload;
  let list = state.present.breakdownElements[category] || [];
  if (list.length === 0) {
    if (category === 'cast') {
      list = (state.present.castMembers || []).map(m => ({ ...m }));
    } else {
      const ids = new Set<string>();
      for (const s of state.present.scenes) {
        const val = getSceneFieldValue(s, category);
        if (!val) continue;
        for (const item of getFieldItems(category, val, state.present.customCategories)) ids.add(item);
      }
      list = [...ids].sort().map(item => ({ id: item, name: item }));
    }
  }
  const isCast = category === 'cast';
  let old = isCast
    ? list.find(e => e.id === id)
    : list.find(e => e.id.toLowerCase() === id.toLowerCase());
  if (!old) {
    const newElement = { id: updates.id || id, name: updates.name || '', ...(updates.boardId !== undefined ? { boardId: updates.boardId } : {}) };
    const next: Project = {
      ...state.present,
      breakdownElements: { ...state.present.breakdownElements, [category]: [...list, newElement] },
      castMembers: isCast
        ? [...(state.present.castMembers || []), newElement]
        : state.present.castMembers || [],
    };
    return applyChange(isCast
      ? withCastPayIdentity(next, { kind: 'create', id: newElement.id })
      : next);
  }
  const newElement = { ...old, ...updates, id: updates.id || old.id };
  const newList = list.map(e => (isCast ? e.id === id : e.id.toLowerCase() === id.toLowerCase()) ? newElement : e);

  let newScenes = state.present.scenes;
  if (isCast && updates.id && updates.id !== id) {
    const oldLower = id.toLowerCase();
    newScenes = state.present.scenes.map(scene => {
      const val = getSceneFieldValue(scene, category);
      if (!val) return scene;
      const items = val.split(',').map(x => x.trim());
      const idx = items.findIndex(x => x.toLowerCase() === oldLower);
      if (idx < 0) return scene;
      items[idx] = updates.id!;
      return { ...scene, [category]: items.join(', ') };
    });
  } else if (!isCast && updates.name && updates.name !== old.name) {
    if (!isMultiValue(category, state.present.customCategories)) {
      const oldUpper = old.name.toUpperCase();
      newScenes = state.present.scenes.map(scene => {
        const val = getSceneFieldValue(scene, category);
        if (!val || val.toUpperCase() !== oldUpper) return scene;
        return { ...scene, [category]: updates.name! };
      });
    } else {
      const oldLower = old.name.toLowerCase();
      newScenes = state.present.scenes.map(scene => {
        const val = getSceneFieldValue(scene, category);
        if (!val) return scene;
        const items = val.split(',').map(x => x.trim());
        let changed = false;
        const seen = new Set<string>();
        const out: string[] = [];
        for (const item of items) {
          if (item.toLowerCase() === oldLower) {
            changed = true;
            const key = updates.name!.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(updates.name!);
          } else {
            const key = item.toLowerCase();
            if (seen.has(key)) { changed = true; continue; }
            seen.add(key);
            out.push(item);
          }
        }
        if (!changed) return scene;
        return { ...scene, [category]: out.join(', ') };
      });
    }
  }

  // Screenplay tags point at the element (cast by id, others by name) — a
  // rename/id-change must update them in the SAME batch or they dangle
  // (roadmap 132 Part B; name-keyed only, cast ids are stable on rename).
  let newAnnotations = state.present.scriptAnnotations;
  if (isCast) {
    if (updates.id && updates.id !== id) newAnnotations = cascadeAnnotationRename(newAnnotations, category, String(id), String(updates.id));
  } else if (updates.name && updates.name !== old.name) {
    newAnnotations = cascadeAnnotationRename(newAnnotations, category, old.name, updates.name);
  }

  // Links reference element values — a rename / Board-ID change must rewrite
  // them in the SAME batch or links dangle (roadmap 308).
  let newLinks = state.present.links;
  if (newLinks) {
    if (isCast && updates.id && updates.id !== id) {
      newLinks = renameElementInLinks(newLinks, category, String(id), String(updates.id));
    } else if (!isCast && updates.name && updates.name !== old.name) {
      newLinks = renameElementInLinks(newLinks, category, old.name, updates.name);
    }
  }

  const next: Project = {
    ...state.present,
    scenes: newScenes,
    scriptAnnotations: newAnnotations,
    links: newLinks,
    breakdownElements: isCast
      ? state.present.breakdownElements
      : { ...state.present.breakdownElements, [category]: newList },
    castMembers: isCast
      ? (state.present.castMembers || []).map(c => c.id === id ? newElement : c)
      : state.present.castMembers,
  };
  const withCastMeta = isCast && updates.id && updates.id !== id
    ? cascadeCastInProjectDayMeta(next, String(id), String(updates.id))
    : next;
  return applyChange(isCast && updates.id && updates.id !== id
    ? withCastPayIdentity(withCastMeta, { kind: 'rename', fromId: id, toId: updates.id })
    : withCastMeta);
}

export function caseDeleteElement(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_ELEMENT') return state;
  const { category, id } = action.payload;
  const isCast = category === 'cast';
  const list = isCast
    ? (state.present.castMembers || []).map(m => ({ ...m }))
    : state.present.breakdownElements[category] || [];
  const el = list.find(e => e.id === id);
  const matchLower = isCast ? id.toLowerCase() : (el?.name ?? id).toLowerCase();
  const trashItem: ElementTrashItem = {
    category,
    element: el ? { ...el } : { id, name: '' },
    deletedAt: Date.now(),
  };
  const next: Project = {
    ...state.present,
    scenes: state.present.scenes.map(scene => {
      const val = getSceneFieldValue(scene, category);
      if (!val) return scene;
      const items = getFieldItems(category, val, state.present.customCategories).filter(x => x.toLowerCase() !== matchLower);
      return { ...scene, [category]: items.join(', ') };
    }),
    breakdownElements: isCast
      ? state.present.breakdownElements
      : {
          ...state.present.breakdownElements,
          [category]: list.filter(e => e.id !== id),
        },
    castMembers: isCast
      ? (state.present.castMembers || []).filter(c => c.id !== id)
      : state.present.castMembers,
    elementsTrash: [...state.present.elementsTrash, trashItem],
  };
  const withCastMeta = isCast ? cascadeCastInProjectDayMeta(next, String(id)) : next;
  return applyChange(isCast
    ? withCastPayIdentity(withCastMeta, { kind: 'delete', id: String(id) })
    : withCastMeta);
}

/**
 * Applies a full per-category edit set atomically (one undo entry per category):
 * - `renames`: {oldName -> newName} mappings. Each scene value matching an
 *   oldName (case-insensitive) becomes newName; values are deduped per field.
 *   Old and new names are matched against the ORIGINAL field contents, so
 *   name swaps (boat -> rowboat + rowboat -> boat) stay correct.
 * - `removes`: elements to drop from the list. Their names are stripped from
 *   scene fields (unless already remapped). `toTrash` entries are recoverable.
 * - `adds`: new elements, inserted only when the name is not already present.
 *
 * Cast is handled separately (ID-keyed) and never reaches this action.
 */
export function caseMergeElements(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'MERGE_ELEMENTS') return state;
  const { category, renames, removes, adds } = action.payload;
  const isCast = category === 'cast';
  if (isCast) return state;
  const list = state.present.breakdownElements[category] || [];

  const renameMap = new Map<string, string>();
  for (const rn of renames) {
    if (!rn.newName) continue;
    renameMap.set(rn.oldName.trim().toLowerCase(), rn.newName);
  }
  // Element ids are exact names — removal must be case-sensitive, otherwise
  // absorbing "FISHING BOAT" would also delete the distinct "fishing boat".
  const removeIdSet = new Set<string>();
  const removeNameSet = new Set<string>();
  const trashItems: ElementTrashItem[] = [];
  for (const rm of removes) {
    removeIdSet.add(rm.id);
    removeNameSet.add(rm.name.toLowerCase());
    if (rm.toTrash) {
      const el = list.find(e => e.id === rm.id);
      trashItems.push({ category, element: el ? { ...el } : { id: rm.id, name: rm.name }, deletedAt: Date.now() });
    }
  }

  const next: ProjectElement[] = [];
  const finalNames = new Set<string>();
  // Names a rename PRODUCES. Only those absorb an existing element — an
  // unrelated edit must never silently collapse a pre-existing case-variant
  // pair (roadmap 250: 'car'/'CAR' stay distinct until a rename or an explicit
  // merge involves them).
  const renameTargets = new Set<string>();
  for (const rn of renames) {
    if (rn.newName) renameTargets.add(rn.newName.trim().toLowerCase());
  }
  for (const e of list) {
    if (removeIdSet.has(e.id)) continue;
    const mapped = renameMap.get((e.name || '').trim().toLowerCase());
    const final = mapped !== undefined ? { ...e, name: mapped } : e;
    const key = (final.name || '').toLowerCase();
    if ((mapped !== undefined || renameTargets.has(key)) && finalNames.has(key)) continue;
    finalNames.add(key);
    next.push(final);
  }
  for (const a of adds) {
    const key = (a.name || '').toLowerCase();
    if (finalNames.has(key)) continue;
    finalNames.add(key);
    next.push({ id: a.id || a.name, name: a.name, boardId: a.boardId || nextBoardId(next.map(e => e.boardId || '')) });
  }

  const scenes = state.present.scenes.map(scene => {
    const val = getSceneFieldValue(scene, category);
    if (!val) return scene;
    const items = getFieldItems(category, val, state.present.customCategories);
    let changed = false;
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of items) {
      const lower = item.toLowerCase();
      const mapped = renameMap.get(lower);
      if (mapped !== undefined) {
        if (seen.has(mapped.toLowerCase())) { changed = true; continue; }
        seen.add(mapped.toLowerCase());
        if (mapped !== item) changed = true;
        out.push(mapped);
      } else if (removeNameSet.has(lower) && !finalNames.has(lower)) {
        // Only strip a value when no surviving element still carries its name
        // (case-variant absorptions keep the surviving value in scenes).
        changed = true;
      } else {
        if (seen.has(lower)) { changed = true; continue; }
        seen.add(lower);
        out.push(item);
      }
    }
    if (!changed) return scene;
    return { ...scene, [category]: out.join(', ') };
  });

  const hasChanges = scenes !== state.present.scenes
    || trashItems.length > 0
    || next.length !== list.length
    || next.some((e, i) => e.id !== list[i]?.id || e.name !== list[i]?.name);
  if (!hasChanges) return state;

  // Renames / merges move link values to the survivor and dedupe.
  let newLinks = state.present.links;
  if (newLinks && renames.length > 0) {
    for (const rn of renames) newLinks = renameElementInLinks(newLinks, category, rn.oldName, rn.newName);
    newLinks = dedupeLinks(newLinks);
  }

  return applyChange({
    ...state.present,
    scenes,
    links: newLinks,
    breakdownElements: { ...state.present.breakdownElements, [category]: next },
    elementsTrash: trashItems.length > 0
      ? [...state.present.elementsTrash, ...trashItems]
      : state.present.elementsTrash,
  });
}

export function caseRestoreElementFromTrash(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RESTORE_ELEMENT_FROM_TRASH') return state;
  const item = state.present.elementsTrash.find(t => t.element.id === action.payload);
  if (!item) return state;
  const { category, element } = item;
  if (category === 'cast') {
    const existing = state.present.castMembers || [];
    // Never create duplicate Board IDs or let the restored person inherit a
    // newer holder's agreement/Budget links. Refuse while the ID is occupied.
    if (existing.some(c => c.id === element.id)) return state;
    const next: Project = {
      ...state.present,
      castMembers: [...existing, element],
      elementsTrash: state.present.elementsTrash.filter(t => t.element.id !== action.payload),
    };
    // Restore brings the person back but never revives a stale/recycled live
    // agreement or Budget link from a previous holder of the Board ID.
    return applyChange(withCastPayIdentity(
      cascadeCastInProjectDayMeta(next, String(element.id)),
      { kind: 'delete', id: String(element.id) },
    ));
  }
  const existing = state.present.breakdownElements[category] || [];
  // Roadmap 257: a restored element keeps its number; one trashed before the
  // field existed gets the next free one (restore is a create).
  const restored = element.boardId
    ? element
    : { ...element, boardId: nextBoardId(existing.map(e => e.boardId || '')) };
  return applyChange({
    ...state.present,
    breakdownElements: {
      ...state.present.breakdownElements,
      [category]: [...existing, restored],
    },
    elementsTrash: state.present.elementsTrash.filter(t => t.element.id !== action.payload),
  });
}

export function caseAddCustomCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_CUSTOM_CATEGORY') return state;
  return applyChange({
    ...state.present,
    customCategories: [...state.present.customCategories, action.payload],
  });
}

export function caseRenameCustomCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RENAME_CUSTOM_CATEGORY') return state;
  const { key, label } = action.payload;
  return applyChange({
    ...state.present,
    customCategories: state.present.customCategories.map(c =>
      c.key === key ? { ...c, label } : c
    ),
  });
}

export function caseUpdateCustomCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_CUSTOM_CATEGORY') return state;
  const { key, ...updates } = action.payload;
  return applyChange({
    ...state.present,
    customCategories: state.present.customCategories.map(c =>
      c.key === key ? { ...c, ...updates } : c
    ),
  });
}

export function caseDeleteCustomCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_CUSTOM_CATEGORY') return state;
  const key = action.payload;
  const def = state.present.customCategories.find(c => c.key === key);
  if (!def) return state;
  const elements = state.present.breakdownElements[key] || [];
  const sceneValues: Record<string, string> = {};
  for (const scene of state.present.scenes) {
    const val = getSceneFieldValue(scene, key);
    if (val) sceneValues[scene.id] = val;
  }
  const trashItem: CategoryTrashItem = {
    category: { ...def },
    elements: elements.map(e => ({ ...e })),
    sceneValues,
    deletedAt: Date.now(),
  };
  return applyChange({
    ...state.present,
    customCategories: state.present.customCategories.filter(c => c.key !== key),
    scenes: state.present.scenes.map(s => ({ ...s, [key]: undefined })),
    breakdownElements: (() => {
      const next = { ...state.present.breakdownElements };
      delete next[key];
      return next;
    })(),
    categoryTrash: [...state.present.categoryTrash, trashItem],
  });
}

export function caseRestoreCategoryFromTrash(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RESTORE_CATEGORY_FROM_TRASH') return state;
  const item = state.present.categoryTrash.find(t => t.category.key === action.payload);
  if (!item) return state;
  return applyChange({
    ...state.present,
    customCategories: [...state.present.customCategories, item.category],
    scenes: state.present.scenes.map(s => {
      const val = item.sceneValues[s.id];
      return val ? { ...s, [item.category.key]: val } : s;
    }),
    breakdownElements: {
      ...state.present.breakdownElements,
      [item.category.key]: item.elements,
    },
    categoryTrash: state.present.categoryTrash.filter(t => t.category.key !== action.payload),
  });
}

export function caseHideCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'HIDE_CATEGORY') return state;
  return applyChange({
    ...state.present,
    hiddenCategories: [...state.present.hiddenCategories.filter(k => k !== action.payload), action.payload],
  });
}

export function caseShowCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SHOW_CATEGORY') return state;
  return applyChange({
    ...state.present,
    hiddenCategories: state.present.hiddenCategories.filter(k => k !== action.payload),
  });
}

export function caseRestoreHiddenCategory(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RESTORE_HIDDEN_CATEGORY') return state;
  return applyChange({
    ...state.present,
    hiddenCategories: state.present.hiddenCategories.filter(k => k !== action.payload),
  });
}

export function caseToggleElementLock(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'TOGGLE_ELEMENT_LOCK') return state;
  const { category, id } = action.payload;
  const locks = { ...(state.present.lockedElementIds || {}) };
  const list = new Set(locks[category] || []);
  if (list.has(id)) list.delete(id);
  else list.add(id);
  locks[category] = [...list].sort();
  return applyChange({
    ...state.present,
    lockedElementIds: locks,
  });
}

export function caseSetCategoryLabel(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_CATEGORY_LABEL') return state;
  return applyChange({
    ...state.present,
    categoryLabels: { ...state.present.categoryLabels, [action.payload.key]: action.payload.label },
  });
}
