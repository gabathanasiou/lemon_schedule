import React from 'react';
import { RelativeEquationGhost } from '../RelativeEquation';
import { looksLikeRelativeStart } from '../../lib/relativeExpression';
import { createPortal } from 'react-dom';
import { BookOpen } from 'lucide-react';
import {
  inputCls, SearchMenu, type SearchMenuGroup, type SearchMenuItem, type SearchMenuHandle, useOverlayMorph,
} from '@gabriel/ui-kit';
import { useDropdownPosition, type DropdownPanelPos } from '../../lib/useDropdownPosition';
import { overlayMorphOptIn } from '../../lib/overlayMotion';
import { useCurrentDocument } from '../../lib/popoutTarget';
import { isImeConfirm } from '../../lib/keys';
import { useEscapeCapture } from '../../lib/dropdown';
import {
  formulaFragmentAt, insertFormulaText, searchFormulaBook, formulaBookKindLabel,
  type FormulaBookEntry, type FormulaBookKind,
} from '../../lib/budget/formulaBook';
import { formatFormulaNumber, type FormulaPreview } from '../../lib/budget/formulaEntry';
import {
  formulaDisplayExpression, formulaSerializeExpression, type FormulaSerializeResult, type LineRefProperty,
} from '../../lib/budget/formula';
import type { BudgetUnit } from '../../types';
import { formulaHighlights } from '../../lib/budget/formulaHighlights';
import {
  formulaRefArrowSelection, formulaRefBackspace, formulaRefDelete, formulaRefForSelection,
  formulaRefRanges, type FormulaRefEdit, type FormulaTextSelection,
} from '../../lib/budget/formulaRefEditing';
import {
  columnDefaultProperty, formulaDisplayHighlightSegments, formulaHighlightRuns,
} from './formulaFieldEditor';
import {
  formulaLinePropertyQueryAt, formulaLinePropertySuggestions, formulaLineQueryAt,
  formulaLineRefAccountGroups, formulaLineRefBaseBindings, formulaLineRefBaseToken,
  formulaLineRefEntryMeta, formulaLineRefSuggestions, insertFormulaLineToken,
  resolveTypedFormulaLineRefs, serializeFormulaLineDisplay, type FormulaLineRefsContext,
} from '../../lib/budget/formulaLinePicker';
import { FormulaBookModal } from './FormulaBookModal';

export interface FormulaFieldInline {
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

interface FormulaMenuItem extends SearchMenuItem {
  formulaEntry?: FormulaBookEntry;
  lineAction?: boolean;
  lineProperty?: LineRefProperty;
}

interface FormulaMenuModel {
  key: string;
  query: string;
  queryEmpty: boolean;
  items: FormulaMenuItem[];
  groups: SearchMenuGroup[];
  propertyMenu: boolean;
}

const MENU_GROUP_ORDER: FormulaBookKind[] = ['system', 'project', 'context', 'line', 'function'];
const LINE_ACTION_ID = 'line-action:qty';
const LINE_AT_ACTION_ID = 'line-action:at';

// Inline Glide formula editor box rules: comfortable single-line start (at
// least 240px or the cell width), grow with the draft up to a viewport-clamped
// max, then wrap inside the enlarged fixed box (max 6 lines, then scroll).
const INLINE_MIN_WIDTH = 240;
const INLINE_MAX_WIDTH = 600;
const INLINE_VIEWPORT_MARGIN = 8;
const INLINE_LINE_HEIGHT = 16;
const INLINE_MAX_LINES = 6;
const INLINE_PAD_TOP = 4;
const INLINE_PAD_BOTTOM = 4;
const INLINE_PAD_LEFT = 8;
const INLINE_PAD_RIGHT = 28;
const INLINE_PREFIX_WIDTH = 10;
const INLINE_GAP = 4;
const INLINE_RESERVED = INLINE_PAD_LEFT + INLINE_PAD_RIGHT + INLINE_PREFIX_WIDTH + INLINE_GAP;

interface InlineCellBox {
  left: number;
  top: number;
  width: number;
  height: number;
  viewportWidth: number;
  viewportHeight: number;
}

/** True when the caret sits inside a unit argument (HOURS(unit) or
 *  CONVERT(qty, from, to)) — the only positions where a bare unit name is a
 *  valid formula token. Anywhere else a time unit must be wrapped in HOURS(). */
function caretInsideUnitArgument(text: string): boolean {
  let depth = 0;
  let openIndex = -1;
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i];
    if (ch === ')') depth++;
    else if (ch === '(') {
      if (depth === 0) { openIndex = i; break; }
      depth--;
    }
  }
  if (openIndex < 0) return false;
  const nameMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*$/.exec(text.slice(0, openIndex));
  const fn = nameMatch?.[1]?.toUpperCase();
  const argText = text.slice(openIndex + 1);
  let commas = 0;
  let nested = 0;
  for (const ch of argText) {
    if (ch === '(') nested++;
    else if (ch === ')') nested--;
    else if (ch === ',' && nested === 0) commas++;
  }
  if (fn === 'HOURS') return commas === 0;
  if (fn === 'CONVERT') return commas === 1 || commas === 2;
  return false;
}

function sameBindings(a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>): boolean {
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every(key => a[key] === b[key]);
}

function serializedExpressionOf(result: FormulaSerializeResult): string | null {
  return 'expression' in result ? result.expression : null;
}

function serializationErrorOf(result: FormulaSerializeResult): string | null {
  return 'error' in result ? result.error : null;
}

/**
 * Formula input (roadmap 346): a plain-text field with caret-aware
 * autocomplete over the ONE formula registry (`lib/budget/formulaBook.ts`) and
 * a searchable book. Never the kit `RichTextEditor` — formulas are plain
 * expressions the evaluator parses. Commits on blur/Enter, never per keystroke.
 *
 * Kit SearchMenu owns the suggestion rows, categories and highlight. The
 * panel opens on an identifier fragment, an `@` line-ref query, or an empty
 * draft (`=` entry) showing every option grouped by category. Suggestions only
 * open on a non-empty identifier/line fragment otherwise, so a bare number or
 * a completed expression never eats Enter/Tab into an invisible `SHOOT_DAYS`
 * append; Enter/Tab then commit the expression instead. Escape while the panel
 * is open dismisses ONLY the panel (via the shared `useEscapeCapture` window
 * interceptor, so the parent modal stays open and the draft survives); a
 * second Escape cancels the draft and lets the modal close, with a pre-blur
 * `cancelRef` stopping the blur from writing the reverted draft.
 *
 * Line references (`lineRefs`, Qty only): canonical stored `@<lineId>.Qty`
 * tokens are displayed as human `@<Label>.Qty` labels via the engine's
 * `formulaDisplayExpression`; drafts serialize back with
 * `formulaSerializeExpression` using the bindings captured on seed/insert.
 * Labels are never searched to recover identity — unknown edited tokens are a
 * preview error that blocks Enter/Tab. `value`/`onCommit`/`onDraftChange`/
 * `preview` always use canonical stored expressions.
 *
 * Inline sheet mode (roadmap 419): the same field renders bare inside a Glide
 * cell overlay, pre-focused, with live `preview` results in the shared popover.
 * The host keeps its overlay temp cell in sync through `onDraftChange`, so
 * click-away commits exactly once. A trailing book button opens the shared
 * FormulaBookModal without blurring/cancelling the overlay edit.
 */
export function FormulaField({
  value, onCommit, entries, readOnly, ariaLabel, placeholder,
  /** Inline Glide-overlay mode (roadmap 419): compact bare input, no modal
   *  book, auto-focused, with explicit commit/cancel semantics. */
  inline,
  /** Live draft preview via the host's existing calculation logic. */
  preview,
  /** Live draft mirror for a host that needs to track the uncommitted value
   *  (the inline Glide editor forwards it as the overlay temp cell). Receives
   *  the canonical expression, never the display labels. */
  onDraftChange,
  /** Line-reference context (Qty only): targets + unique labels. Passing a
   *  context with a non-qty field (or omitting it) disables line refs. */
  lineRefs,
  units,
  /** Live canonical preview while this field is being edited (focused and
   *  serializable), or null when the draft is invalid/editing ends; cleared on
   *  unmount. The host can feed it to `formulaHighlights` for matching cell
   *  colours without waiting for a commit. */
  onFormulaPreviewChange,
  relativeOperator,
  canToggleRelativeMode,
  relativeBaseLabel,
  absoluteMathMode,
  onAbsoluteModeShortcut,
  onAbsoluteModeExit,
}: {
  value: string;
  onCommit: (value: string) => void;
  entries: FormulaBookEntry[];
  readOnly?: boolean;
  ariaLabel?: string;
  placeholder?: string;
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
  const inputRef = React.useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const overlayMarkerRef = React.useRef<HTMLDivElement>(null);
  const inlineFocusedOnceRef = React.useRef(false);
  const measureCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const inlineCellElRef = React.useRef<HTMLElement | null>(null);
  const [inlineCell, setInlineCell] = React.useState<InlineCellBox | null>(null);
  const [inlineBoxHeight, setInlineBoxHeight] = React.useState(0);
  const inlineFieldKindRef = React.useRef<'input' | 'textarea' | null>(null);
  const inlineSwappingRef = React.useRef(false);
  const assignInputRef = React.useCallback((el: HTMLInputElement | HTMLTextAreaElement | null) => {
    inputRef.current = el;
  }, []);
  /** Keep the coloured mirror layer aligned with the textarea/input viewport
   *  (wrapping width minus a classic scrollbar, and native scroll offsets). */
  const syncHighlightScroll = React.useCallback(() => {
    const el = inputRef.current;
    const layer = highlightScrollRef.current;
    if (!el || !layer) return;
    const scrollLeft = el.scrollLeft || 0;
    const scrollTop = el.scrollTop || 0;
    layer.style.transform = `translate(${-scrollLeft}px, ${-scrollTop}px)`;
    if (el instanceof HTMLTextAreaElement) {
      const overlay = layer.parentElement;
      const style = overlay ? getComputedStyle(overlay) : null;
      const padX = style ? (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0) : 0;
      const width = Math.max(0, el.clientWidth - padX);
      if (width > 0) layer.style.width = `${width}px`;
    }
  }, []);
  const lineRefsActive = lineRefs != null;
  const lineRefLabels = lineRefsActive ? lineRefs?.labels : undefined;
  const unitsActive = (units?.length ?? 0) > 0;
  const seed = React.useMemo(
    () => lineRefsActive || unitsActive
      ? formulaDisplayExpression(value, lineRefLabels, unitsActive ? { units } : undefined)
      : { display: value, bindings: {} as Record<string, string>, refs: [] },
    [value, lineRefsActive, lineRefLabels, unitsActive, units],
  );
  const [draft, setDraft] = React.useState(seed.display);
  const [bindings, setBindings] = React.useState<Record<string, string>>(seed.bindings);
  const [focused, setFocused] = React.useState(false);
  const [caret, setCaret] = React.useState(seed.display.length);
  const [pendingBase, setPendingBase] = React.useState<{ base: string; lineId: string } | null>(null);
  const lastSelectionRef = React.useRef({ start: seed.display.length, end: seed.display.length });
  const focusedRef = React.useRef(false);
  focusedRef.current = focused;
  const menu = React.useRef<SearchMenuHandle>(null);
  const [dismissedAt, setDismissedAt] = React.useState<number | null>(null);
  const [bookOpen, setBookOpen] = React.useState(false);
  const bookOpenRef = React.useRef(false);
  const savedCaretRef = React.useRef(seed.display.length);
  const composingRef = React.useRef(false);
  const pendingNativeSelectionRef = React.useRef<{ value: string; start: number; end: number } | null>(null);
  const [selectionRewriteSeq, setSelectionRewriteSeq] = React.useState(0);
  const [pos, setPos] = React.useState<DropdownPanelPos | null>(null);
  // Set before cancelling via Escape so the imminent blur never commits the
  // reverted draft (the same contract as MoneyField's cancelRef).
  const cancelRef = React.useRef(false);
  /** Selection restored on the first Escape after Enter opened the property
   *  picker from a fully-selected reference (RM-433). */
  const refSelectionBackupRef = React.useRef<FormulaTextSelection | null>(null);
  // Inline mode finishes the overlay exactly once (a commit/cancel unmounts
  // us, and the unmount's blur must not write a second time).
  const inlineDoneRef = React.useRef(false);
  const onDraftChangeRef = React.useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  const onFormulaPreviewChangeRef = React.useRef(onFormulaPreviewChange);
  onFormulaPreviewChangeRef.current = onFormulaPreviewChange;
  const lastFormulaPreviewRef = React.useRef<string | null>(null);
  const highlightScrollRef = React.useRef<HTMLDivElement | null>(null);

  const knownLineIds = React.useMemo(() => {
    const ids = new Set<string>();
    if (lineRefsActive && lineRefs) {
      for (const target of lineRefs.targets) ids.add(target.id);
      for (const id of Object.keys(lineRefs.labels)) ids.add(id);
    }
    return ids;
  }, [lineRefsActive, lineRefs]);

  const baseOwners = React.useMemo(() => {
    const map = formulaLineRefBaseBindings(bindings);
    if (pendingBase && !(pendingBase.base in map)) map[pendingBase.base] = pendingBase.lineId;
    for (const id of knownLineIds) {
      const base = `@${id}`;
      if (!(base in map)) map[base] = id;
    }
    return map;
  }, [bindings, pendingBase, knownLineIds]);

  // RM-433: a complete, unambiguous manually typed `@<label>.<Property>`
  // reference resolves on delimiter/valid commit (including preview/Enter) to
  // the current display token + stable line-id binding — never a partial
  // label, edited property or existing binding override.
  const typedResolution = React.useMemo(
    () => lineRefsActive && lineRefs
      ? resolveTypedFormulaLineRefs(draft, bindings, lineRefs.targets, lineRefLabels ?? {}, {
        includeTrailing: true,
      })
      : null,
    [lineRefsActive, lineRefs, draft, bindings, lineRefLabels],
  );
  const serialization: FormulaSerializeResult = React.useMemo(
    () => lineRefsActive
      ? serializeFormulaLineDisplay(
        typedResolution?.display ?? draft,
        typedResolution?.bindings ?? bindings,
        knownLineIds,
        { pendingBaseBinding: pendingBase },
      )
      : unitsActive
        ? formulaSerializeExpression(draft, bindings)
        : { ok: true, expression: draft },
    [lineRefsActive, unitsActive, draft, bindings, knownLineIds, pendingBase, typedResolution],
  );
  const serializedExpression = serializedExpressionOf(serialization);
  const serializationError = serializationErrorOf(serialization) ?? (serializedExpression === null ? 'Choose a line from suggestions.' : null);
  const canonicalDraft = serializedExpression !== null ? serializedExpression : value.trim();
  const canonicalDraftRef = React.useRef(canonicalDraft);
  canonicalDraftRef.current = canonicalDraft;
  const prevCanonicalRef = React.useRef(canonicalDraft);

  /** Per-reference colours from the canonical expression (shared with the
   *  grid's Σ hover). Only a valid, serializable draft is coloured so an
   *  invalid/partial token can never paint a wrong range. */
  const referenceHighlights = React.useMemo(
    () => (lineRefsActive && serializedExpression !== null
      ? formulaHighlights(serializedExpression, lineRefLabels)
      : []),
    [lineRefsActive, serializedExpression, lineRefLabels],
  );
  const highlightSegments = React.useMemo(
    () => (referenceHighlights.length > 0
      ? formulaDisplayHighlightSegments(draft, baseOwners, referenceHighlights)
      : []),
    [draft, baseOwners, referenceHighlights],
  );
  const highlightRuns = React.useMemo(
    () => formulaHighlightRuns(draft, highlightSegments),
    [draft, highlightSegments],
  );
  const hasHighlightLayer = highlightSegments.length > 0;
  const columnProperty = lineRefsActive && lineRefs ? columnDefaultProperty(lineRefs.field) : null;

  // Live canonical preview for the host while editing (invalid drafts clear
  // it), and always clear on unmount so no host highlight outlives the field.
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

  function focusInputAt(position: number) {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      const at = Math.max(0, Math.min(position, el.value.length));
      el.focus();
      el.setSelectionRange(at, at);
      lastSelectionRef.current = { start: at, end: at };
      setCaret(at);
    });
  }

  const resetDraft = () => {
    setPendingBase(null);
    setDraft(prev => (prev === seed.display ? prev : seed.display));
    setBindings(prev => (sameBindings(prev, seed.bindings) ? prev : seed.bindings));
  };

  React.useEffect(() => {
    if (focused) return;
    resetDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, focused]);

  React.useEffect(() => {
    if (!readOnly) return;
    setFocused(false);
    bookOpenRef.current = false;
    setBookOpen(false);
    resetDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, seed]);

  React.useEffect(() => {
    if (prevCanonicalRef.current === canonicalDraft) return;
    prevCanonicalRef.current = canonicalDraft;
    onDraftChangeRef.current?.(canonicalDraft);
  }, [canonicalDraft]);

  // Inline overlay: take focus once the portal box is measured/visible and
  // select the whole expression so typing replaces it; arrow keys/click move
  // to a precise caret instead.
  React.useLayoutEffect(() => {
    if (!inline || !inlineCell || inlineFocusedOnceRef.current) return;
    inlineFocusedOnceRef.current = true;
    const el = inputRef.current;
    if (!el) return;
    setFocused(true);
    el.focus();
    el.select();
    const start = el.selectionStart ?? 0;
    setCaret(start);
    savedCaretRef.current = start;
    lastSelectionRef.current = { start, end: el.selectionEnd ?? el.value.length };
    // Clear any stale overlay temp cell on open: an untouched click-away must
    // cancel, never commit the cell's painted numeric value as a replacement.
    onDraftChangeRef.current?.(canonicalDraftRef.current);
  }, [inline, inlineCell]);

  const { fragment } = formulaFragmentAt(draft, caret);
  const beforeCaret = draft.slice(0, caret);
  const caretInRefField = lineRefsActive && /@[^\n@]*\.[A-Za-z_][A-Za-z0-9_]*$/.test(beforeCaret);
  const propertyRange = lineRefsActive ? formulaLinePropertyQueryAt(draft, caret) : null;
  const propertyOwnerId = propertyRange ? baseOwners[propertyRange.base] : undefined;
  const propertyContext = propertyRange && propertyOwnerId && propertyRange.property === null
    ? { ...propertyRange, lineId: propertyOwnerId }
    : null;
  const lineQuery = lineRefsActive && !propertyContext ? formulaLineQueryAt(draft, caret) : null;
  const browseAllDraft = draft.trim() === '' || draft.trim() === '=';
  const hasIdentifier = fragment.length > 0;

  const menuModel = React.useMemo<FormulaMenuModel | null>(() => {
    if (readOnly || !focused || bookOpen || dismissedAt === caret) return null;
    if (propertyContext) {
      const target = lineRefs?.targets.find(item => item.id === propertyContext.lineId);
      const choices = formulaLinePropertySuggestions(propertyContext.query, target);
      if (choices.length === 0) return null;
      return {
        key: `property:${propertyContext.start}:${propertyContext.tokenStart}`,
        query: propertyContext.query,
        queryEmpty: propertyContext.query.trim() === '',
        items: choices.map(choice => ({
          id: `property:${choice.property}`,
          label: choice.property,
          ...(choice.detail ? { detail: choice.detail } : {}),
          keywords: `${choice.property} ${choice.key} ${propertyContext.query}`,
          lineProperty: choice.property,
        })),
        groups: [],
        propertyMenu: true,
      };
    }
    const lineEntriesFor = (query: string) => (
      lineRefsActive && lineRefs
        ? formulaLineRefSuggestions(lineRefs.targets, lineRefLabels ?? {}, query, { bindings })
        : []
    );
    const entryItem = (entry: FormulaBookEntry, group: string, query: string, lineMeta?: string): FormulaMenuItem => {
      const isLine = entry.kind === 'line';
      const detail = isLine
        ? (lineMeta ?? '')
        : entry.value === undefined
          ? formulaBookKindLabel(entry.kind)
          : `= ${formatFormulaNumber(entry.value)}`;
      return {
        id: `${entry.kind}:${entry.key}`,
        label: isLine ? entry.label : entry.key + (entry.kind === 'function' ? '(' : ''),
        ...(detail ? { detail } : {}),
        group,
        keywords: [
          entry.key, entry.label, entry.detail, entry.example || '',
          entry.lineId || '', entry.account || '',
          typeof entry.qty === 'number' ? String(entry.qty) : '',
          isLine ? 'line qty' : '',
          query,
        ].join(' '),
        formulaEntry: entry,
      };
    };
    const collect = (
      shownEntries: FormulaBookEntry[],
      query: string,
      queryEmpty: boolean,
      key: string,
      includeLineAction: boolean,
    ): FormulaMenuModel | null => {
      const buckets = new Map<FormulaBookKind, FormulaMenuItem[]>();
      for (const entry of shownEntries) {
        if (entry.kind === 'line') continue;
        const item = entryItem(entry, entry.kind, query);
        const list = buckets.get(entry.kind);
        if (list) list.push(item);
        else buckets.set(entry.kind, [item]);
      }
      const lineBuckets = new Map<string, FormulaMenuItem[]>();
      const accountGroups = formulaLineRefAccountGroups(shownEntries);
      for (const accountGroup of accountGroups) {
        lineBuckets.set(
          accountGroup.key,
          accountGroup.entries.map(entry => entryItem(entry, accountGroup.key, query, formulaLineRefEntryMeta(entry))),
        );
      }
      const actionItems: FormulaMenuItem[] = [];
      if (includeLineAction) {
        actionItems.push(
          {
            id: LINE_AT_ACTION_ID,
            label: '@ Reference a line…',
            detail: 'Another line’s Qty',
            group: 'line',
            keywords: `@ reference line another qty ${query}`,
            lineAction: true,
          },
          {
            id: LINE_ACTION_ID,
            label: 'Another line’s Qty…',
            detail: 'Pick a line',
            group: 'line',
            keywords: `@ line another reference qty ${query}`,
            lineAction: true,
          },
        );
      }
      const items: FormulaMenuItem[] = [];
      const groups: SearchMenuGroup[] = [];
      for (const kind of MENU_GROUP_ORDER) {
        if (kind === 'line') {
          if (actionItems.length > 0) {
            items.push(...actionItems);
            groups.push({ key: 'line', label: formulaBookKindLabel('line'), count: actionItems.length });
          }
          for (const accountGroup of accountGroups) {
            const list = lineBuckets.get(accountGroup.key);
            if (!list || list.length === 0) continue;
            items.push(...list);
            groups.push({ key: accountGroup.key, label: accountGroup.label, count: list.length });
          }
          continue;
        }
        const list = buckets.get(kind);
        if (!list || list.length === 0) continue;
        items.push(...list);
        groups.push({ key: kind, label: formulaBookKindLabel(kind), count: list.length });
      }
      if (items.length === 0) return null;
      return { key, query, queryEmpty, items, groups, propertyMenu: false };
    };

    if (lineQuery) {
      const lineEntries = lineEntriesFor(lineQuery.query);
      if (lineEntries.length === 0) return null;
      const queryEmpty = lineQuery.query.trim() === '';
      return collect(lineEntries, lineQuery.query, queryEmpty, `line:${queryEmpty ? 'all' : 'typed'}`, false);
    }
    if (browseAllDraft) {
      return collect(entries, '', true, 'browse:all', lineRefsActive);
    }
    if (caretInRefField || !hasIdentifier) return null;
    // A complete symbol commits on Enter directly — no panel to re-insert it.
    if (entries.some(entry => entry.insert === fragment)) return null;
    const formulaMatches = searchFormulaBook(entries, fragment);
    const lower = fragment.toLowerCase();
    const ordered = [
      ...formulaMatches.filter(entry => entry.key.toLowerCase().startsWith(lower)),
      ...formulaMatches.filter(entry => !entry.key.toLowerCase().startsWith(lower)),
    ].slice(0, 12);
    const lineMatches = lineEntriesFor(fragment).slice(0, 40);
    if (ordered.length === 0 && lineMatches.length === 0) return null;
    return collect([...ordered, ...lineMatches], fragment, false, 'filter:typed', false);
  }, [
    readOnly, focused, bookOpen, dismissedAt, caret, lineRefsActive, lineRefs, lineRefLabels,
    bindings, propertyContext, lineQuery, browseAllDraft, caretInRefField, hasIdentifier, fragment, entries,
  ]);
  const lineMode = lineQuery !== null;
  const menuPanelWidth = React.useMemo(() => {
    if (!menuModel) return undefined;
    let contentWidth = 0;
    for (const group of menuModel.groups) {
      const countWidth = group.count !== undefined ? String(group.count).length * 6.5 : 0;
      contentWidth = Math.max(contentWidth, group.label.length * 7.4 + countWidth + 52);
    }
    for (const item of menuModel.items) {
      const detailWidth = item.detail ? item.detail.length * 6.2 : 0;
      contentWidth = Math.max(contentWidth, item.label.length * 7.5 + detailWidth + 52);
    }
    const hasLineRows = menuModel.items.some(item => item.formulaEntry?.kind === 'line');
    const floor = menuModel.propertyMenu ? 220 : hasLineRows ? 440 : 300;
    const width = Math.min(560, Math.max(floor, Math.ceil(contentWidth)));
    return `min(${width}px, calc(100vw - 16px))`;
  }, [menuModel]);
  const suggestionsOpen = menuModel !== null && menuModel.items.length > 0;
  const menuOpen = suggestionsOpen && !bookOpen && (!absoluteMathMode || draft.includes('@') || /[A-Za-z_][A-Za-z0-9_]*$/.test(draft));
  React.useEffect(() => {
    if (!menuOpen || !menuModel || menuModel.propertyMenu || menuModel.queryEmpty) return;
    // Fresh query menu starts with no actionable row lit; one forward move
    // lands on the first suggestion.
    const frame = requestAnimationFrame(() => menu.current?.moveHighlight(1));
    return () => cancelAnimationFrame(frame);
  }, [menuOpen, menuModel]);
  const previewData = !readOnly && focused
    ? serializationError
      ? {
        result: serializationError.startsWith('Unknown line property') || /Unknown or edited line reference/i.test(serializationError)
          ? '#REF!'
          : serializationError.startsWith('Choose a property')
            ? 'Choose a property'
            : 'Choose a line',
        error: serializationError,
        detail: serializationError,
      }
      : preview
        ? preview(canonicalDraft)
        : null
    : null;
  const relativeEquation = inline && !!relativeOperator
    ? previewData?.equation ?? (relativeBaseLabel ? { left: relativeBaseLabel, right: '', result: '' } : null)
    : null;
  const compactInlineMath = inline && Boolean(relativeOperator || absoluteMathMode);
  const inlineInputMeasureText = absoluteMathMode && draft === '' ? (placeholder ?? '') : draft;
  const popoverOpen = !menuOpen && !bookOpen && previewData !== null;

  // Drop the measured position when the panel closes so a reopen never treats a
  // stale rect as already ready.
  React.useEffect(() => { if (!popoverOpen) setPos(null); }, [popoverOpen]);
  // Escape inside the open panel dismisses ONLY the panel (never the enclosing
  // modal) — the shared window-capture interceptor, not a local keydown.
  useEscapeCapture(menuOpen, () => {
    const backup = refSelectionBackupRef.current;
    if (backup) {
      refSelectionBackupRef.current = null;
      savedCaretRef.current = backup.end;
      lastSelectionRef.current = { start: backup.start, end: backup.end };
      setCaret(backup.end);
      setDismissedAt(null);
      const restore = () => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(backup.start, backup.end);
      };
      restore();
      requestAnimationFrame(restore);
      return;
    }
    setDismissedAt(caret);
  });

  // The panel must be in the DOM for the engine to measure: mount on open and
  // hide until `onPosition` reports a measured `DropdownPanelPos` (roadmap 417).
  useDropdownPosition({
    anchorRef,
    panelRef,
    open: popoverOpen,
    maxHeight: 220,
    gap: 2,
    onPosition: setPos,
  });
  const panelReady = pos !== null;
  const morphRef = useOverlayMorph<HTMLDivElement>({
    visible: popoverOpen,
    morph: overlayMorphOptIn(),
    anchor: () => anchorRef.current?.getBoundingClientRect() ?? null,
    ref: panelRef,
    // A preview closes with its cell edit (commit/cancel/click-away), so an
    // unmount clone would linger over the cell after Escape. The open morph
    // still plays; closing hides the preview immediately.
    cloneOnUnmount: false,
  });

  const measureInlineTextWidth = (text: string): number => {
    const fallback = Math.max(1, text.length) * 7.2;
    if (!inline || typeof document === 'undefined') return fallback;
    const canvas = measureCanvasRef.current ?? (measureCanvasRef.current = document.createElement('canvas'));
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallback;
    const el = inputRef.current;
    const style = el ? getComputedStyle(el) : null;
    ctx.font = style
      ? `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      : '12px ui-sans-serif, system-ui, sans-serif';
    const width = ctx.measureText(text || 'M').width;
    return Number.isFinite(width) && width > 0 ? width : fallback;
  };
  const inlineVW = inlineCell?.viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1024);
  const inlineVH = inlineCell?.viewportHeight ?? (typeof window !== 'undefined' ? window.innerHeight : 768);
  const inlineMaxW = Math.min(INLINE_MAX_WIDTH, Math.max(120, inlineVW - INLINE_VIEWPORT_MARGIN * 2));
  const inlineCellW = inlineCell?.width ?? INLINE_MIN_WIDTH;
  const inlineCellH = inlineCell?.height ?? 24;
  const inlineMinW = Math.min(inlineMaxW, Math.max(INLINE_MIN_WIDTH, inlineCellW));
  const equationMeasureText = absoluteMathMode && relativeBaseLabel
    ? `${relativeBaseLabel} → ${draft || placeholder || ''}`
    : relativeEquation
      ? `${relativeEquation.left} ${draft}`
      : draft;
  const absolutePlaceholderWidth = absoluteMathMode && relativeBaseLabel
    ? Math.ceil(measureInlineTextWidth(`${relativeBaseLabel} → ${placeholder || ''}`) + 24)
    : 0;
  const inlineTextPx = inline ? measureInlineTextWidth(equationMeasureText) : 0;
  const compactMath = Boolean(relativeOperator || absoluteMathMode);
  const inlineContentW = inlineTextPx + (compactMath ? 34 : INLINE_RESERVED) + 2;
  const inlineWrap = Boolean(inline) && inlineContentW > inlineMaxW;
  const inlineWidth = inline
    ? (inlineWrap ? inlineMaxW : relativeOperator
      ? Math.max(72, Math.min(inlineMaxW, Math.ceil(inlineContentW)))
      : Math.max(inlineMinW, Math.min(inlineMaxW, Math.ceil(inlineContentW))))
    : undefined;
  const inlineHeight = Math.max(inlineCellH, inlineBoxHeight || (INLINE_LINE_HEIGHT + INLINE_PAD_TOP + INLINE_PAD_BOTTOM));
  const inlineLeft = inlineCell
    ? Math.max(INLINE_VIEWPORT_MARGIN, Math.min(inlineCell.left, inlineVW - INLINE_VIEWPORT_MARGIN - (inlineWidth ?? INLINE_MIN_WIDTH)))
    : INLINE_VIEWPORT_MARGIN;
  const inlineTop = inlineCell
    ? Math.max(INLINE_VIEWPORT_MARGIN, Math.min(inlineCell.top, inlineVH - INLINE_VIEWPORT_MARGIN - inlineHeight))
    : INLINE_VIEWPORT_MARGIN;
  inlineSwappingRef.current = Boolean(inline)
    && inlineFieldKindRef.current !== null
    && inlineFieldKindRef.current !== (inlineWrap ? 'textarea' : 'input');

  const measureInlineCell = React.useCallback(() => {
    if (!inline) return;
    const root = overlayMarkerRef.current;
    if (!root) return;
    if (!inlineCellElRef.current) {
      const clip = root.closest('.gdg-clip-region');
      inlineCellElRef.current = (clip?.parentElement as HTMLElement | null) ?? root.parentElement;
    }
    const cellEl = inlineCellElRef.current;
    if (!cellEl) return;
    const rect = cellEl.getBoundingClientRect();
    const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    const viewportWidth = win?.innerWidth ?? Math.max(rect.right + INLINE_VIEWPORT_MARGIN, INLINE_MIN_WIDTH);
    const viewportHeight = win?.innerHeight ?? Math.max(rect.bottom + INLINE_VIEWPORT_MARGIN, 120);
    setInlineCell(prev => {
      if (prev
        && Math.abs(prev.left - rect.left) < 0.5
        && Math.abs(prev.top - rect.top) < 0.5
        && Math.abs(prev.width - rect.width) < 0.5
        && Math.abs(prev.height - rect.height) < 0.5
        && prev.viewportWidth === viewportWidth
        && prev.viewportHeight === viewportHeight) return prev;
      return { left: rect.left, top: rect.top, width: rect.width, height: rect.height, viewportWidth, viewportHeight };
    });
  }, [inline, doc]);

  React.useLayoutEffect(() => {
    if (!inline) return;
    measureInlineCell();
    const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    if (!win) return;
    const schedule = () => measureInlineCell();
    win.addEventListener('resize', schedule);
    win.visualViewport?.addEventListener('resize', schedule);
    win.visualViewport?.addEventListener('scroll', schedule);
    const onScroll = (event: Event) => {
      const root = anchorRef.current;
      if (root && event.target instanceof Node && root.contains(event.target)) return;
      schedule();
    };
    win.document.addEventListener('scroll', onScroll, true);
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && inlineCellElRef.current) {
      ro = new ResizeObserver(schedule);
      ro.observe(inlineCellElRef.current);
    }
    return () => {
      win.removeEventListener('resize', schedule);
      win.visualViewport?.removeEventListener('resize', schedule);
      win.visualViewport?.removeEventListener('scroll', schedule);
      win.document.removeEventListener('scroll', onScroll, true);
      ro?.disconnect();
    };
  }, [inline, doc, measureInlineCell]);

  React.useLayoutEffect(() => {
    if (!inline) return;
    const el = inputRef.current;
    if (!el) return;
    const isTextarea = el instanceof HTMLTextAreaElement;
    const kind = isTextarea ? 'textarea' : 'input';
    const kindChanged = inlineFieldKindRef.current !== null && inlineFieldKindRef.current !== kind;
    inlineFieldKindRef.current = kind;
    const maxTextH = INLINE_LINE_HEIGHT * INLINE_MAX_LINES;
    let textH = INLINE_LINE_HEIGHT;
    if (isTextarea) {
      el.style.height = 'auto';
      const scrollH = el.scrollHeight;
      textH = Math.min(maxTextH, Math.max(INLINE_LINE_HEIGHT, Math.ceil(scrollH)));
      el.style.height = `${textH}px`;
      el.style.overflowY = scrollH > maxTextH ? 'auto' : 'hidden';
    } else {
      el.style.height = `${INLINE_LINE_HEIGHT}px`;
      el.style.overflowY = 'hidden';
    }
    const nextBoxH = Math.max(
      INLINE_LINE_HEIGHT + INLINE_PAD_TOP + INLINE_PAD_BOTTOM,
      textH + INLINE_PAD_TOP + INLINE_PAD_BOTTOM,
    );
    setInlineBoxHeight(prev => (prev === nextBoxH ? prev : nextBoxH));
    if (kindChanged && focusedRef.current) {
      const selection = lastSelectionRef.current;
      const start = Math.max(0, Math.min(selection.start, el.value.length));
      const end = Math.max(start, Math.min(selection.end, el.value.length));
      el.focus();
      el.setSelectionRange(start, end);
    }
    inlineSwappingRef.current = false;
  }, [inline, inlineWrap, inlineWidth, draft]);

  // RM-433: React's controlled-input commit rewrites a canonical display
  // token and moves the native caret to the end. Restore the mapped selection
  // after that commit on the focused editor so arithmetic keeps editing at
  // the user's caret; IME composition stays entirely native.
  React.useLayoutEffect(() => {
    const pending = pendingNativeSelectionRef.current;
    if (!pending) return;
    pendingNativeSelectionRef.current = null;
    if (draft !== pending.value || composingRef.current) return;
    const el = inputRef.current;
    if (!el || el.ownerDocument?.activeElement !== el || el.value !== pending.value) return;
    const start = Math.max(0, Math.min(pending.start, el.value.length));
    const end = Math.max(start, Math.min(pending.end, el.value.length));
    if (el.selectionStart !== start || el.selectionEnd !== end) el.setSelectionRange(start, end);
    lastSelectionRef.current = { start, end };
  }, [draft, selectionRewriteSeq]);

  // Mirror layer follows the controlled draft, textarea growth/wrap changes,
  // focus and caret-driven scrolling. Synced after layout (and once more on
  // the next frame, after the browser has scrolled the caret into view).
  React.useLayoutEffect(() => {
    if (!hasHighlightLayer) return;
    syncHighlightScroll();
    const frame = requestAnimationFrame(syncHighlightScroll);
    return () => cancelAnimationFrame(frame);
  }, [hasHighlightLayer, draft, inlineWrap, inlineWidth, focused, syncHighlightScroll]);

  // Inline book modal portals to <body>, outside the Glide overlay wrapper. Mark
  // the modal portal click-outside-ignore while this inline book is open so
  // Glide's ClickOutsideContainer does not treat modal clicks as cell
  // click-away (which would finish/cancel the overlay edit). Removed on close.
  React.useEffect(() => {
    if (!inline || !bookOpen) return;
    const ownerDoc = doc ?? (typeof document !== 'undefined' ? document : null);
    const body = ownerDoc?.body;
    if (!ownerDoc || !body) return;
    const marked: HTMLElement[] = [];
    const mark = () => {
      for (const el of Array.from(ownerDoc.querySelectorAll<HTMLElement>('[data-modal-stack], .ui-modal-overlay'))) {
        if (el.classList.contains('click-outside-ignore')) continue;
        el.classList.add('click-outside-ignore');
        marked.push(el);
      }
    };
    mark();
    const observer = new MutationObserver(mark);
    observer.observe(body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const el of marked) el.classList.remove('click-outside-ignore');
    };
  }, [inline, bookOpen, doc]);

  const commit = () => {
    if (readOnly) {
      resetDraft();
      return;
    }
    if (serializedExpression === null) return;
    const next = serializedExpression.trim();
    if (next !== value.trim()) onCommit(next);
  };

  const hidePreviewNow = () => {
    setFocused(false);
    const panel = panelRef.current;
    if (panel) {
      panel.style.visibility = 'hidden';
      panel.style.pointerEvents = 'none';
    }
  };

  const finishInline = (movement: [number, number]) => {
    if (!inline || inlineDoneRef.current) return;
    if (serializedExpression === null) return;
    inlineDoneRef.current = true;
    const next = serializedExpression.trim();
    hidePreviewNow();
    inline.onCommit(next, { changed: next !== value.trim(), movement });
  };

  const cancelInline = () => {
    if (!inline || inlineDoneRef.current) return;
    inlineDoneRef.current = true;
    hidePreviewNow();
    inline.onCancel();
  };

  /** Open the shared formula book without moving focus out of the field. */
  const openBook = () => {
    if (readOnly) return;
    const el = inputRef.current;
    savedCaretRef.current = el?.selectionStart ?? caret;
    bookOpenRef.current = true;
    setBookOpen(true);
  };

  /** Close the book, return focus+captured caret to the field, never commit. */
  const closeBook = () => {
    bookOpenRef.current = false;
    setBookOpen(false);
    const position = savedCaretRef.current ?? caret;
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el || inlineDoneRef.current) return;
      const at = Math.max(0, Math.min(position, el.value.length));
      el.focus();
      el.setSelectionRange(at, at);
      setCaret(at);
      setFocused(true);
      // Radix restores the opener on a setTimeout after unmount; re-assert the
      // input + caret if that lands after our frame.
      window.setTimeout(() => {
        const current = inputRef.current;
        if (!current || inlineDoneRef.current) return;
        if (ownerDocActiveElement(current) !== current) {
          current.focus();
          current.setSelectionRange(at, at);
          setCaret(at);
        }
      }, 0);
    });
  };

  /** Stage 1: pick a line, insert `@<label>.` (trailing dot) and immediately
   *  open the `.Property` list — never auto-append `.Qty`. */
  const applySuggestion = (entry: FormulaBookEntry): boolean => {
    if (readOnly) return false;
    refSelectionBackupRef.current = null;
    if (entry.kind === 'line' && entry.lineId && lineRefsActive && lineRefs) {
      const lineId = entry.lineId;
      const baseToken = formulaLineRefBaseToken(lineId, lineRefs.targets, lineRefLabels ?? {}, bindings);
      const activeLineRange = formulaLineQueryAt(draft, caret);
      const { next, caret: after } = insertFormulaLineToken(draft, caret, `${baseToken}.`, activeLineRange);
      setPendingBase({ base: baseToken, lineId });
      savedCaretRef.current = after;
      setDraft(next);
      setCaret(after);
      setDismissedAt(null);
      setFocused(true);
      focusInputAt(after);
      return true;
    }
    let insertText = entry.insert;
    if (entry.kind === 'unit') {
      // Typed eligibility from the registry: only time units with positive
      // hours can be inserted; bare only inside HOURS()/CONVERT() unit args,
      // otherwise wrap as HOURS(Unit).
      if (entry.unitType !== 'time' || entry.unitHoursValid !== true) return false;
      const before = draft.slice(0, Math.max(0, Math.min(caret, draft.length)));
      if (!caretInsideUnitArgument(before)) {
        insertText = `HOURS(${entry.label})`;
      }
    }
    setPendingBase(null);
    const { next, caret: after } = insertFormulaText(draft, caret, insertText);
    savedCaretRef.current = after;
    setDraft(next);
    setCaret(after);
    setDismissedAt(after);
    setFocused(true);
    focusInputAt(after);
    return true;
  };

  /** Stage 2: insert/replace the `.Property` (Qty/Rate/Mult/Total), bind the
   *  complete token to its line id and keep focus/caret after it. */
  const applyPropertyChoice = (property: LineRefProperty) => {
    if (readOnly) return;
    refSelectionBackupRef.current = null;
    const range = formulaLinePropertyQueryAt(draft, caret);
    if (!range) return;
    const ownerId = baseOwners[range.base];
    if (!ownerId) return;
    const token = `${range.base}.${property}`;
    if (bindings[token] && bindings[token] !== ownerId) return;
    if (!bindings[token]) setBindings(prev => ({ ...prev, [token]: ownerId }));
    const replacement = `.${property}`;
    const next = draft.slice(0, range.start) + replacement + draft.slice(range.end);
    const after = range.start + replacement.length;
    setPendingBase(null);
    savedCaretRef.current = after;
    setDraft(next);
    setCaret(after);
    setDismissedAt(after);
    setFocused(true);
    focusInputAt(after);
  };

  /** "Another line's Qty…" / "@ Reference a line…" actions: seed an `@` query
   *  at the caret and keep the picker open directly on the line list. */
  const applyLineAction = () => {
    if (readOnly) return;
    setPendingBase(null);
    const { next, caret: after } = insertFormulaText(draft, caret, '@');
    savedCaretRef.current = after;
    setDraft(next);
    setCaret(after);
    setDismissedAt(null);
    setFocused(true);
    focusInputAt(after);
  };

  /** Apply an atomic reference edit (peel/delete) and restore the caret. */
  const applyFormulaRefEdit = (edit: FormulaRefEdit) => {
    refSelectionBackupRef.current = null;
    setPendingBase(null);
    savedCaretRef.current = edit.selection.end;
    lastSelectionRef.current = { start: edit.selection.start, end: edit.selection.end };
    setDraft(edit.draft);
    setCaret(edit.selection.end);
    setDismissedAt(null);
    setFocused(true);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(edit.selection.start, edit.selection.end);
    });
  };

  /** Move/select over a reference without changing the draft. */
  const applyFormulaRefSelection = (selection: FormulaTextSelection, direction: 'forward' | 'backward' | 'none') => {
    savedCaretRef.current = selection.end;
    lastSelectionRef.current = { start: selection.start, end: selection.end };
    setCaret(selection.end);
    setDismissedAt(null);
    const apply = () => {
      const el = inputRef.current;
      if (!el) return;
      if (direction === 'backward') el.setSelectionRange(selection.start, selection.end, 'backward');
      else if (direction === 'forward') el.setSelectionRange(selection.start, selection.end, 'forward');
      else el.setSelectionRange(selection.start, selection.end);
    };
    apply();
    requestAnimationFrame(apply);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!readOnly && absoluteMathMode && onAbsoluteModeExit && e.key === 'Backspace') {
      const el = inputRef.current;
      if (el && (el.selectionStart ?? 0) === 0 && (el.selectionEnd ?? 0) === 0) {
        e.preventDefault();
        e.stopPropagation();
        onAbsoluteModeExit();
        return;
      }
    }
    if (!readOnly && e.key === '=' && draft === '' && onAbsoluteModeShortcut) {
      e.preventDefault(); e.stopPropagation();
      onAbsoluteModeShortcut();
      return;
    }
    if (readOnly) {
      // No draft to protect; let Escape reach the parent modal unhindered.
      if (e.key === 'Escape') inputRef.current?.blur();
      return;
    }
    // RM-433 compound formula references: one arrow step per atom, Shift
    // selects the atom, Backspace peels only its property, Delete removes it
    // from before, and Enter on a fully selected reference opens the property
    // picker. Ordinary keys/caret positions keep native/text behaviour.
    if (lineRefsActive && !relativeOperator && !absoluteMathMode && !suggestionsOpen && !menuOpen && !bookOpen && !isImeConfirm(e.nativeEvent)) {
      const el = e.currentTarget;
      const selStart = el.selectionStart ?? caret;
      const selEnd = el.selectionEnd ?? caret;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (!e.altKey && !e.ctrlKey && !e.metaKey) {
          const refs = formulaRefRanges(draft, baseOwners);
          const next = formulaRefArrowSelection(refs, { start: selStart, end: selEnd }, e.key, e.shiftKey);
          if (next) {
            e.preventDefault();
            e.stopPropagation();
            applyFormulaRefSelection(next, e.shiftKey ? (e.key === 'ArrowLeft' ? 'backward' : 'forward') : 'none');
            return;
          }
        }
      } else if (e.key === 'Backspace' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && selStart === selEnd) {
        const refs = formulaRefRanges(draft, baseOwners);
        const edit = formulaRefBackspace(draft, refs, selStart, baseOwners);
        if (edit) {
          e.preventDefault();
          e.stopPropagation();
          applyFormulaRefEdit(edit);
          return;
        }
      } else if (e.key === 'Delete' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && selStart === selEnd) {
        const refs = formulaRefRanges(draft, baseOwners);
        const edit = formulaRefDelete(draft, refs, { start: selStart, end: selEnd });
        if (edit) {
          e.preventDefault();
          e.stopPropagation();
          applyFormulaRefEdit(edit);
          return;
        }
      } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
        const refs = formulaRefRanges(draft, baseOwners);
        const selectedRef = formulaRefForSelection(refs, { start: selStart, end: selEnd });
        if (selectedRef) {
          e.preventDefault();
          e.stopPropagation();
          refSelectionBackupRef.current = { start: selStart, end: selEnd };
          setPendingBase(null);
          setDismissedAt(null);
          setFocused(true);
          savedCaretRef.current = selectedRef.propertyStart;
          lastSelectionRef.current = { start: selectedRef.propertyStart, end: selectedRef.propertyStart };
          setCaret(selectedRef.propertyStart);
          el.setSelectionRange(selectedRef.propertyStart, selectedRef.propertyStart);
          requestAnimationFrame(() => {
            const input = inputRef.current;
            if (!input) return;
            input.focus();
            input.setSelectionRange(selectedRef.propertyStart, selectedRef.propertyStart);
          });
          return;
        }
      }
    }
    if (e.key === 'F1') {
      // Browser help is intercepted; open the same shared book as the trailing
      // button without blurring or committing the draft. Escape in the modal
      // closes it first, then suggestions/cancel keep their existing layering.
      e.preventDefault();
      e.stopPropagation();
      openBook();
      return;
    }
    if (suggestionsOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        menu.current?.moveHighlight(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (((e.key === 'Enter' && !isImeConfirm(e)) || e.key === 'Tab') && !e.shiftKey && menu.current?.activateHighlighted()) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }
    if (inline && (e.key === 'Tab' || (e.key === 'Enter' && !isImeConfirm(e)))) {
      e.preventDefault();
      e.stopPropagation();
      // Enter never inserts a visual newline in the wrapping editor (Shift+Enter
      // neither commits nor adds one). IME-confirming Enter is left untouched.
      if (e.key === 'Enter' && e.shiftKey) return;
      // Invalid draft stays open/focused for correction (Escape still cancels).
      if (previewData?.error) {
        inputRef.current?.focus();
        return;
      }
      finishInline(e.key === 'Tab' ? [e.shiftKey ? -1 : 1, 0] : [0, 0]);
      return;
    }
    if (e.key === 'Tab' && !inline && previewData?.error) {
      e.preventDefault();
      e.stopPropagation();
      inputRef.current?.focus();
      return;
    }
    if (e.key === 'Enter' && !isImeConfirm(e) && !e.shiftKey) {
      e.preventDefault();
      if (previewData?.error) {
        inputRef.current?.focus();
        return;
      }
      // Blur commits exactly once (onBlur); calling commit() here would double-
      // write because the blur handler still sees the pre-render draft closure.
      inputRef.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      // Revert the draft and let Escape bubble to the parent modal so it can
      // close. cancelRef stops the resulting blur from writing the reverted text.
      cancelRef.current = true;
      resetDraft();
      if (inline) {
        e.stopPropagation();
        cancelInline();
        return;
      }
      hidePreviewNow();
      inputRef.current?.blur();
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (readOnly) return;
    refSelectionBackupRef.current = null;
    // A wrapped textarea is still a single expression: pasted/typed line
    // breaks collapse into spaces (the browser does the same for `<input>`).
    let raw = inline ? e.target.value.replace(/[\r\n]+/g, ' ') : e.target.value;
    if (inline && raw.startsWith('=')) {
      // The leading `=` is the entry trigger, never part of the stored
      // expression: replacing the selection with `=` (Enter/double-click
      // then `=`) starts a fresh empty draft, matching the cell path.
      const expression = raw.slice(1);
      const nextCaret = raw === `=${draft}` ? 0 : expression.length;
      e.target.value = expression;
      setPendingBase(null);
      setDraft(expression);
      setCaret(nextCaret);
      savedCaretRef.current = nextCaret;
      lastSelectionRef.current = { start: nextCaret, end: nextCaret };
      setDismissedAt(null);
      setFocused(true);
      inline.onEntryTrigger?.();
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(nextCaret, nextCaret);
      });
      return;
    }
    if (pendingBase && !raw.includes(`${pendingBase.base}.`)) setPendingBase(null);
    // Relative edits show proper math glyphs in the input while normal
    // formulas keep `/` and `*`.
    const shownRaw = relativeOperator && looksLikeRelativeStart(raw) ? raw.replace(/\*/g, '×').replace(/\//g, '÷') : raw;
    const rawStart = Math.min(e.target.selectionStart ?? raw.length, raw.length);
    const rawEnd = Math.min(e.target.selectionEnd ?? rawStart, raw.length);
    let nextDraft = shownRaw;
    let nextCaret = Math.min(rawStart, shownRaw.length);
    let nextEnd = Math.min(rawEnd, shownRaw.length);
    let nativeRewrite = false;
    const composing = composingRef.current
      || (typeof InputEvent !== 'undefined' && e.nativeEvent instanceof InputEvent && e.nativeEvent.isComposing);
    if (lineRefsActive && lineRefs && !composing) {
      // Auto-tokenise complete typed labels once a delimiter lands, preserving
      // operators, spacing and the caret; partial labels/properties wait. Never
      // convert mid-composition (IME/kanji input stays native).
      const resolved = resolveTypedFormulaLineRefs(shownRaw, bindings, lineRefs.targets, lineRefLabels ?? {}, {
        includeTrailing: false,
        caret: nextCaret,
      });
      if (resolved.changed) {
        nextDraft = resolved.display;
        nextCaret = resolved.caret;
        if (resolved.display !== shownRaw) {
          nativeRewrite = true;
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
        if (resolved.bindings !== bindings) setBindings(resolved.bindings);
      } else {
        nextEnd = Math.max(nextCaret, nextEnd);
      }
    } else {
      nextEnd = Math.max(nextCaret, nextEnd);
    }
    if (nativeRewrite) {
      pendingNativeSelectionRef.current = { value: nextDraft, start: nextCaret, end: Math.max(nextCaret, nextEnd) };
      setSelectionRewriteSeq(seq => seq + 1);
    }
    setDraft(nextDraft);
    lastSelectionRef.current = { start: nextCaret, end: Math.max(nextCaret, nextEnd) };
    setCaret(nextCaret);
    savedCaretRef.current = nextCaret;
    setDismissedAt(null);
    setFocused(true);
  };
  const handleSelect = (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (readOnly) return;
    const el = e.target as HTMLInputElement | HTMLTextAreaElement;
    const nextCaret = el.selectionStart ?? 0;
    const nextEnd = el.selectionEnd ?? nextCaret;
    lastSelectionRef.current = { start: nextCaret, end: Math.max(nextCaret, nextEnd) };
    setCaret(nextCaret);
    savedCaretRef.current = nextCaret;
  };
  const handleFocus = () => { if (!readOnly) setFocused(true); };
  const handleBlur = () => {
    // Swapping input<->textarea keeps editing in place; the focusout from the
    // detached node is not a real blur.
    if (inlineSwappingRef.current) return;
    refSelectionBackupRef.current = null;
    // The book modal takes focus while the edit is still alive; keep the
    // focused draft/preview state so the cell never commits on open, and
    // restore focus/caret from the modal's onClose path instead.
    if (bookOpenRef.current) return;
    setFocused(false);
    if (readOnly) { resetDraft(); return; }
    if (cancelRef.current) { cancelRef.current = false; resetDraft(); return; }
    // Inline: Glide's overlay commits click-away through the temp cell;
    // a blur after our own Enter/Tab/Escape finish must not write again.
    if (inline) return;
    commit();
  };
  const inlineFieldClass = 'min-w-0 flex-1 bg-transparent border-0 outline-none p-0 font-sans text-[12px] leading-[16px] text-[color:var(--gdg-text-dark,#18181b)] placeholder:text-[color:var(--gdg-text-light,#a1a1aa)]';
  const inlineFieldStyle: React.CSSProperties = {
    textAlign: 'left',
    padding: 0,
    margin: 0,
    background: 'transparent',
    border: 'none',
    outline: 'none',
    boxShadow: 'none',
    resize: 'none',
    width: '100%',
    lineHeight: `${INLINE_LINE_HEIGHT}px`,
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
  };
  const highlightTextStyle: React.CSSProperties = hasHighlightLayer
    ? {
      color: 'transparent',
      caretColor: inline ? 'var(--gdg-text-dark,#18181b)' : 'var(--ui-input-text)',
      ...(inline ? {} : { background: 'transparent' }),
    }
    : {};
  const sharedFieldProps = {
    value: draft,
    readOnly,
    'aria-label': ariaLabel,
    placeholder,
    spellCheck: false,
    onChange: handleChange,
    onSelect: handleSelect,
    onScroll: syncHighlightScroll,
    onFocus: handleFocus,
    onBlur: handleBlur,
    onCompositionStart: () => { composingRef.current = true; },
    onCompositionEnd: () => { composingRef.current = false; },
    onKeyDown,
  };
  const highlightMirrorClass = inline
    ? `${inlineFieldClass} pointer-events-none select-none`
    : `${inputCls('md')} w-full pr-8 font-sans pointer-events-none select-none group-hover/formula:bg-[var(--ui-input-hover-bg)] group-focus-within/formula:bg-[var(--ui-input-focus-bg)]`;
  const highlightMirrorStyle: React.CSSProperties = inline
    ? {
      ...inlineFieldStyle,
      position: 'absolute',
      inset: 0,
      zIndex: 0,
      height: '100%',
      background: 'transparent',
      border: 'none',
      outline: 'none',
      boxShadow: 'none',
      overflow: 'hidden',
      pointerEvents: 'none',
      userSelect: 'none',
      whiteSpace: inlineWrap ? 'pre-wrap' : 'pre',
      overflowWrap: inlineWrap ? 'anywhere' : 'normal',
      wordBreak: inlineWrap ? 'break-word' : 'normal',
      color: 'var(--gdg-text-dark,#18181b)',
    }
    : {
      position: 'absolute',
      inset: 0,
      zIndex: 0,
      boxSizing: 'border-box',
      pointerEvents: 'none',
      userSelect: 'none',
      overflow: 'hidden',
      borderColor: 'transparent',
      boxShadow: 'none',
      outline: 'none',
    };
  const highlightMirrorInnerStyle: React.CSSProperties = inlineWrap
    ? { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', wordBreak: 'break-word' }
    : { whiteSpace: 'pre', width: 'max-content' };
  const inlineRootStyle: React.CSSProperties = inline
    ? {
      position: 'fixed',
      left: inlineLeft,
      top: inlineTop,
      width: compactMath ? 'max-content' : (inlineWidth ?? INLINE_MIN_WIDTH),
      minWidth: compactMath ? Math.min(inlineMaxW, Math.max(inlineCellW, 72, absolutePlaceholderWidth)) : undefined,
      maxWidth: compactMath ? inlineMaxW : undefined,
      height: inlineHeight,
      visibility: inlineCell ? 'visible' : 'hidden',
      zIndex: 20,
      padding: `${INLINE_PAD_TOP}px ${INLINE_PAD_RIGHT}px ${INLINE_PAD_BOTTOM}px ${INLINE_PAD_LEFT}px`,
      boxSizing: 'border-box',
      display: 'flex',
      alignItems: inlineWrap ? 'flex-start' : 'center',
      gap: INLINE_GAP,
      transition: 'box-shadow 180ms ease-out, background-color 180ms ease-out',
      background: 'var(--gdg-bg-cell, #fff)',
      borderRadius: 3,
      boxShadow: absoluteMathMode
        ? '0 0 0 1px #059669, 0 6px 16px rgba(0, 0, 0, 0.18)'
        : relativeOperator
          ? '0 0 0 1px #d97706, 0 6px 16px rgba(0, 0, 0, 0.18)'
          : '0 0 0 1px var(--gdg-accent-color, #2563eb), 0 6px 16px rgba(0, 0, 0, 0.18)',
    }
    : {};

  const formulaField = (
    <div
      ref={anchorRef}
      className={inline ? 'click-outside-ignore min-w-0' : 'relative flex items-center min-w-0 w-full'}
      style={inlineRootStyle}
      data-formula-field
      data-formula-relative={relativeOperator ?? undefined}
      data-formula-absolute-math={absoluteMathMode ? '' : undefined}
    >
      {inline && canToggleRelativeMode && !relativeOperator && (
        <button
          type="button"
          aria-label={relativeOperator ? 'Switch to formula mode' : 'Switch to math adjustment mode'}
          title={relativeOperator ? 'Math adjustment — click for formula' : 'Formula — click for math adjustment'}
          className={`shrink-0 select-none rounded px-0.5 text-[12px] leading-[16px] transition-all duration-150 ease-out active:scale-90 ${relativeOperator ? 'font-semibold text-amber-600' : 'text-[color:var(--gdg-text-medium)]'}`}
          data-formula-mode-toggle
          onPointerDown={e => { e.preventDefault(); e.stopPropagation(); }}
          onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
          onClick={e => {
            e.preventDefault(); e.stopPropagation();
            if (readOnly) return;
            const next = relativeOperator
              ? draft.replace(/^[\s+\-*/×÷]+/, '')
              : `+${draft}`;
            setDraft(next);
            savedCaretRef.current = next.length;
            setCaret(next.length);
            setDismissedAt(null);
            requestAnimationFrame(() => inputRef.current?.setSelectionRange(next.length, next.length));
          }}
        >
          =
        </button>
      )}
      {inline && !canToggleRelativeMode && !relativeOperator && !absoluteMathMode && (
        <span aria-hidden="true" className="shrink-0 select-none text-[12px] leading-[16px] text-[color:var(--gdg-text-medium)]">=</span>
      )}
      {relativeEquation && <RelativeEquationGhost kind="left">{relativeEquation.left}</RelativeEquationGhost>}
      {inline && absoluteMathMode && relativeBaseLabel && (
        <>
          <RelativeEquationGhost kind="left">{relativeBaseLabel}</RelativeEquationGhost>
          <span aria-hidden="true" className="shrink-0 select-none font-sans text-[12px] leading-[16px] text-[color:var(--gdg-text-medium,#71717a)]" data-formula-equation-arrow>→</span>
        </>
      )}
      <div className={inline
        ? compactInlineMath ? 'relative shrink-0' : 'relative min-w-0 flex-1'
        : 'relative w-full min-w-0 group/formula'}>
        {hasHighlightLayer && (
          <div
            aria-hidden="true"
            className={highlightMirrorClass}
            style={highlightMirrorStyle}
            data-formula-highlights
          >
            <div ref={highlightScrollRef} style={highlightMirrorInnerStyle}>
              {highlightRuns.map((run, index) => {
                if (run.kind !== 'highlight') return run.text;
                const baseLength = run.segment.baseEnd - run.segment.start;
                const baseText = run.text.slice(0, baseLength);
                const dotText = run.text.slice(baseLength, baseLength + 1);
                const propertyText = run.text.slice(baseLength + 1);
                return (
                  <span
                    key={`${run.segment.lineId}:${run.segment.property}:${index}`}
                    data-formula-reference=""
                    data-formula-line-id={run.segment.lineId}
                    data-formula-property={run.segment.property}
                    style={{
                      color: run.segment.color,
                      backgroundColor: run.segment.backgroundColor,
                      borderRadius: 2,
                      boxDecorationBreak: 'clone',
                      WebkitBoxDecorationBreak: 'clone',
                      ['--formula-ref-fg' as string]: run.segment.color,
                    }}
                  >
                    <span data-formula-reference-base>{baseText}</span>
                    {dotText === '.'
                      ? <span data-formula-reference-dot className="formula-ref-dot">.</span>
                      : dotText}
                    <span data-formula-reference-prop>{propertyText}</span>
                  </span>
                );
              })}
            </div>
          </div>
        )}
        {inline && inlineWrap ? (
          <textarea
            {...sharedFieldProps}
            ref={assignInputRef}
            rows={1}
            wrap="soft"
            className={`${inlineFieldClass} relative block resize-none overflow-hidden${hasHighlightLayer ? ' selection:bg-[rgba(59,130,246,0.35)]' : ''}`}
            style={{ ...inlineFieldStyle, ...highlightTextStyle, zIndex: 1, ...(compactInlineMath ? { width: Math.ceil(measureInlineTextWidth(inlineInputMeasureText) + 4), flex: '0 0 auto', marginRight: 3 } : {}) }}
            data-formula-inline=""
          />
        ) : (
          <input
            {...sharedFieldProps}
            ref={assignInputRef}
            type="text"
            className={inline
              ? `${inlineFieldClass} relative${hasHighlightLayer ? ' selection:bg-[rgba(59,130,246,0.35)]' : ''}`
              : `${inputCls('md')} w-full pr-8 font-sans relative${hasHighlightLayer ? ' selection:bg-[rgba(59,130,246,0.35)]' : ''}`}
            style={inline
              ? { ...inlineFieldStyle, ...highlightTextStyle, zIndex: 1, ...(compactInlineMath ? { width: Math.ceil(measureInlineTextWidth(inlineInputMeasureText) + 4), flex: '0 0 auto', marginRight: 3 } : {}) }
              : { textAlign: 'left', ...highlightTextStyle, zIndex: 1 }}
            data-formula-inline={inline ? '' : undefined}
          />
        )}
      </div>

      <button
        type="button"
        disabled={readOnly}
        style={{
          ...(inline ? (inlineWrap ? { top: INLINE_PAD_TOP } : { top: '50%', transform: 'translateY(-50%)' }) : {}),
          zIndex: 2,
        }}
        className={inline
          ? 'absolute right-1 flex items-center justify-center rounded p-1 min-w-[20px] min-h-[20px] text-[color:var(--gdg-text-medium,#71717a)] hover:text-[color:var(--gdg-text-dark,#18181b)] disabled:opacity-40 disabled:pointer-events-none'
          : 'absolute right-1.5 p-1 rounded text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)] disabled:opacity-40 disabled:pointer-events-none'}
          title="Formula book (F1)"
          aria-label={`Formula book${ariaLabel ? ` for ${ariaLabel}` : ''}`}
          aria-keyshortcuts="F1"
          data-formula-book
          onPointerDown={(e) => {
            if (readOnly) return;
            e.preventDefault();
            if (inline) e.stopPropagation();
          }}
          onMouseDown={(e) => {
            if (readOnly) return;
            e.preventDefault();
            if (inline) e.stopPropagation();
          }}
          onClick={(e) => {
            if (readOnly) return;
            if (inline) {
              e.preventDefault();
              e.stopPropagation();
            }
            openBook();
          }}
        >
          <BookOpen className="w-3.5 h-3.5" />
        </button>

      {menuOpen && menuModel && (
        <SearchMenu
          key={`${menuModel.key}:${menuModel.query}`}
          ref={menu}
          mode="inline" hideTrigger open
          anchorRef={anchorRef}
          placeholder="Formula suggestions"
          items={menuModel.items}
          groups={menuModel.groups}
          browseAll={menuModel.propertyMenu}
          browseExpanded={!lineMode && !menuModel.propertyMenu}
          expandableGroups={lineMode && !menuModel.propertyMenu}
          groupExpandMode="single"
          highlightOnOpen={menuModel.propertyMenu || !menuModel.queryEmpty}
          selectedId={menuModel.propertyMenu && columnProperty ? `property:${columnProperty}` : undefined}
          query={menuModel.query}
          panelWidth={menuPanelWidth} maxMenuHeight={280}
          onSelect={item => {
            const match = menuModel.items.find(candidate => candidate.id === item.id);
            if (!match) return;
            if (match.lineAction) applyLineAction();
            else if (match.lineProperty) applyPropertyChoice(match.lineProperty);
            else if (match.formulaEntry) applySuggestion(match.formulaEntry);
          }}
          renderItem={item => {
            const detail = menuModel.items.find(candidate => candidate.id === item.id)?.detail;
            return (
              <>
                <span className="min-w-0 flex-1 truncate" title={item.label}>{item.label}</span>
                {item.detail && (
                  <span className="shrink-0 max-w-[45%] truncate text-xs opacity-70" title={item.detail}>
                    {item.detail}
                  </span>
                )}
              </>
            );
          }}
        />
      )}
      {popoverOpen && createPortal(
        <div
          ref={morphRef}
          style={{
            position: 'fixed',
            top: pos?.top ?? 0,
            left: Math.max(8, pos?.left ?? 8),
            width: 'max-content',
            maxWidth: 'min(320px, calc(100vw - 16px))',
            maxHeight: pos?.maxH ?? 220,
            zIndex: 10001,
            pointerEvents: 'auto',
            visibility: panelReady ? 'visible' : 'hidden',
          }}
          className="click-outside-ignore overflow-y-auto scrollbar-custom rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] shadow-2xl"
          data-formula-popover
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onClick={(e) => e.stopPropagation()}
        >
          {previewData && (
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-2 py-1" data-budget-formula-preview>
              <span
                className={`font-sans text-xs font-semibold break-words ${previewData.error ? 'text-red-600' : 'text-[color:var(--ui-text-strong)]'}`}
                data-budget-formula-result
                data-budget-formula-error={previewData.error ?? ''}
              >
                {previewData.result}
              </span>
              {previewData.detail && !relativeOperator && (
                <p className="break-words text-[11px] leading-snug text-[color:var(--ui-text-muted)]" data-budget-formula-detail>
                  {previewData.detail}
                </p>
              )}
            </div>
          )}
        </div>,
        doc?.body ?? document.body,
      )}

      {/* Modal portals still bubble React events through this tree; stop
          keyboard events before Glide's clip-region Enter/Escape handler (it
          would finish/cancel the inline cell edit while the book is open). */}
      <div
        className="contents"
        onKeyDown={e => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            if (bookOpenRef.current) closeBook();
          }
        }}
      >
        <FormulaBookModal
          open={bookOpen}
          onClose={closeBook}
          entries={entries}
          readOnly={readOnly}
          onInsert={applySuggestion}
          onReferenceLine={lineRefsActive ? applyLineAction : undefined}
        />
      </div>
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
        doc?.getElementById('portal') ?? doc?.body ?? document.body,
      )}
    </>
  );
}

function ownerDocActiveElement(el: HTMLElement): Element | null {
  return el.ownerDocument?.activeElement ?? null;
}
