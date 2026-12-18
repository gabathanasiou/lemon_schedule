import { canonicalLineRefProperty, type LineRefProperty } from '../../lib/budget/formula';
import type { FormulaFieldKey } from '../../lib/budget/formulaEntry';

/** Editor-only helpers for `FormulaField`: column-matched property defaults,
 *  and mapping canonical reference colours onto display-draft token ranges. */

/** Default property for the column being edited: Qty → Qty, Rate → Rate,
 *  X/Mult → Mult. Used only to pre-highlight the property picker; explicit
 *  suffix filtering and manual choice stay governed by the shared picker. */
export function columnDefaultProperty(field: FormulaFieldKey): LineRefProperty {
  if (field === 'rate') return 'Rate';
  if (field === 'x') return 'Mult';
  return 'Qty';
}

export interface FormulaReferenceColor {
  lineId: string;
  property: string;
  color: string;
  backgroundColor: string;
}

export interface FormulaHighlightSegment {
  start: number;
  end: number;
  /** End of the base label; the dot sits at `baseEnd` and the property
   *  starts at `propertyStart` (`baseEnd + 1`). */
  baseEnd: number;
  propertyStart: number;
  lineId: string;
  property: LineRefProperty;
  color: string;
  backgroundColor: string;
}

function pairKey(lineId: string, property: string): string {
  return `${lineId}\u0000${property.toLowerCase()}`;
}

/**
 * Locate highlightable `@<label>.<Property>` token ranges in the display
 * draft, using the field's canonical bindings (`baseOwners`) and the
 * `formulaHighlights` colours keyed by `lineId + property`. Unknown, partial
 * or invalid properties are skipped — the caller only asks for segments when
 * serialization succeeded, so an invalid draft never paints a wrong range.
 */
export function formulaDisplayHighlightSegments(
  draft: string,
  baseOwners: Readonly<Record<string, string>>,
  highlights: readonly FormulaReferenceColor[],
): FormulaHighlightSegment[] {
  const text = String(draft ?? '');
  if (!text || highlights.length === 0) return [];
  const colors = new Map<string, FormulaReferenceColor>();
  for (const highlight of highlights) {
    if (!highlight || typeof highlight.lineId !== 'string' || typeof highlight.property !== 'string') continue;
    if (!highlight.color && !highlight.backgroundColor) continue;
    colors.set(pairKey(highlight.lineId, highlight.property), highlight);
  }
  const bases = Object.keys(baseOwners)
    .filter(base => base.startsWith('@') && base.length > 1)
    .sort((a, b) => b.length - a.length);
  if (bases.length === 0) return [];
  const segments: FormulaHighlightSegment[] = [];
  for (let i = 0; i < text.length;) {
    if (text[i] !== '@') { i++; continue; }
    const base = bases.find(candidate => text.startsWith(candidate, i));
    if (!base) { i++; continue; }
    const afterBase = text.slice(i + base.length);
    if (!afterBase.startsWith('.')) { i++; continue; }
    const propertyMatch = /^\.([A-Za-z_][A-Za-z0-9_]*)/.exec(afterBase);
    if (!propertyMatch) { i++; continue; }
    const property = canonicalLineRefProperty(propertyMatch[1]);
    if (!property) { i++; continue; }
    const lineId = baseOwners[base];
    const end = i + base.length + propertyMatch[0].length;
    const color = colors.get(pairKey(lineId, property));
    if (color) {
      segments.push({
        start: i,
        end,
        baseEnd: i + base.length,
        propertyStart: i + base.length + 1,
        lineId,
        property,
        color: color.color,
        backgroundColor: color.backgroundColor,
      });
    }
    i = end;
  }
  return segments;
}

/** Split display text around highlight segments for the editor's mirror layer. */
export function formulaHighlightRuns(
  text: string,
  segments: readonly FormulaHighlightSegment[],
): Array<
  | { kind: 'text'; text: string }
  | { kind: 'highlight'; text: string; segment: FormulaHighlightSegment }
> {
  if (segments.length === 0) return text ? [{ kind: 'text', text }] : [];
  const runs: Array<
    | { kind: 'text'; text: string }
    | { kind: 'highlight'; text: string; segment: FormulaHighlightSegment }
  > = [];
  let cursor = 0;
  for (const segment of segments) {
    if (segment.start < cursor || segment.end <= segment.start || segment.end > text.length) continue;
    if (segment.start > cursor) runs.push({ kind: 'text', text: text.slice(cursor, segment.start) });
    runs.push({ kind: 'highlight', text: text.slice(segment.start, segment.end), segment });
    cursor = segment.end;
  }
  if (cursor < text.length) runs.push({ kind: 'text', text: text.slice(cursor) });
  return runs;
}
