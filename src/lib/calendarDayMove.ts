import type { NonShootDate, ScheduleRow } from '../types';
import { applyNonShootDateMapping } from './events';

export interface DayBlock {
  content: ScheduleRow[];
  daybreakRow?: ScheduleRow;
  origIdx: number;
}

/** Split the ordered scheduled rows into day blocks closed by their daybreak row. */
export function buildDayBlocks(scheduled: ScheduleRow[]): { blocks: DayBlock[]; tail: ScheduleRow[] } {
  const blocks: DayBlock[] = [];
  let currentContent: ScheduleRow[] = [];
  for (const r of scheduled) {
    if (r.type === 'DAYBREAK') {
      blocks.push({ content: currentContent, daybreakRow: r, origIdx: blocks.length });
      currentContent = [];
    } else {
      currentContent.push(r);
    }
  }
  return { blocks, tail: currentContent };
}

/** Rebuild the flat row array from day blocks (date/status moves share this). */
export function rebuildRowsFromBlocks(blocks: DayBlock[], tail: ScheduleRow[], boneyard: ScheduleRow[]): ScheduleRow[] {
  const rebuilt: ScheduleRow[] = [];
  for (const block of blocks) {
    rebuilt.push(...block.content);
    if (block.daybreakRow) rebuilt.push(block.daybreakRow);
  }
  rebuilt.push(...tail);
  const combined = [...boneyard, ...rebuilt];
  combined.forEach((r, i) => { r.order = i; });
  return combined;
}

export interface CalendarDaySection {
  index: number;
  rows: ScheduleRow[];
  daybreakRow?: ScheduleRow;
  label?: string;
  isPinned?: boolean;
}

export type CalendarDayMoveMode = 'swap' | 'insert-before' | 'insert-after';

export interface CalendarDayMoveInput {
  rows: ScheduleRow[];
  sections: readonly CalendarDaySection[];
  sectionDateMap: ReadonlyMap<number, string>;
  nonShootDates?: NonShootDate[];
  /** Actual section.index of the day being moved (production day; not pinned). */
  sourceIndex: number;
  /** Actual section.index of the target day cell. */
  targetIndex: number;
  mode: CalendarDayMoveMode;
}

export interface CalendarDayMoveResult {
  rows: ScheduleRow[];
  nonShootDates: NonShootDate[];
  mapping: Map<string, string>;
  /** Resulting section index where the moved day's content landed. */
  targetIndex: number;
  targetDate?: string;
}

/**
 * Pure whole-day move with the exact drag semantics (useCalendarDrag):
 * insert shifts the day block earlier/later, swap exchanges two day cells.
 * Call times + day properties (daybreakMeta) travel with their day, and the
 * calendar version's day status/events are remapped across the affected dates.
 * Returns null for a no-op / invalid (pinned or missing) move.
 */
export function moveProductionDay(input: CalendarDayMoveInput): CalendarDayMoveResult | null {
  const { rows, sections, sectionDateMap, nonShootDates = [], sourceIndex, targetIndex, mode } = input;
  if (sourceIndex < 0 || targetIndex < 0) return null;
  if (sourceIndex === targetIndex && mode === 'swap') return null;

  const allRows = rows.map(r => ({ ...r }));
  const boneyard = allRows.filter(r => r.containerId == null);
  const scheduled = allRows.filter(r => r.containerId != null).sort((a, b) => a.order - b.order);
  const { blocks, tail } = buildDayBlocks(scheduled);
  if (sourceIndex >= blocks.length || targetIndex >= blocks.length) return null;
  const sourceSection = sections.find(s => s.index === sourceIndex);
  if (!sourceSection || sourceSection.isPinned) return null;
  const targetSection = sections.find(s => s.index === targetIndex);
  if (!targetSection || targetSection.isPinned) return null;

  let mapping = new Map<string, string>();
  let landedIndex = targetIndex;

  if (mode === 'swap') {
    if (sourceIndex === targetIndex) return null;
    const sourceBlock = blocks[sourceIndex];
    const targetBlock = blocks[targetIndex];
    if (!sourceBlock || !targetBlock) return null;
    const swapContent = [...targetBlock.content];
    targetBlock.content = [...sourceBlock.content];
    sourceBlock.content = swapContent;

    // Exchange call times + day properties (pinned index 0 is never touched).
    if (sourceIndex > 0 && targetIndex > 0) {
      const srcAbove = blocks[sourceIndex - 1].daybreakRow;
      const tgtAbove = blocks[targetIndex - 1].daybreakRow;
      if (srcAbove && tgtAbove) {
        const a = srcAbove.daybreakCallTime;
        const b = tgtAbove.daybreakCallTime;
        srcAbove.daybreakCallTime = b;
        tgtAbove.daybreakCallTime = a;
        const srcMeta = srcAbove.daybreakMeta;
        const tgtMeta = tgtAbove.daybreakMeta;
        if (tgtMeta) srcAbove.daybreakMeta = tgtMeta;
        else delete srcAbove.daybreakMeta;
        if (srcMeta) tgtAbove.daybreakMeta = srcMeta;
        else delete tgtAbove.daybreakMeta;
      }
    }
    const sourceDate = sectionDateMap.get(sourceIndex);
    const targetDate = sectionDateMap.get(targetIndex);
    if (sourceDate && targetDate) {
      mapping = new Map([[sourceDate, targetDate], [targetDate, sourceDate]]);
    }
    landedIndex = targetIndex;
  } else {
    let insertT = mode === 'insert-after' ? targetIndex + 1 : targetIndex;
    insertT = Math.max(1, Math.min(blocks.length, insertT));
    if (sourceIndex === insertT || sourceIndex + 1 === insertT) return null;

    const callTimeOfDay = new Map<number, string>();
    const metaOfDay = new Map<number, ScheduleRow['daybreakMeta']>();
    for (let i = 1; i < blocks.length; i++) {
      const db = blocks[i - 1].daybreakRow;
      callTimeOfDay.set(i, db?.daybreakCallTime || '08:00');
      metaOfDay.set(i, db?.daybreakMeta);
    }

    const moved = blocks.splice(sourceIndex, 1)[0];
    const newIndex = insertT > sourceIndex ? insertT - 1 : insertT;
    blocks.splice(newIndex, 0, moved);

    for (let i = 1; i < blocks.length; i++) {
      const gov = blocks[i - 1].daybreakRow;
      if (gov) {
        gov.daybreakCallTime = callTimeOfDay.get(blocks[i].origIdx) || '08:00';
        const meta = metaOfDay.get(blocks[i].origIdx);
        if (meta) gov.daybreakMeta = meta;
        else delete gov.daybreakMeta;
      }
    }

    const lo = Math.min(sourceIndex, newIndex);
    const hi = Math.max(sourceIndex, newIndex);
    for (let p = lo; p <= hi; p++) {
      const before = sectionDateMap.get(p);
      const after = sectionDateMap.get(blocks[p].origIdx);
      if (before && after) mapping.set(before, after);
    }
    landedIndex = newIndex;
  }

  const nextRows = rebuildRowsFromBlocks(blocks, tail, boneyard);
  const nextNonShoot = applyNonShootDateMapping(nonShootDates, mapping);
  return {
    rows: nextRows,
    nonShootDates: nextNonShoot,
    mapping,
    targetIndex: landedIndex,
    targetDate: sectionDateMap.get(landedIndex),
  };
}
