import { ensureReadableText } from '../contrast';
import {
  formulaLineRefDetails,
  type FormulaLineRefLabelMap,
  type LineRefProperty,
} from './formula';

/**
 * Formula line-reference highlights (roadmap 437) — the ONE pure mapping from
 * a stored canonical formula (`@<lineId>.<Property>`, optional leading `=`)
 * to ordered, coloured references shared by Σ hover cell highlights and the
 * FormulaField editor token colours.
 *
 * Colours are deterministic per distinct line+property key (so repeated
 * references reuse the same pair and a rename keeps the colour), distinct
 * within a formula, and opaque pairs with a contrast-checked foreground so
 * they read in both light and dark themes. Missing/deleted target lines and
 * unknown properties stay unhighlighted (no colour, no raw id).
 */
export interface FormulaHighlight {
  lineId: string;
  /** Canonical target property; `Total` is the target line's local base total
   *  in normal major units (before FX/fringes/markups), not a grand total. */
  property: LineRefProperty;
  color: string;
  backgroundColor: string;
}

/** Tailwind 100-on-700 pairs from the existing token palette family
 *  (reportTokens/statusTones/avatarIdentity): opaque, readable in light and
 *  dark themes, and distinct for both foreground and background. */
const RAW_PALETTE: ReadonlyArray<{ color: string; backgroundColor: string }> = [
  { color: '#dbeafe', backgroundColor: '#1d4ed8' }, // blue
  { color: '#d1fae5', backgroundColor: '#047857' }, // emerald
  { color: '#fce7f3', backgroundColor: '#be185d' }, // pink
  { color: '#ffedd5', backgroundColor: '#c2410c' }, // orange
  { color: '#e0e7ff', backgroundColor: '#4338ca' }, // indigo
  { color: '#cffafe', backgroundColor: '#0e7490' }, // cyan
  { color: '#ede9fe', backgroundColor: '#6d28d9' }, // violet
  { color: '#fef3c7', backgroundColor: '#b45309' }, // amber
  { color: '#ffe4e6', backgroundColor: '#be123c' }, // rose
  { color: '#dcfce7', backgroundColor: '#15803d' }, // green
  { color: '#ccfbf1', backgroundColor: '#0f766e' }, // teal
  { color: '#fae8ff', backgroundColor: '#a21caf' }, // fuchsia
  { color: '#e0f2fe', backgroundColor: '#0369a1' }, // sky
  { color: '#fef9c3', backgroundColor: '#a16207' }, // yellow
  { color: '#fee2e2', backgroundColor: '#b91c1c' }, // red
  { color: '#f3e8ff', backgroundColor: '#7e22ce' }, // purple
  { color: '#ecfccb', backgroundColor: '#4d7c0f' }, // lime
];

const HIGHLIGHT_PALETTE: ReadonlyArray<{ color: string; backgroundColor: string }> =
  RAW_PALETTE.map(pair => ({
    backgroundColor: pair.backgroundColor,
    color: ensureReadableText(pair.backgroundColor, pair.color, 4.5),
  }));

function highlightKey(lineId: string, property: LineRefProperty): string {
  return `${lineId}\u0000${property}`;
}

/** FNV-1a over the stable line+property key. */
function hashKey(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function hasLabel(labels: FormulaLineRefLabelMap | null | undefined, lineId: string): boolean {
  // No label map supplied: keep canonical refs, matching formulaDisplayExpression's
  // best-effort display when labels are unavailable.
  if (!labels) return true;
  let value: string | undefined;
  if (typeof (labels as ReadonlyMap<string, string>).get === 'function') {
    const map = labels as ReadonlyMap<string, string | undefined>;
    if (!map.has(lineId)) return false;
    value = map.get(lineId);
  } else {
    const record = labels as Readonly<Record<string, string | undefined>>;
    if (!Object.prototype.hasOwnProperty.call(record, lineId)) return false;
    value = record[lineId];
  }
  // Empty/undefined labels mean the target is not resolved; quoted label text
  // (e.g. `"Camera A"` or an apostrophe) is valid and left untouched.
  return typeof value === 'string' && value.trim().length > 0;
}

function assignPaletteSlots(keys: readonly string[]): Map<string, number> {
  const slots = new Map<string, number>();
  const used = new Set<number>();
  // Sort for assignment so expression order cannot swap colliding colours.
  for (const key of [...keys].sort()) {
    let slot = hashKey(key) % HIGHLIGHT_PALETTE.length;
    for (let step = 0; step < HIGHLIGHT_PALETTE.length && used.has(slot); step++) {
      slot = (slot + 1) % HIGHLIGHT_PALETTE.length;
    }
    used.add(slot);
    slots.set(key, slot);
  }
  return slots;
}

/**
 * Resolve a canonical stored formula (leading `=` optional) to ordered,
 * unique highlight entries. Repeated refs reuse one colour; missing target
 * lines, empty labels and unknown properties are omitted so the UI leaves
 * unresolved refs honestly unhighlighted.
 */
export function formulaHighlights(
  expression: string | null | undefined,
  labels?: FormulaLineRefLabelMap | null,
): FormulaHighlight[] {
  const text = String(expression ?? '').trim().replace(/^=/, '').trim();
  if (!text) return [];
  const refs = formulaLineRefDetails(text).flatMap(ref => {
    if (!ref.property) return [];
    if (!hasLabel(labels, ref.lineId)) return [];
    return [{ lineId: ref.lineId, property: ref.property }];
  });
  if (refs.length === 0) return [];
  const slots = assignPaletteSlots(refs.map(ref => highlightKey(ref.lineId, ref.property)));
  return refs.map(ref => {
    const slot = slots.get(highlightKey(ref.lineId, ref.property)) ?? 0;
    const pair = HIGHLIGHT_PALETTE[slot];
    return {
      lineId: ref.lineId,
      property: ref.property,
      color: pair.color,
      backgroundColor: pair.backgroundColor,
    };
  });
}
