import React from 'react';
import {
  formulaDisplayExpression, FORMULA_MISSING_LINE_LABEL,
  type FormulaLineRefLabelMap, type LineRefProperty,
} from '../../lib/budget/formula';
import type { BudgetUnit } from '../../types';
import { formulaHighlights } from '../../lib/budget/formulaHighlights';

/** Roadmap 435/437 — one readable Σ-tooltip expression run. Reference runs
 *  carry the canonical line id + property and the same palette pair the
 *  formula editor tokens and referenced-cell highlights use. Unresolved
 *  targets stay plain text (`Missing line`), never a raw line id/UUID. */
export type FormulaTooltipRun =
  | { kind: 'text'; text: string }
  | {
      kind: 'ref';
      text: string;
      lineId: string;
      property: LineRefProperty;
      color: string;
      backgroundColor: string;
    };

/**
 * Split a stored canonical formula into tooltip runs using the canonical
 * display bindings (`formulaDisplayExpression` refs) and `formulaHighlights`
 * colours. Never inspects display text with a regex and never exposes ids:
 * deleted targets render with `missingLabel` (`Missing line`).
 */
export function formulaTooltipRuns(
  expression: string | null | undefined,
  labels?: FormulaLineRefLabelMap | null,
  units?: readonly BudgetUnit[],
): FormulaTooltipRun[] {
  const source = String(expression ?? '').trim();
  if (!source) return [];
  const display = formulaDisplayExpression(source, labels ?? undefined, {
    missingLabel: FORMULA_MISSING_LINE_LABEL,
    units,
  });
  const highlightByKey = new Map(
    formulaHighlights(source, labels).map(item => [`${item.lineId}\u0000${item.property}`, item]),
  );
  const runs: FormulaTooltipRun[] = [];
  let cursor = 0;
  for (const ref of display.refs) {
    const at = display.display.indexOf(ref.token, cursor);
    if (at < 0) continue;
    if (at > cursor) runs.push({ kind: 'text', text: display.display.slice(cursor, at) });
    const highlight = highlightByKey.get(`${ref.lineId}\u0000${ref.property}`);
    if (highlight) {
      runs.push({
        kind: 'ref',
        text: ref.token,
        lineId: ref.lineId,
        property: ref.property,
        color: highlight.color,
        backgroundColor: highlight.backgroundColor,
      });
    } else {
      runs.push({ kind: 'text', text: ref.token });
    }
    cursor = at + ref.token.length;
  }
  if (cursor < display.display.length) runs.push({ kind: 'text', text: display.display.slice(cursor) });
  return runs;
}

/**
 * Σ glyph tooltip: a literal `Formula` title plus the readable expression with
 * each resolved `@Line.Property` token in its matching formula colour. When a
 * referenced `Total` target's visible cell includes fringes (so it is not the
 * referenced base amount and stays unhighlighted), a clear note says so.
 */
export function FormulaTooltip({
  expression,
  labels,
  units,
  inexactTotal = false,
}: {
  expression: string;
  labels?: FormulaLineRefLabelMap | null;
  units?: readonly BudgetUnit[];
  inexactTotal?: boolean;
}) {
  const runs = React.useMemo(() => formulaTooltipRuns(expression, labels, units), [expression, labels, units]);
  return (
    <div
      className="max-w-sm break-words rounded bg-[var(--ui-tooltip-bg)] px-2 py-1.5 text-xs text-[var(--ui-tooltip-text)] shadow"
      data-budget-glyph-tooltip="formula"
    >
      <div className="font-medium" data-glyph-tooltip-title>Formula</div>
      <div className="mt-0.5 text-[11px] leading-5" data-glyph-tooltip-expression>
        <span aria-hidden="true" className="select-none">=</span>
        {runs.map((run, index) => run.kind === 'ref' ? (
          <span
            key={`${run.lineId}:${run.property}:${index}`}
            data-formula-reference=""
            data-formula-line-id={run.lineId}
            data-formula-property={run.property}
            style={{
              color: run.color,
              backgroundColor: run.backgroundColor,
              borderRadius: 2,
              padding: '0 2px',
            }}
          >
            {run.text}
          </span>
        ) : (
          <React.Fragment key={index}>{run.text}</React.Fragment>
        ))}
      </div>
      {inexactTotal && (
        <div className="mt-0.5 text-[10px] leading-4 opacity-80" data-glyph-tooltip-note>
          Total (base) — excludes fringes
        </div>
      )}
    </div>
  );
}
