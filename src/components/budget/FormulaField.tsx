import React from 'react';
import { createPortal } from 'react-dom';
import {
  FormulaInput,
  type FormulaInputHandle, type FormulaKeyContext, type FormulaSelectionChange,
  type FormulaSuggestion, type FormulaSuggestionProvider,
} from '@gabriel/ui-kit';
import { useGlideModalShield } from '../../lib/glideModalShield';
import { useEscapeCapture } from '../../lib/dropdown';
import { useCurrentDocument } from '../../lib/popoutTarget';
import { insertFormulaText, type FormulaBookEntry } from '../../lib/budget/formulaBook';
import type { FormulaPreview } from '../../lib/budget/formulaEntry';
import type { BudgetUnit } from '../../types';
import { formulaDisplayExpression } from '../../lib/budget/formula';
import { formulaHighlights } from '../../lib/budget/formulaHighlights';
import type { FormulaLineRefsContext } from '../../lib/budget/formulaLinePicker';
import {
  buildFormulaFieldPreview, buildFormulaFieldSuggestionResult, columnDefaultProperty,
  formulaFieldBaseOwners, formulaFieldDecorations, formulaFragmentAtCaret,
  planFormulaEntryInsert, sameFormulaBindings, serializeFormulaFieldDraft,
  type FormulaFieldSerialization,
} from './formulaFieldEditor';
import {
  formulaFieldInputClassName, formulaInlineInputStyle, formulaInlineRootStyle,
} from './formulaFieldInline';
import { findFormulaFieldInput } from './formulaFieldDom';
import { useFormulaInlineGeometry } from '../formulaInlineOverlay';
import { useFormulaFieldBook } from './useFormulaFieldBook';
import { transformFormulaFieldInputDraft } from './formulaFieldDraftTransform';
import { planFormulaCompoundRefKey } from './formulaFieldKeyPlan';
import { FormulaFieldBookLayer, FormulaFieldLeadingChrome } from './FormulaFieldChrome';

export interface FormulaFieldInline {
  portal?: HTMLElement | null;
  /** Enter/Tab finish the cell edit (`onDraftChange` keeps the Glide overlay's
   *  temp cell in sync so click-away commits once). `changed` is false when
   *  the draft still equals the committed baseline, so the host can close
   *  without a write; Escape calls `onCancel` and never writes. */
  onCommit: (value: string, info: { changed: boolean; movement: [number, number] }) => void;
  onCancel: () => void;
  /** A typed leading `=` was consumed to start a fresh expression: the host
   *  resets its draft baseline to empty so a blank fresh draft cancels (never
   *  clears the stored expression) and the overlay temp cell stays untouched. */
  onEntryTrigger?: () => void;
}

type SuggestionPayload =
  | { kind: 'line'; lineId: string; base: string }
  | { kind: 'property'; property: string; base: string; lineId: string }
  | { kind: 'lineAction' }
  | { kind: 'entry'; entry?: FormulaBookEntry };

/**
 * Formula input (roadmap 346): the Budget adapter over the shared kit
 * `FormulaInput` shell. The kit owns the plain-text input/textarea core, the
 * suggestion menu, preview popover, reference decoration mirror and
 * focus/caret/wrap mechanics; this adapter owns Budget's canonical display ↔
 * storage bindings (line/unit references), the two-stage line/property
 * suggestion model, typed `@Label.Property` tokenisation, compound-reference
 * keyboard editing (RM-433), relative/absolute math modes and the inline Glide
 * overlay box. `value`/`onCommit`/`onDraftChange`/`preview` always use
 * canonical stored expressions.
 */
export function FormulaField({
  value, onCommit, entries, readOnly, ariaLabel, placeholder,
  inline, preview, onDraftChange, lineRefs, units, onFormulaPreviewChange,
  relativeOperator, canToggleRelativeMode, relativeBaseLabel, absoluteMathMode,
  onAbsoluteModeShortcut, onAbsoluteModeExit, preserveEntryPrefix,
}: {
  value: string;
  onCommit: (value: string) => void;
  entries: FormulaBookEntry[];
  readOnly?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  /** Keep a leading `=` in the controlled display/commit (Globals hosts that
   *  show `=formula` vs a plain number). Default consumes it as the trigger. */
  preserveEntryPrefix?: boolean;
  inline?: FormulaFieldInline;
  preview?: (draft: string) => FormulaPreview | null;
  onDraftChange?: (draft: string) => void;
  lineRefs?: FormulaLineRefsContext;
  /** Budget units: displays `@<unitId>.Unit` refs with current unit names and
   *  serializes them back to stable ids. Also works without line refs (globals). */
  units?: readonly BudgetUnit[];
  onFormulaPreviewChange?: (canonicalExpression: string | null) => void;
  /** Leading operator switches the inline editor from formula to relative edit. */
  relativeOperator?: '+' | '-' | '*' | '/' | null;
  /** Show a clickable mode badge that toggles Math ↔ Formula draft shape. */
  canToggleRelativeMode?: boolean;
  relativeBaseLabel?: string;
  absoluteMathMode?: boolean;
  onAbsoluteModeShortcut?: () => void;
  onAbsoluteModeExit?: () => void;
}) {
  const doc = useCurrentDocument();
  const lineRefsActive = lineRefs != null;
  const lineRefLabels = lineRefsActive ? lineRefs?.labels : undefined;
  const unitsActive = (units?.length ?? 0) > 0;
  const seed = React.useMemo(
    () => lineRefsActive || unitsActive
      ? formulaDisplayExpression(value, lineRefLabels, unitsActive ? { units } : undefined)
      : { display: value, bindings: {} as Record<string, string>, refs: [] },
    [value, lineRefsActive, lineRefLabels, unitsActive, units],
  );
  const seedRef = React.useRef(seed);
  seedRef.current = seed;

  const wrapperRef = React.useRef<HTMLDivElement>(null);
  const formulaRef = React.useRef<FormulaInputHandle>(null);
  const inlineDoneRef = React.useRef(false);
  const savedCaretRef = React.useRef(seed.display.length);
  const refSelectionBackupRef = React.useRef<{ start: number; end: number } | null>(null);
  const pendingSelectionRef = React.useRef<{ value: string; start: number; end: number } | null>(null);
  const composingRef = React.useRef(false);
  const resolvingRef = React.useRef(false);
  const onDraftChangeRef = React.useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  const onFormulaPreviewChangeRef = React.useRef(onFormulaPreviewChange);
  onFormulaPreviewChangeRef.current = onFormulaPreviewChange;

  const [draftView, setDraftView] = React.useState(seed.display);
  const [bindings, setBindings] = React.useState<Record<string, string>>(seed.bindings);
  const [pendingBase, setPendingBase] = React.useState<{ base: string; lineId: string } | null>(null);
  const [focused, setFocused] = React.useState(false);
  const [dismissedDraft, setDismissedDraft] = React.useState<string | null>(null);
  const [liveSelection, setLiveSelection] = React.useState({
    start: seed.display.length, end: seed.display.length, draft: seed.display,
  });
  const draftRef = React.useRef(draftView);
  const bindingsRef = React.useRef(bindings);
  const pendingBaseRef = React.useRef(pendingBase);
  const lastFormulaPreviewRef = React.useRef<string | null>(null);
  const { bookOpen, bookOpenRef, openBook, closeBook } = useFormulaFieldBook({
    readOnly, wrapperRef, formulaRef, inlineDoneRef, savedCaretRef, setFocused,
  });
  useGlideModalShield(Boolean(inline) && bookOpen);

  const knownLineIds = React.useMemo(() => {
    const ids = new Set<string>();
    if (lineRefsActive && lineRefs) {
      for (const target of lineRefs.targets) ids.add(target.id);
      for (const id of Object.keys(lineRefs.labels)) ids.add(id);
    }
    return ids;
  }, [lineRefsActive, lineRefs]);
  const baseOwners = React.useMemo(
    () => formulaFieldBaseOwners(bindings, pendingBase, knownLineIds),
    [bindings, pendingBase, knownLineIds],
  );
  const baseOwnersRef = React.useRef(baseOwners);
  baseOwnersRef.current = baseOwners;
  const columnProperty = lineRefsActive && lineRefs ? columnDefaultProperty(lineRefs.field) : null;

  const setBindingsNow = (next: Record<string, string>) => {
    bindingsRef.current = next;
    setBindings(next);
  };
  const setPendingBaseNow = (next: { base: string; lineId: string } | null) => {
    pendingBaseRef.current = next;
    setPendingBase(next);
  };
  const resetAdapterToSeed = () => {
    const fresh = seedRef.current;
    setPendingBaseNow(null);
    if (!sameFormulaBindings(bindingsRef.current, fresh.bindings)) setBindingsNow(fresh.bindings);
    draftRef.current = fresh.display;
    setDraftView(fresh.display);
    setLiveSelection({ start: fresh.display.length, end: fresh.display.length, draft: fresh.display });
    setDismissedDraft(null);
  };
  React.useEffect(() => {
    if (focused) return;
    resetAdapterToSeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, focused]);
  React.useEffect(() => {
    if (!readOnly) return;
    setFocused(false);
    resetAdapterToSeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, seed]);

  const serializeLive = (display: string): FormulaFieldSerialization => serializeFormulaFieldDraft(
    display, value.trim(), {
      lineRefsActive, lineRefs, lineRefLabels, knownLineIds,
      bindings: bindingsRef.current, pendingBase: pendingBaseRef.current, unitsActive,
    },
  );
  const renderSerialization = React.useMemo(
    () => serializeFormulaFieldDraft(draftView, value.trim(), {
      lineRefsActive, lineRefs, lineRefLabels, knownLineIds, bindings, pendingBase, unitsActive,
    }),
    [draftView, value, lineRefsActive, lineRefs, lineRefLabels, knownLineIds, bindings, pendingBase, unitsActive],
  );
  const serializedExpression = renderSerialization.serializedExpression;
  const canonicalDraft = renderSerialization.canonicalDraft;
  const canonicalDraftRef = React.useRef(canonicalDraft);
  canonicalDraftRef.current = canonicalDraft;
  const prevCanonicalRef = React.useRef(canonicalDraft);

  React.useEffect(() => {
    if (prevCanonicalRef.current === canonicalDraft) return;
    prevCanonicalRef.current = canonicalDraft;
    onDraftChangeRef.current?.(canonicalDraft);
  }, [canonicalDraft]);

  const previewCanonical = !readOnly && focused && serializedExpression !== null && serializedExpression.trim() !== ''
    ? serializedExpression.trim()
    : null;
  React.useEffect(() => {
    if (lastFormulaPreviewRef.current === previewCanonical) return;
    lastFormulaPreviewRef.current = previewCanonical;
    onFormulaPreviewChangeRef.current?.(previewCanonical);
  }, [previewCanonical]);
  React.useEffect(() => () => {
    if (lastFormulaPreviewRef.current === null) return;
    lastFormulaPreviewRef.current = null;
    onFormulaPreviewChangeRef.current?.(null);
  }, []);

  // Native caret restore after a controlled display rewrite (RM-433 typed
  // token canonicalisation / relative glyph swap) — runs before paint.
  React.useLayoutEffect(() => {
    const pending = pendingSelectionRef.current;
    if (!pending) return;
    pendingSelectionRef.current = null;
    if (draftView !== pending.value || composingRef.current) return;
    const el = findFormulaFieldInput(wrapperRef.current);
    if (!el || el.ownerDocument?.activeElement !== el || el.value !== pending.value) return;
    const start = Math.max(0, Math.min(pending.start, el.value.length));
    const end = Math.max(start, Math.min(pending.end, el.value.length));
    if (el.selectionStart !== start || el.selectionEnd !== end) el.setSelectionRange(start, end);
    savedCaretRef.current = start;
  }, [draftView]);

  const previewFor = (display: string): FormulaPreview | null =>
    buildFormulaFieldPreview(serializeLive(display), preview, relativeOperator);
  // Relative-math ghost left side: host preview equation (raw, not stripped).
  const relativeEquation = (() => {
    if (!inline || !relativeOperator) return null;
    let equation: FormulaPreview['equation'] | undefined;
    if (focused && !readOnly && renderSerialization.serializationError === null && preview) {
      equation = preview(renderSerialization.canonicalDraft)?.equation;
    }
    return equation ?? (relativeBaseLabel ? { left: relativeBaseLabel, right: '', result: '' } : null);
  })();
  const inlineReady = React.useCallback(() => {
    const h = formulaRef.current;
    if (!h) return;
    const draftText = h.getDraft();
    const length = draftText.length;
    setFocused(true);
    // A relative-math (`+`/`-`/`*`/`/`) or `@` line-ref seed is an entry
    // prefix, not a selected value: typing must append to it, never replace
    // the operator. Ordinary formula cell edits still select the whole draft.
    const entrySeed = Boolean(relativeOperator) || draftText === '@';
    if (entrySeed) {
      h.focusAt(length);
      savedCaretRef.current = length;
    } else {
      h.focusAt(0, length);
      savedCaretRef.current = 0;
    }
    onDraftChangeRef.current?.(canonicalDraftRef.current);
  }, [relativeOperator]);
  const { overlayMarkerRef, inlineCell, inlineGeometry } = useFormulaInlineGeometry({
    inline: Boolean(inline),
    wrapperRef,
    draft: draftView,
    placeholder,
    relativeOperator,
    absoluteMathMode,
    relativeBaseLabel,
    relativeEquationLeft: relativeEquation ? relativeEquation.left : null,
    onReady: inlineReady,
  });

  const suggestionProvider: FormulaSuggestionProvider = context => buildFormulaFieldSuggestionResult(
    { draft: context.draft, caret: context.caret, fragmentText: context.fragment.text },
    {
      entries, lineRefsActive, lineRefs, labels: lineRefLabels,
      bindings: bindingsRef.current,
      baseOwners: formulaFieldBaseOwners(bindingsRef.current, pendingBaseRef.current, knownLineIds),
      columnProperty, absoluteMathMode,
    },
  );

  const handleSuggestionApplied = (suggestion: FormulaSuggestion, nextDraft: string) => {
    if (readOnly) return;
    refSelectionBackupRef.current = null;
    const payload = (suggestion.payload ?? null) as SuggestionPayload | null;
    if (payload?.kind === 'line') {
      setPendingBaseNow({ base: payload.base, lineId: payload.lineId });
      setDismissedDraft(null);
      savedCaretRef.current = nextDraft.length;
      return;
    }
    if (payload?.kind === 'lineAction') {
      setPendingBaseNow(null);
      setDismissedDraft(null);
      savedCaretRef.current = nextDraft.length;
      return;
    }
    if (payload?.kind === 'property') {
      setPendingBaseNow(null);
      const token = `${payload.base}.${payload.property}`;
      const current = bindingsRef.current;
      if (current[token] === undefined) setBindingsNow({ ...current, [token]: payload.lineId });
      savedCaretRef.current = nextDraft.length;
      setDismissedDraft(nextDraft);
      formulaRef.current?.dismissSuggestions();
      return;
    }
    setPendingBaseNow(null);
    savedCaretRef.current = nextDraft.length;
    setDismissedDraft(nextDraft);
    formulaRef.current?.dismissSuggestions();
  };

  /** FormulaBookModal's insert callback (book keeps its own props/contract). */
  const applyBookEntry = (entry: FormulaBookEntry): boolean => {
    if (readOnly) return false;
    refSelectionBackupRef.current = null;
    const h = formulaRef.current;
    const draft = h?.getDraft() ?? draftRef.current;
    const selection = h?.getSelection();
    const caret = selection?.start ?? savedCaretRef.current ?? draft.length;
    const plan = planFormulaEntryInsert(entry, draft, caret, {
      lineRefsActive, lineRefs, lineRefLabels, bindings: bindingsRef.current,
    });
    if (!plan.ok) return false;
    if (plan.kind === 'line') {
      setPendingBaseNow({ base: plan.base, lineId: plan.lineId });
      setDismissedDraft(null);
    } else {
      setPendingBaseNow(null);
    }
    h?.insert(plan.insert, plan.kind === 'line' ? (plan.replaceRange ?? null) : null);
    savedCaretRef.current = h?.getCaret() ?? caret + plan.insert.length;
    if (plan.kind !== 'line') {
      setDismissedDraft(draftRef.current);
      h?.dismissSuggestions();
    }
    return true;
  };

  /** Book reference-line action: seed `@` at the caret and keep the picker open. */
  const applyLineAction = () => {
    if (readOnly) return;
    refSelectionBackupRef.current = null;
    const h = formulaRef.current;
    const draft = h?.getDraft() ?? draftRef.current;
    const selection = h?.getSelection();
    const caret = selection?.start ?? savedCaretRef.current ?? draft.length;
    const { next, caret: after } = insertFormulaText(draft, caret, '@');
    setPendingBaseNow(null);
    setDismissedDraft(null);
    savedCaretRef.current = after;
    h?.setDraft(next, { start: after, end: after });
    h?.focusAt(after);
    setFocused(true);
  };

  const handleKitDraftChange = (next: string) => {
    const prev = draftRef.current;
    draftRef.current = next;
    setDraftView(next);
    if (next !== prev) setDismissedDraft(null);
    const pb = pendingBaseRef.current;
    if (pb && !next.includes(`${pb.base}.`)) setPendingBaseNow(null);
    if (resolvingRef.current || readOnly) return;
    if (next === prev) return;
    if (composingRef.current) {
      setLiveSelection({ start: next.length, end: next.length, draft: next });
      return;
    }
    const selection = formulaRef.current?.getSelection() ?? { start: next.length, end: next.length };
    const result = transformFormulaFieldInputDraft(next, selection, {
      relativeOperator, lineRefsActive, lineRefs, lineRefLabels, bindings: bindingsRef.current,
    });
    if (result.bindingsChanged) {
      bindingsRef.current = result.bindings;
      setBindings(result.bindings);
    }
    if (result.display !== next) {
      pendingSelectionRef.current = { value: result.display, start: result.caret, end: result.end };
      resolvingRef.current = true;
      try {
        formulaRef.current?.setDraft(result.display, { start: result.caret, end: result.end });
      } finally {
        resolvingRef.current = false;
      }
    }
  };
  const handleSelectionChange = (selection: FormulaSelectionChange) => {
    if (selection.draft !== draftRef.current) return;
    savedCaretRef.current = selection.start;
    setLiveSelection(prev => (
      prev.start === selection.start && prev.end === selection.end && prev.draft === selection.draft
        ? prev
        : { start: selection.start, end: selection.end, draft: selection.draft }
    ));
  };
  const handleEditingDraftChange = (live: string | null) => {
    if (live !== null) {
      setFocused(true);
      return;
    }
    if (bookOpenRef.current) return;
    setFocused(false);
    resetAdapterToSeed();
  };
  const handleEntryTrigger = () => {
    refSelectionBackupRef.current = null;
    setPendingBaseNow(null);
    setDismissedDraft(null);
    inline?.onEntryTrigger?.();
  };
  const handleKitCommit = (expression: string) => {
    if (readOnly || inline) return; // inline finish is handled exactly once in the key hook
    const fresh = serializeLive(expression);
    if (fresh.serializedExpression === null) return;
    const next = fresh.serializedExpression.trim();
    if (next !== value.trim()) onCommit(next);
  };
  const finishInline = (movement: [number, number]) => {
    if (!inline || inlineDoneRef.current) return;
    const fresh = serializeLive(draftRef.current);
    if (fresh.serializedExpression === null) return;
    inlineDoneRef.current = true;
    const next = fresh.serializedExpression.trim();
    inline.onCommit(next, { changed: next !== value.trim(), movement });
  };
  const cancelInline = () => {
    if (!inline || inlineDoneRef.current) return;
    inlineDoneRef.current = true;
    inline.onCancel();
  };
  const handleKitCancel = () => {
    refSelectionBackupRef.current = null;
    if (inline) {
      cancelInline();
      return;
    }
    resetAdapterToSeed();
  };
  const decorate = (display: string) => {
    if (!lineRefsActive) return [];
    const fresh = serializeLive(display);
    if (fresh.serializedExpression === null) return [];
    const highlights = formulaHighlights(fresh.serializedExpression, lineRefLabels);
    if (highlights.length === 0) return [];
    return formulaFieldDecorations(
      display,
      formulaFieldBaseOwners(bindingsRef.current, pendingBaseRef.current, knownLineIds),
      highlights,
    );
  };

  // Escape layering: window-capture dismissal while suggestions are open
  // (keeps an enclosing modal / the line-add flow open on the first Escape).
  const menuLayerResult = React.useMemo(() => {
    if (readOnly || !focused || bookOpen) return null;
    if (dismissedDraft !== null && dismissedDraft === draftView) return null;
    const caret = liveSelection.draft === draftView ? liveSelection.start : draftView.length;
    const fragment = formulaFragmentAtCaret(draftView, caret);
    return buildFormulaFieldSuggestionResult(
      { draft: draftView, caret, fragmentText: fragment.text },
      { entries, lineRefsActive, lineRefs, labels: lineRefLabels, bindings, baseOwners, columnProperty, absoluteMathMode },
    );
  }, [
    readOnly, focused, bookOpen, dismissedDraft, draftView, liveSelection,
    entries, lineRefsActive, lineRefs, lineRefLabels, bindings, baseOwners, columnProperty, absoluteMathMode,
  ]);
  const menuOpenLayer = !!menuLayerResult && menuLayerResult.items.length > 0;
  const restoreRefSelectionBackup = (backup: { start: number; end: number }) => {
    refSelectionBackupRef.current = null;
    setDismissedDraft(null);
    const h = formulaRef.current;
    h?.setDraft(draftRef.current, { start: backup.start, end: backup.end });
    h?.focusAt(backup.start, backup.end);
  };
  useEscapeCapture(menuOpenLayer, () => {
    const backup = refSelectionBackupRef.current;
    if (backup) {
      restoreRefSelectionBackup(backup);
      return;
    }
    setDismissedDraft(draftRef.current);
    formulaRef.current?.dismissSuggestions();
  });

  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>,
    ctx: FormulaKeyContext,
  ): boolean | void => {
    const key = event.key;
    if (!readOnly && absoluteMathMode && onAbsoluteModeExit && key === 'Backspace'
      && ctx.selection.start === 0 && ctx.selection.end === 0) {
      event.preventDefault();
      event.stopPropagation();
      onAbsoluteModeExit();
      return true;
    }
    if (!readOnly && key === '=' && ctx.draft === '' && onAbsoluteModeShortcut) {
      event.preventDefault();
      event.stopPropagation();
      onAbsoluteModeShortcut();
      return true;
    }
    if (!readOnly && lineRefsActive && !relativeOperator && !absoluteMathMode
      && !ctx.suggestionsOpen && !bookOpenRef.current) {
      const plan = planFormulaCompoundRefKey({
        key,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        draft: ctx.draft,
        selection: { start: ctx.selection.start, end: ctx.selection.end },
        baseOwners: baseOwnersRef.current,
      });
      if (plan) {
        event.preventDefault();
        event.stopPropagation();
        if (plan.kind === 'select') {
          ctx.setDraft(ctx.draft, plan.selection, plan.direction);
          ctx.focusAt(plan.selection.start, plan.selection.end, plan.direction);
        } else if (plan.kind === 'edit') {
          refSelectionBackupRef.current = null;
          setPendingBaseNow(null);
          ctx.setDraft(plan.draft, plan.selection);
          ctx.focusAt(plan.selection.start, plan.selection.end);
        } else {
          refSelectionBackupRef.current = plan.selection;
          setPendingBaseNow(null);
          setDismissedDraft(null);
          ctx.setDraft(ctx.draft, { start: plan.propertyStart, end: plan.propertyStart });
          ctx.focusAt(plan.propertyStart);
        }
        return true;
      }
    }
    if (key === 'F1') {
      event.preventDefault();
      event.stopPropagation();
      openBook();
      return true;
    }
    if (key === 'Escape' && ctx.suggestionsOpen) {
      event.preventDefault();
      event.stopPropagation();
      const backup = refSelectionBackupRef.current;
      if (backup) {
        restoreRefSelectionBackup(backup);
        return true;
      }
      setDismissedDraft(draftRef.current);
      formulaRef.current?.dismissSuggestions();
      return true;
    }
    if (ctx.suggestionsOpen && (key === 'Enter' || key === 'Tab') && !event.shiftKey) {
      if (formulaRef.current?.activateHighlighted()) {
        // The kit stops processing our onKeyDown once we return true, so it
        // never calls preventDefault/stopPropagation itself — without this the
        // Enter bubbles to Glide's clip region and commits the cell edit.
        event.preventDefault();
        event.stopPropagation();
        return true;
      }
    }
    if (inline && (key === 'Tab' || key === 'Enter')) {
      event.preventDefault();
      event.stopPropagation();
      if (key === 'Enter' && event.shiftKey) return true;
      if (previewFor(draftRef.current)?.error) return true;
      finishInline(key === 'Tab' ? [event.shiftKey ? -1 : 1, 0] : [0, 0]);
      return true;
    }
    if (!inline && key === 'Enter') {
      event.preventDefault();
      if (event.shiftKey) return true;
      if (previewFor(draftRef.current)?.error) return true;
      event.currentTarget.blur();
      return true;
    }
    return false;
  };

  const hasHighlightLayer = lineRefsActive
    && renderSerialization.serializedExpression !== null
    && formulaHighlights(renderSerialization.serializedExpression, lineRefLabels).length > 0;
  const inlineFieldStyle = inline ? formulaInlineInputStyle() : undefined;
  const inlineRootStyle: React.CSSProperties = inline && inlineGeometry
    ? formulaInlineRootStyle({
      geometry: inlineGeometry,
      visible: Boolean(inlineCell),
      absoluteMathMode,
      relativeOperator,
    })
    : {};

  const toggleRelativeDraft = () => {
    if (readOnly) return;
    const h = formulaRef.current;
    const current = h?.getDraft() ?? draftRef.current;
    const next = `+${current}`;
    refSelectionBackupRef.current = null;
    setPendingBaseNow(null);
    setDismissedDraft(null);
    savedCaretRef.current = next.length;
    h?.setDraft(next, { start: next.length, end: next.length });
    h?.focusAt(next.length);
    setFocused(true);
  };

  const leadingNode = (
    <FormulaFieldLeadingChrome
      inline={Boolean(inline)}
      inlineWrap={Boolean(inlineGeometry?.wrap)}
      readOnly={readOnly}
      ariaLabel={ariaLabel}
      canToggleRelativeMode={canToggleRelativeMode}
      relativeOperator={relativeOperator}
      absoluteMathMode={absoluteMathMode}
      relativeBaseLabel={relativeBaseLabel}
      relativeEquation={relativeEquation}
      onOpenBook={openBook}
      onToggleRelative={toggleRelativeDraft}
    />
  );

  const bookModal = (
    <FormulaFieldBookLayer
      open={bookOpen}
      onClose={closeBook}
      entries={entries}
      readOnly={readOnly}
      onInsert={applyBookEntry}
      onReferenceLine={lineRefsActive ? applyLineAction : undefined}
    />
  );

  const formulaField = (
    <div
      ref={wrapperRef}
      className={inline ? 'click-outside-ignore min-w-0' : 'relative w-full min-w-0'}
      style={inlineRootStyle}
      data-formula-relative={relativeOperator ?? undefined}
      data-formula-absolute-math={absoluteMathMode ? '' : undefined}
      onCompositionStart={() => { composingRef.current = true; }}
      onCompositionEnd={() => { composingRef.current = false; }}
    >
      <FormulaInput
        ref={formulaRef}
        value={seed.display}
        onCommit={handleKitCommit}
        onDraftChange={handleKitDraftChange}
        onCancel={handleKitCancel}
        onEntryTrigger={handleEntryTrigger}
        browserOpen={bookOpen}
        suggestions={suggestionProvider}
        onSuggestionApplied={handleSuggestionApplied}
        renderSuggestion={(suggestion) => (
          <>
            <span className="min-w-0 flex-1 truncate" title={suggestion.label}>{suggestion.label}</span>
            {suggestion.detail && (
              <span className="shrink-0 max-w-[45%] truncate text-xs opacity-70" title={suggestion.detail}>
                {suggestion.detail}
              </span>
            )}
          </>
        )}
        preview={display => previewFor(display)}
        decorate={decorate}
        previewPlacement="popover"
        clearDecorationsOnBlur={false}
        containEscape={Boolean(inline)}
        commitOnTab={false}
        // Inline sheet edits keep invalid drafts open in place; form hosts
        // (inspector/globals) receive the rejected draft on blur so they can
        // show their own "Not saved" recovery instead of closing silently.
        blockCommitOnError={Boolean(inline)}
        wrap={Boolean(inline)}
        maxLines={6}
        bare={Boolean(inline)}
        readOnly={readOnly}
        preserveEntryPrefix={preserveEntryPrefix}
        ariaLabel={ariaLabel}
        placeholder={placeholder}
        className="w-full min-w-0"
        inputClassName={formulaFieldInputClassName(Boolean(inline), hasHighlightLayer)}
        inputStyle={inlineFieldStyle}
        menuMaxHeight={280}
        onKeyDown={handleKeyDown}
        onSelectionChange={handleSelectionChange}
        onEditingDraftChange={handleEditingDraftChange}
        leading={leadingNode}
      />
      {bookModal}
    </div>
  );
  if (!inline) return formulaField;
  return (
    <>
      {/* In-overlay marker: measures the cell box; the visible editor itself is
          portaled to body because Glide's overlay wrapper clips overflow and
          uses a transform (so position:fixed inside it is still clipped). */}
      <div ref={overlayMarkerRef} className="hidden" aria-hidden="true" data-formula-inline-marker />
      {createPortal(
        formulaField,
        inline.portal ?? doc?.getElementById('portal') ?? doc?.body ?? document.body,
      )}
    </>
  );
}
