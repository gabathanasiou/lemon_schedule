import type { Scene, ScheduleRow } from '../types';

const clean = (value: string | undefined | null): string => (value || '').replace(/\s+/g, ' ').trim();

/** Readable scene identity, e.g. "Scene 12. BACK ROOM DRUGSTORE". */
export function sceneLabel(scene?: Pick<Scene, 'sceneNumber' | 'set'> | null): string {
  const number = clean(scene?.sceneNumber);
  const set = clean(scene?.set);
  if (!number && !set) return 'Scene';
  const head = number ? `Scene ${number}` : 'Scene';
  return set ? `${head}. ${set}` : head;
}

/** Accessible name for a field inside a scene row: "Scene 12. DRUGSTORE — Duration". */
export function sceneFieldLabel(scene: Pick<Scene, 'sceneNumber' | 'set'> | null | undefined, columnLabel: string): string {
  return `${sceneLabel(scene)} — ${columnLabel}`;
}

/** Readable identity for a non-scene strip row (note, break, daybreak). */
export function rowLabel(
  row: Pick<ScheduleRow, 'type' | 'sceneId' | 'noteText' | 'breakLabel' | 'daybreakLabel' | 'pinned'>,
  scenes: readonly Pick<Scene, 'id' | 'sceneNumber' | 'set'>[] = [],
): string {
  if (row.type === 'SCENE') {
    const scene = scenes.find(s => s.id === row.sceneId);
    return sceneLabel(scene);
  }
  if (row.type === 'NOTE') {
    const text = clean(row.noteText);
    return text ? `Note: ${text.length > 36 ? `${text.slice(0, 36)}…` : text}` : 'Note';
  }
  if (row.type === 'BREAK') {
    const label = clean(row.breakLabel);
    return label ? `Break ${label}` : 'Break';
  }
  if (row.type === 'DAYBREAK') {
    const label = clean(row.daybreakLabel);
    return label && label.toUpperCase() !== 'DAYBREAK' ? `Day break (${label})` : 'Day break';
  }
  return 'Row';
}

export function rowFieldLabel(
  row: Pick<ScheduleRow, 'type' | 'sceneId' | 'noteText' | 'breakLabel' | 'daybreakLabel' | 'pinned'>,
  scenes: readonly Pick<Scene, 'id' | 'sceneNumber' | 'set'>[],
  columnLabel: string,
): string {
  return `${rowLabel(row, scenes)} — ${columnLabel}`;
}

