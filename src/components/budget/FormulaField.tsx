import React from 'react';
import { createPortal } from 'react-dom';
import { BookOpen } from 'lucide-react';
import { inputCls, SearchMenu, type SearchMenuHandle, useOverlayMorph } from '@gabriel/ui-kit';
import { useDropdownPosition, type DropdownPanelPos } from '../../lib/useDropdownPosition';
import { overlayMorphOptIn } from '../../lib/overlayMotion';
import { useCurrentDocument } from '../../lib/popoutTarget';
import { isImeConfirm } from '../../lib/keys';
import { useEscapeCapture } from '../../lib/dropdown';
import {
  formulaFragmentAt, insertFormulaText, searchFormulaBook, formulaBookKindLabel,
  type FormulaBookEntry,
} from '../../lib/budget/formulaBook';
import { formatFormulaNumber, type FormulaPreview } from '../../lib/budget/formulaEntry';
import { FormulaBookModal } from './FormulaBookModal';

export interface FormulaFieldInline {
  /** Enter/Tab finish the cell edit (`onDraftChange` keeps the Glide overlay's
   *  temp cell in sync so click-away commits once). `changed` is false when
   *  the draft still equals the committed baseline, so the host can close
   *  without a write; Escape calls `onCancel` and never writes. */
  onCommit: (value: string, info: { changed: boolean; movement: [number, number] }) => void;
  onCancel: () => void;
}

/**
 * Formula input (roadmap 346): a plain-text field with caret-aware
 * autocomplete over the ONE formula registry (`lib/budget/formulaBook.ts`) and
 * a searchable book. Never the kit `RichTextEditor` — formulas are plain
 * expressions the evaluator parses. Commits on blur/Enter, never per keystroke.
 *
 * Kit SearchMenu owns the suggestion rows and highlight. Suggestions only
 * open on a non-empty identifier fragment, so a bare number or a completed
 * expression never eats Enter/Tab into an invisible `SHOOT_DAYS` append;
 * Enter/Tab then commit the expression instead. Escape while the panel is open
 * dismisses ONLY the panel (via the shared `useEscapeCapture` window interceptor,
 * so the parent modal stays open and the draft survives); a second Escape
 * cancels the draft and lets the modal close, with a pre-blur `cancelRef`
 * stopping the blur from writing the reverted draft.
 *
 * Inline sheet mode (roadmap 419): the same field renders bare inside a Glide
 * cell overlay, pre-focused, with live `preview` results in the shared popover
 * (and no modal book). The host keeps its overlay temp cell in sync through
 * `onDraftChange`, so click-away commits exactly once.
 */
export function FormulaField({
  value, onCommit, entries, readOnly, ariaLabel, placeholder,
  /** Inline Glide-overlay mode (roadmap 419): compact bare input, no modal
   *  book, auto-focused, with explicit commit/cancel semantics. */
  inline,
  /** Live draft preview via the host's existing calculation logic. */
  preview,
  /** Live draft mirror for a host that needs to track the uncommitted value
   *  (the inline Glide editor forwards it as the overlay temp cell). */
  onDraftChange,
  align,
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
  align?: 'left' | 'center' | 'right';
}) {
  const doc = useCurrentDocument();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const [draft, setDraft] = React.useState(value);
  const [focused, setFocused] = React.useState(false);
  const [caret, setCaret] = React.useState(value.length);
  const menu = React.useRef<SearchMenuHandle>(null);
  const [dismissedAt, setDismissedAt] = React.useState<number | null>(null);
  const [bookOpen, setBookOpen] = React.useState(false);
  const [pos, setPos] = React.useState<DropdownPanelPos | null>(null);
  // Set before cancelling via Escape so the imminent blur never commits the
  // reverted draft (the same contract as MoneyField's cancelRef).
  const cancelRef = React.useRef(false);
  // Inline mode finishes the overlay exactly once (a commit/cancel unmounts
  // us, and the unmount's blur must not write a second time).
  const inlineDoneRef = React.useRef(false);
  const onDraftChangeRef = React.useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  const prevDraftRef = React.useRef(draft);

  React.useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  React.useEffect(() => {
    if (!readOnly) return;
    setFocused(false);
    setBookOpen(false);
    setDraft(value);
  }, [readOnly, value]);

  React.useEffect(() => {
    if (prevDraftRef.current === draft) return;
    prevDraftRef.current = draft;
    onDraftChangeRef.current?.(draft);
  }, [draft]);

  // Inline overlay: take focus once on mount (the caret sits at the end of an
  // existing expression so it can be revised, not cleared).
  React.useEffect(() => {
    if (!inline) return;
    const el = inputRef.current;
    if (!el) return;
    setFocused(true);
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { fragment } = formulaFragmentAt(draft, caret);
  // A suggestion is only offered for a real identifier being typed — a bare
  // number or a complete expression has an empty fragment and must commit.
  const hasIdentifier = fragment.length > 0;
  const suggestions = React.useMemo(() => {
    if (readOnly || !focused || dismissedAt === caret || !hasIdentifier) return [];
    // A complete symbol (fragment already equals an entry's exact insert)
    // commits on Enter directly — no panel to re-insert the same text.
    if (entries.some(e => e.insert === fragment)) return [];
    const matches = searchFormulaBook(entries, fragment);
    // Prefer prefix matches, then substring matches; registry order inside each.
    const lower = fragment.toLowerCase();
    return [
      ...matches.filter(e => e.key.toLowerCase().startsWith(lower)),
      ...matches.filter(e => !e.key.toLowerCase().startsWith(lower)),
    ].slice(0, 12);
  }, [entries, focused, fragment, dismissedAt, caret, readOnly, hasIdentifier]);
  const suggestionsOpen = !readOnly && suggestions.length > 0;
  const previewData = !readOnly && focused && preview ? preview(draft) : null;
  const popoverOpen = !suggestionsOpen && previewData !== null;
  const items = React.useMemo(() => suggestions.map(entry => ({
    id: `${entry.kind}:${entry.key}`,
    label: entry.key + (entry.kind === 'function' ? '(' : ''),
    detail: entry.value === undefined ? formulaBookKindLabel(entry.kind) : `= ${formatFormulaNumber(entry.value)}`,
    entry,
  })), [suggestions]);


  // Drop the measured position when the panel closes so a reopen never treats a
  // stale rect as already ready.
  React.useEffect(() => { if (!popoverOpen) setPos(null); }, [popoverOpen]);
  // Escape inside the open panel dismisses ONLY the panel (never the enclosing
  // modal) — the shared window-capture interceptor, not a local keydown.
  useEscapeCapture(suggestionsOpen, () => setDismissedAt(caret));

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
    cloneOnUnmount: true,
  });

  const commit = () => {
    if (readOnly) {
      setDraft(value);
      return;
    }
    const next = draft.trim();
    if (next !== value.trim()) onCommit(next);
  };

  const finishInline = (movement: [number, number]) => {
    if (!inline || inlineDoneRef.current) return;
    inlineDoneRef.current = true;
    const next = draft.trim();
    setFocused(false);
    inline.onCommit(next, { changed: next !== value.trim(), movement });
  };

  const cancelInline = () => {
    if (!inline || inlineDoneRef.current) return;
    inlineDoneRef.current = true;
    inline.onCancel();
  };

  const applySuggestion = (entry: FormulaBookEntry) => {
    if (readOnly) return;
    const { next, caret: after } = insertFormulaText(draft, caret, entry.insert);
    setDraft(next);
    setCaret(after);
    setDismissedAt(after);
    setFocused(true);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(after, after);
    });
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (readOnly) {
      // No draft to protect; let Escape reach the parent modal unhindered.
      if (e.key === 'Escape') inputRef.current?.blur();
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
    if (inline && (e.key === 'Tab' || (e.key === 'Enter' && !isImeConfirm(e) && !e.shiftKey))) {
      e.preventDefault();
      e.stopPropagation();
      finishInline(e.key === 'Tab' ? [e.shiftKey ? -1 : 1, 0] : [0, 0]);
      return;
    }
    if (e.key === 'Enter' && !isImeConfirm(e) && !e.shiftKey) {
      e.preventDefault();
      // Blur commits exactly once (onBlur); calling commit() here would double-
      // write because the blur handler still sees the pre-render draft closure.
      inputRef.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      // Revert the draft and let Escape bubble to the parent modal so it can
      // close. cancelRef stops the resulting blur from writing the reverted text.
      cancelRef.current = true;
      setDraft(value);
      if (inline) {
        e.stopPropagation();
        cancelInline();
        return;
      }
      inputRef.current?.blur();
    }
  };

  const panelWidth = Math.max(240, anchorRef.current?.getBoundingClientRect().width ?? 240);

  return (
    <div ref={anchorRef} className="relative flex items-center min-w-0 w-full" data-formula-field>
      {inline && <span aria-hidden="true" className="mr-1 text-[color:var(--gdg-text-medium)]">=</span>}
      <input
        ref={inputRef}
        className={inline
          ? 'w-full min-w-0 bg-transparent border-0 outline-none p-0 font-sans text-[12px] leading-[16px] text-[color:var(--gdg-text-dark,#18181b)] placeholder:text-[color:var(--gdg-text-light,#a1a1aa)]'
          : `${inputCls('md')} w-full pr-8 font-sans`}
        style={align && align !== 'left' ? { textAlign: align } : undefined}
        value={draft}
        readOnly={readOnly}
        aria-label={ariaLabel}
        placeholder={placeholder}
        spellCheck={false}
        data-formula-inline={inline ? '' : undefined}
        onChange={(e) => {
          if (readOnly) return;
          setDraft(e.target.value);
          setCaret(e.target.selectionStart ?? e.target.value.length);
          setDismissedAt(null);
          setFocused(true);
        }}
        onSelect={(e) => { if (!readOnly) setCaret((e.target as HTMLInputElement).selectionStart ?? 0); }}
        onFocus={() => { if (!readOnly) setFocused(true); }}
        onBlur={() => {
          setFocused(false);
          if (readOnly) { setDraft(value); return; }
          if (cancelRef.current) { cancelRef.current = false; setDraft(value); return; }
          // Inline: Glide's overlay commits click-away through the temp cell;
          // a blur after our own Enter/Tab/Escape finish must not write again.
          if (inline) return;
          commit();
        }}
        onKeyDown={onKeyDown}
      />
      {!inline && (
        <button
          type="button"
          disabled={readOnly}
          className="absolute right-1.5 p-1 rounded text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)] disabled:opacity-40 disabled:pointer-events-none"
          title="Formula book"
          aria-label={`Formula book${ariaLabel ? ` for ${ariaLabel}` : ''}`}
          onClick={() => { if (!readOnly) setBookOpen(true); }}
        >
          <BookOpen className="w-3.5 h-3.5" />
        </button>
      )}

      {suggestionsOpen && (
        <SearchMenu
          ref={menu} mode="inline" hideTrigger open browseAll anchorRef={anchorRef}
          placeholder="Formula suggestions" items={items} panelMinWidth={280} maxMenuHeight={260}
          onSelect={item => {
            const match = items.find(candidate => candidate.id === item.id);
            if (match) applySuggestion(match.entry);
          }}
          renderItem={item => (
            <>
              <span className="flex-1 truncate" title={items.find(candidate => candidate.id === item.id)?.entry.detail}>{item.label}</span>
              <span className="truncate text-xs opacity-70">{item.detail}</span>
            </>
          )}
        />
      )}
      {popoverOpen && createPortal(
        <div
          ref={morphRef}
          style={{
            position: 'fixed',
            top: pos?.top ?? 0,
            left: Math.max(8, pos?.left ?? 8),
            width: panelWidth,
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
            <div className="px-2.5 py-1.5 border-b border-[color:var(--ui-border)] last:border-b-0" data-budget-formula-preview>
              <div className="flex items-baseline gap-1.5 min-w-0">
                <span className="shrink-0 text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">=</span>
                <span
                  className={`font-sans text-xs font-semibold truncate ${previewData.error ? 'text-red-600' : 'text-[color:var(--ui-text-strong)]'}`}
                  data-budget-formula-result
                  data-budget-formula-error={previewData.error ?? ''}
                >
                  {previewData.result}
                </span>
              </div>
              {previewData.detail && (
                <p className="mt-0.5 text-[10px] leading-snug text-[color:var(--ui-text-faint)]" data-budget-formula-detail>
                  {previewData.detail}
                </p>
              )}
            </div>
          )}
        </div>,
        doc?.body ?? document.body,
      )}

      {!inline && (
        <FormulaBookModal
          open={bookOpen}
          onClose={() => setBookOpen(false)}
          entries={entries}
          readOnly={readOnly}
          onInsert={applySuggestion}
        />
      )}
    </div>
  );
}
