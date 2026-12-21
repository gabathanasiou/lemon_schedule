import { looksLikeRelativeStart } from '../../lib/relativeExpression';
import {
  resolveTypedFormulaLineRefs, type FormulaLineRefsContext,
} from '../../lib/budget/formulaLinePicker';
import { sameFormulaBindings } from './formulaFieldEditor';

/** Pure input-draft transform for `FormulaField`'s kit adapter: relative math
 *  operator glyphs (`*`→`×`, `/`→`÷`) and RM-433 typed `@Label.Property`
 *  auto-tokenisation with native caret mapping. */

export interface FormulaDraftTransformSelection {
  start: number;
  end: number;
}

export interface FormulaDraftTransformOptions {
  relativeOperator?: '+' | '-' | '*' | '/' | null;
  lineRefsActive: boolean;
  lineRefs?: FormulaLineRefsContext;
  lineRefLabels?: FormulaLineRefsContext['labels'];
  bindings: Readonly<Record<string, string>>;
}

export interface FormulaDraftTransformResult {
  /** Display draft after glyph rewrite / typed-reference canonicalisation. */
  display: string;
  caret: number;
  end: number;
  bindings: Record<string, string>;
  bindingsChanged: boolean;
}

export function transformFormulaFieldInputDraft(
  raw: string,
  selection: FormulaDraftTransformSelection,
  options: FormulaDraftTransformOptions,
): FormulaDraftTransformResult {
  const {
    relativeOperator, lineRefsActive, lineRefs, lineRefLabels, bindings,
  } = options;
  const shownRaw = relativeOperator && looksLikeRelativeStart(raw)
    ? raw.replace(/\*/g, '×').replace(/\//g, '÷')
    : raw;
  const rawStart = Math.min(selection.start, raw.length);
  const rawEnd = Math.min(Math.max(selection.start, selection.end), raw.length);
  let nextDraft = shownRaw;
  let nextCaret = Math.min(rawStart, shownRaw.length);
  let nextEnd = Math.min(rawEnd, shownRaw.length);
  let nextBindings = bindings as Record<string, string>;
  if (lineRefsActive && lineRefs) {
    const resolved = resolveTypedFormulaLineRefs(shownRaw, bindings, lineRefs.targets, lineRefLabels ?? {}, {
      includeTrailing: false,
      caret: nextCaret,
    });
    if (resolved.changed) {
      nextDraft = resolved.display;
      nextCaret = resolved.caret;
      if (resolved.display !== shownRaw) {
        if (rawEnd > rawStart) {
          const endResolved = resolveTypedFormulaLineRefs(shownRaw, bindings, lineRefs.targets, lineRefLabels ?? {}, {
            includeTrailing: false,
            caret: rawEnd,
          });
          nextEnd = Math.max(nextCaret, endResolved.caret);
        } else {
          nextEnd = nextCaret;
        }
      } else {
        nextEnd = Math.max(nextCaret, nextEnd);
      }
      nextBindings = resolved.bindings;
    } else {
      nextEnd = Math.max(nextCaret, nextEnd);
    }
  } else {
    nextEnd = Math.max(nextCaret, nextEnd);
  }
  const bindingsChanged = !sameFormulaBindings(nextBindings, bindings);
  return {
    display: nextDraft,
    caret: nextCaret,
    end: Math.max(nextCaret, nextEnd),
    bindings: bindingsChanged ? nextBindings : bindings as Record<string, string>,
    bindingsChanged,
  };
}
