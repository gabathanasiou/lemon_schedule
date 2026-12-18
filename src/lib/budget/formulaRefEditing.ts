import { canonicalLineRefProperty, type LineRefProperty } from './formula';

/**
 * Compound formula-reference editing (RM-433).
 *
 * FormulaField displays canonical `@<lineId>.<Property>` refs as friendlier
 * `@<label>.<Property>` atoms via `bindings`/`baseOwners`, while storage stays
 * canonical. These pure helpers give the plain-text field atomic component
 * keyboard behaviour without changing the stored expression shape:
 * - arrows cross one whole reference in a step (Shift selects it);
 * - Backspace after a reference peels ONLY its property, leaving `@Label.`
 *   (an incomplete draft that opens the property picker and can never commit a
 *   bare line id); a second Backspace removes that bare reference;
 * - Delete from before a reference removes the reference;
 * - Enter on exactly one selected reference is handled by FormulaField
 *   (opens the property picker at the dot, restoring the original selection on
 *   Escape).
 */
export interface FormulaRefRange {
  /** Absolute start/end of `@<label>.<Property>` in the display draft. */
  start: number;
  end: number;
  /** End of the base token (the dot sits at baseEnd). */
  baseEnd: number;
  /** First character after the dot (property start). */
  propertyStart: number;
  base: string;
  lineId: string;
  property: LineRefProperty;
}

export interface FormulaTextSelection {
  start: number;
  end: number;
}

function clamp(value: number, length: number): number {
  return Math.max(0, Math.min(Math.trunc(value), length));
}

/** Find every display reference atom backed by a base binding. Longest bases
 *  win (labels may contain spaces/punctuation); unknown properties are skipped
 *  so they stay editable as plain invalid text rather than rebinding. */
export function formulaRefRanges(
  draft: string,
  baseOwners: Readonly<Record<string, string>>,
): FormulaRefRange[] {
  const text = String(draft ?? '');
  const bases = Object.keys(baseOwners)
    .filter(base => base.startsWith('@') && base.length > 1 && baseOwners[base])
    .sort((a, b) => b.length - a.length);
  if (!text || bases.length === 0) return [];
  const out: FormulaRefRange[] = [];
  for (let i = 0; i < text.length;) {
    if (text[i] !== '@') { i++; continue; }
    const base = bases.find(candidate => text.startsWith(candidate, i));
    if (!base) { i++; continue; }
    const afterBase = text.slice(i + base.length);
    if (!afterBase.startsWith('.')) { i++; continue; }
    const propMatch = /^\.([A-Za-z_][A-Za-z0-9_]*)(?![A-Za-z0-9_])/.exec(afterBase);
    if (!propMatch) { i++; continue; }
    const property = canonicalLineRefProperty(propMatch[1]);
    if (!property) { i += base.length + propMatch[0].length; continue; }
    const baseEnd = i + base.length;
    const propertyStart = baseEnd + 1;
    const end = propertyStart + propMatch[1].length;
    out.push({
      start: i,
      end,
      baseEnd,
      propertyStart,
      base,
      lineId: baseOwners[base],
      property,
    });
    i = end;
  }
  return out;
}

/** The one full reference exactly matching a non-empty selection. */
export function formulaRefForSelection(
  ranges: readonly FormulaRefRange[],
  selection: FormulaTextSelection,
): FormulaRefRange | null {
  if (selection.start === selection.end) return null;
  const hits = ranges.filter(range => range.start === selection.start && range.end === selection.end);
  return hits.length === 1 ? hits[0] : null;
}

/** Atomic ArrowLeft/ArrowRight (and Shift selection) over reference atoms. */
export function formulaRefArrowSelection(
  ranges: readonly FormulaRefRange[],
  selection: FormulaTextSelection,
  key: 'ArrowLeft' | 'ArrowRight',
  shift: boolean,
): FormulaTextSelection | null {
  const { start, end } = selection;
  if (shift) {
    if (key === 'ArrowLeft' && start === end) {
      const range = ranges.find(candidate => candidate.end === start);
      if (range && range.start < range.end) return { start: range.start, end: range.end };
    }
    if (key === 'ArrowRight' && start === end) {
      const range = ranges.find(candidate => candidate.start === start);
      if (range && range.start < range.end) return { start: range.start, end: range.end };
    }
    return null;
  }
  if (start !== end) return null;
  const caret = start;
  if (key === 'ArrowLeft') {
    const range = ranges.find(candidate => caret === candidate.end || (caret > candidate.start && caret < candidate.end));
    if (!range) return null;
    return { start: range.start, end: range.start };
  }
  const range = ranges.find(candidate => caret === candidate.start || (caret > candidate.start && caret < candidate.end));
  if (!range) return null;
  return { start: range.end, end: range.end };
}

export interface FormulaRefEdit {
  draft: string;
  selection: FormulaTextSelection;
}

/** Backspace at the end of a reference peels its property only (`@Label.`),
 *  leaving an incomplete draft that opens the property picker. Backspace after
 *  that bare `@Label.` removes the whole bare reference. Returns null for every
 *  ordinary character edit so native deletion still runs. */
export function formulaRefBackspace(
  draft: string,
  ranges: readonly FormulaRefRange[],
  caret: number,
  baseOwners: Readonly<Record<string, string>> = {},
): FormulaRefEdit | null {
  const text = String(draft ?? '');
  const range = ranges.find(candidate => caret === candidate.end);
  if (range) {
    const next = text.slice(0, range.propertyStart) + text.slice(range.end);
    const at = range.propertyStart;
    return { draft: next, selection: { start: at, end: at } };
  }
  // Second Backspace: the caret sits right after a bare `<base>.` (no property).
  const before = text.slice(0, caret);
  if (before.endsWith('.')) {
    const bases = new Set([
      ...ranges.map(item => item.base),
      ...Object.keys(baseOwners).filter(base => base.startsWith('@') && base.length > 1),
    ]);
    for (const base of [...bases].sort((a, b) => b.length - a.length)) {
      const bare = `${base}.`;
      if (!before.endsWith(bare)) continue;
      const start = caret - bare.length;
      const previous = start > 0 ? text[start - 1] : '';
      if (previous && /[A-Za-z0-9_@]/.test(previous)) continue;
      return {
        draft: text.slice(0, start) + text.slice(caret),
        selection: { start, end: start },
      };
    }
  }
  return null;
}

/** Forward Delete at the start of a reference removes the whole atom. */
export function formulaRefDelete(
  draft: string,
  ranges: readonly FormulaRefRange[],
  selection: FormulaTextSelection,
): FormulaRefEdit | null {
  if (selection.start !== selection.end) return null;
  const range = ranges.find(candidate => candidate.start === selection.start);
  if (!range) return null;
  return {
    draft: String(draft ?? '').slice(0, range.start) + String(draft ?? '').slice(range.end),
    selection: { start: range.start, end: range.start },
  };
}

export function clampFormulaSelection(selection: FormulaTextSelection, length: number): FormulaTextSelection {
  return {
    start: clamp(selection.start, length),
    end: clamp(selection.end, length),
  };
}
