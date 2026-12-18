import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { inputCls, insertFormulaText, SearchMenu, type SearchMenuHandle, type SearchMenuItem } from '@gabriel/ui-kit';
import { useTouchMode } from '../lib/useMarquee';
import { useAmbientKitMode } from '../lib/useAmbientKitMode';
import TimeKeypad from './TimeKeypad';
import { isImeConfirm } from '../lib/keys';
import { useCommittedGlideNotify } from '../lib/useGlideFlash';
import {
  callRefKey,
  formatCallExpressionDisplay,
  isCallFormulaExpression,
  isValidTimeExpression,
  resolveCallTimeExpression,
  serializeCallExpressionDisplay,
  type CallRefContext,
  type CallRefOption,
  type CallResolutionIssue,
  type ResolvedCallTimeExpression,
} from '../lib/callTimes';

function dayOffsetText(offset: number | undefined): string {
  if (!offset) return '';
  return offset > 0 ? `+${offset}d` : `-${Math.abs(offset)}d`;
}

function dayOffsetTitle(offset: number | undefined): string | undefined {
  if (!offset) return undefined;
  return offset > 0 ? 'Next day' : 'Previous day';
}

/**
 * Shared call-time expression input (D11/D19, RM-479). DISPLAYS the resolved
 * clock at rest (with a quiet ƒ cue when the stored value is a live/relative
 * expression and a +1d/-1d offset cue across midnight); focusing switches the
 * SAME input to the editable expression. With `callRefs`/`expressionContext`,
 * stored `@day` / `@dept:` tokens render as readable `[Crew call]` /
 * `[Camera · Call time]` labels, the token picker inserts them from `[` or `@`,
 * and the live preview resolves the draft against the same call graph. Invalid
 * drafts/cycles/missing sources show the offending issue and reject without
 * replacing the last valid stored override. Legacy touch keypad stays for
 * simple non-expression fields; expression fields use the token-ready input on
 * every pointer type.
 */
export interface TimeFieldProps {
  /** Raw expression (absolute or relative). */
  value?: string;
  onChange: (raw: string) => void;
  /** The absolute time the expression resolves to (caller-computed). */
  resolvedTime?: string;
  readOnly?: boolean;
  placeholder?: string;
  className?: string;
  /** Show a reset-to-auto affordance when an override is stored. */
  onReset?: () => void;
  autoFocus?: boolean;
  /** Explicit chrome overrides; omitted = the ambient modal/page mode. */
  theme?: 'light' | 'dark';
  /** Hide the amber "overridden" dot. For fields where a non-empty value is
   *  the configured default rather than an override (e.g. call-stage leads). */
  hideOverrideDot?: boolean;
  /** Accessible name for the input / touch trigger. */
  ariaLabel?: string;
  /** Horizontal alignment of the value. Default center (the inline forms);
   *  `left` for value tiles whose label is left-aligned. */
  align?: 'left' | 'center';
  /** Draw the kit textbox (`.ui-input` via `inputCls('sm')`) — the same field
   *  face as the SearchMenu textbox — instead of the borderless inline cell.
   *  For chrome-level fields (crew pre-calls) that sit beside pickers. */
  boxed?: boolean;
  /** Broadcast a Glide local change after a committed `value` prop change
   *  (default true). Pass false for draft-only forms (e.g. a modal draft that
   *  saves explicitly) so draft edits never arm the derived diff. */
  notifyGlide?: boolean;
  /** Live call-reference token options (day call + departments). */
  callRefs?: readonly CallRefOption[];
  /** Call graph used to validate/preview draft expressions. */
  expressionContext?: CallRefContext;
  /** Anchor for relative expressions (defaults to the day call). */
  anchorTime?: string;
  /** Optional resolved midnight offset (otherwise derived from the context). */
  resolvedDayOffset?: number;
  /** Optional stored validation issue to show beside the field at rest. */
  resolvedIssue?: CallResolutionIssue;
  /** Host validation/resolution for a candidate canonical expression (e.g. a
   *  department precall checked against the full department graph). */
  resolveExpression?: (raw: string) => ResolvedCallTimeExpression;
  /** Called after every valid commit with the canonical raw expression (even
   *  when unchanged) — used by Glide's overlay editor to close the cell. */
  onDone?: (raw: string, changed: boolean, movement: 'enter' | 'blur') => void;
  /** Called when Escape cancels an expression edit (before blur). */
  onCancel?: () => void;
}

export const TimeField: React.FC<TimeFieldProps> = ({
  value = '',
  onChange,
  resolvedTime,
  readOnly,
  placeholder = '—',
  className = '',
  onReset,
  autoFocus,
  theme,
  hideOverrideDot,
  ariaLabel,
  align = 'center',
  boxed = false,
  notifyGlide = true,
  callRefs,
  expressionContext,
  anchorTime,
  resolvedDayOffset,
  resolvedIssue,
  resolveExpression,
  onDone,
  onCancel,
}) => {
  const armGlideNotify = useCommittedGlideNotify(value, notifyGlide);
  const isTouch = useTouchMode();
  const ambient = useAmbientKitMode();
  const dark = (theme ?? ambient) === 'dark';
  const alignCls = align === 'left' ? 'text-left' : 'text-center';
  const expressionEnabled = !!(callRefs || expressionContext);
  const refOptions = callRefs ?? [];

  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(value);
  const [caret, setCaret] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef(false);
  const commitMovementRef = useRef<'enter' | 'blur'>('blur');
  const inputRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<SearchMenuHandle>(null);
  const errorId = React.useId();

  const [keypadOpen, setKeypadOpen] = useState(false);

  const hasOverride = !!value;
  const displayForEdit = useMemo(
    () => (expressionEnabled ? formatCallExpressionDisplay(value, refOptions) : value),
    [expressionEnabled, value, refOptions],
  );
  const display = resolvedTime || displayForEdit || value || '';

  const storedResolution = useMemo<ResolvedCallTimeExpression | null>(() => {
    if (!expressionContext || !value.trim()) return null;
    return resolveCallTimeExpression(value, {
      anchor: anchorTime ?? expressionContext.dayCall,
      context: expressionContext,
    });
  }, [expressionContext, value, anchorTime]);

  const restDayOffset = resolvedDayOffset ?? storedResolution?.dayOffset ?? 0;
  const formulaCue = expressionEnabled && isCallFormulaExpression(value);

  useEffect(() => {
    if (!focused) {
      setDraft(displayForEdit);
      setCaret(displayForEdit.length);
    }
  }, [value, focused, displayForEdit]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  /** Commit a canonical time expression. The committed `value` prop change
   *  (observed by useCommittedGlideNotify) broadcasts the local change only if
   *  the parent actually accepted it — rejected/no-op/draft edits stay silent. */
  const commitChange = (raw: string) => {
    armGlideNotify();
    onChange(raw);
  };

  const openKeypad = () => {
    setDraft(value);
    setKeypadOpen(true);
  };

  const serializeDraft = (text: string): { ok: true; raw: string } | { ok: false; issue: CallResolutionIssue } => {
    const serialized = serializeCallExpressionDisplay(text.trim(), refOptions);
    if (!serialized.ok) return { ok: false, issue: serialized.error ?? { code: 'unknown-token', message: 'Unknown call reference.' } };
    // Strip the explicit leading `=` entry marker before storage: the saved
    // expression remains a canonical call expression for every consumer.
    const raw = serialized.raw.trim().replace(/^=/, '').trim();
    return { ok: true, raw };
  };

  const livePreview = useMemo<ResolvedCallTimeExpression | null>(() => {
    if (!focused || !expressionEnabled) return null;
    const serialized = serializeCallExpressionDisplay(draft.trim(), refOptions);
    if (!serialized.ok) {
      return { status: 'error', issue: serialized.error ?? { code: 'unknown-token', message: 'Unknown call reference.' } };
    }
    const raw = serialized.raw.trim().replace(/^=/, '').trim();
    if (!raw) return { status: 'empty' };
    if (resolveExpression) return resolveExpression(raw);
    if (expressionContext) {
      return resolveCallTimeExpression(`=${raw}`, {
        anchor: anchorTime ?? expressionContext.dayCall,
        context: expressionContext,
      });
    }
    return null;
  }, [focused, expressionEnabled, draft, refOptions, expressionContext, anchorTime, resolveExpression]);

  const storedError = error || resolvedIssue?.message || null;
  const activeError = focused
    ? (livePreview?.status === 'error' ? livePreview.issue?.message || 'Invalid call expression.' : null)
    : storedError;
  const previewText = (() => {
    if (!focused || !livePreview) return '';
    if (livePreview.status === 'error') return livePreview.issue?.message || 'Invalid call expression.';
    if (livePreview.status === 'clock' && livePreview.time) {
      return `→ ${livePreview.time}${livePreview.dayOffset ? ` ${dayOffsetText(livePreview.dayOffset)}` : ''}`;
    }
    return '';
  })();

  // Token picker fragment: typing `[` or `@` opens the shared SearchMenu at
  // the caret; selecting inserts the readable `[Label]` token.
  const queryInfo = useMemo(() => {
    if (!focused || dismissed || refOptions.length === 0) return { query: '', start: -1 };
    const before = draft.slice(0, caret);
    const bracket = /\[([^\[\]]*)$/.exec(before);
    if (bracket) return { query: bracket[1], start: caret - bracket[0].length };
    const at = /@([A-Za-z0-9_]*)$/.exec(before);
    if (at) return { query: at[1], start: caret - at[0].length };
    return { query: '', start: -1 };
  }, [focused, dismissed, refOptions.length, draft, caret]);

  const filteredOptions = useMemo(() => {
    if (queryInfo.start < 0) return [];
    const q = queryInfo.query.trim().toLowerCase();
    return q
      ? refOptions.filter(option => option.label.toLowerCase().includes(q))
      : refOptions;
  }, [queryInfo, refOptions]);

  const menuItems: SearchMenuItem[] = useMemo(
    () => filteredOptions.map(option => ({ id: callRefKey(option.ref), label: option.label })),
    [filteredOptions],
  );
  const menuOpen = focused && queryInfo.start >= 0 && filteredOptions.length > 0;

  const syncCaret = (el?: HTMLInputElement | null) => {
    const node = el ?? inputRef.current;
    if (!node) return;
    setCaret(node.selectionStart ?? draft.length);
  };

  const insertOption = (id: string) => {
    const option = filteredOptions.find(item => callRefKey(item.ref) === id);
    if (!option || queryInfo.start < 0) return;
    const insertion = `[${option.label}] `;
    const next = insertFormulaText(draft, caret, insertion, { start: queryInfo.start, end: caret });
    setDraft(next.next);
    setCaret(next.caret);
    setError(null);
    setDismissed(true);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  const commitDraft = () => {
    const movement = commitMovementRef.current;
    commitMovementRef.current = 'blur';
    if (!expressionEnabled) {
      const raw = draft.trim();
      const changed = raw !== value;
      if (changed) commitChange(raw);
      setFocused(false);
      setError(null);
      onDone?.(raw, changed, movement);
      return;
    }
    const serialized = serializeDraft(draft);
    if ('issue' in serialized) {
      setError(serialized.issue.message);
      setFocused(false);
      return;
    }
    const raw = serialized.raw;
    if (raw && (resolveExpression || expressionContext)) {
      const resolved = resolveExpression
        ? resolveExpression(raw)
        : resolveCallTimeExpression(`=${raw}`, {
            anchor: anchorTime ?? expressionContext!.dayCall,
            context: expressionContext,
          });
      if (resolved.status === 'error') {
        setError(resolved.issue?.message || 'Invalid call expression.');
        setFocused(false);
        return;
      }
    } else if (raw && expressionEnabled && !isValidTimeExpression(raw)) {
      setError('Enter a time like 7:30, an offset like -30m, or a call reference.');
      setFocused(false);
      return;
    }
    setError(null);
    setFocused(false);
    const changed = raw !== value;
    if (changed) commitChange(raw);
    onDone?.(raw, changed, movement);
  };

  const resetBtn = onReset && hasOverride && !readOnly ? (
    <button
      type="button"
      aria-label="Reset to calculated"
      title="Reset to calculated"
      onClick={() => { armGlideNotify(); setError(null); onReset(); }}
      className={`p-1 rounded transition-colors ${dark ? 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-700' : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100'}`}
    >
      <RotateCcw className="w-3 h-3" />
    </button>
  ) : null;

  const overrideDot = hasOverride && !hideOverrideDot ? <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" title="Overridden" /> : null;
  const dayOffsetBadge = restDayOffset ? (
    <span
      data-call-day-offset
      title={dayOffsetTitle(restDayOffset)}
      className="shrink-0 text-[9px] font-semibold tabular-nums text-[color:var(--ui-text-muted)]"
    >
      {dayOffsetText(restDayOffset)}
    </span>
  ) : null;
  const cueBadge = formulaCue ? (
    <span
      data-call-formula-cue
      aria-label="Live call expression"
      title="Live call expression"
      className="shrink-0 text-[10px] italic text-[color:var(--ui-text-faint)]"
    >ƒ</span>
  ) : null;

  const message = focused ? (previewText || '') : (storedError || '');
  const messageIsError = focused ? livePreview?.status === 'error' : !!storedError;
  const messageNode = message ? (
    <span
      data-call-preview
      data-call-error={messageIsError ? 'true' : undefined}
      role={messageIsError ? 'alert' : 'status'}
      title={message}
      id={messageIsError ? errorId : undefined}
      className={`min-w-0 truncate text-[10px] leading-tight ${messageIsError ? 'font-semibold text-red-600 dark:text-red-400' : 'text-[color:var(--ui-text-muted)]'} ${focused ? 'max-w-[10rem]' : 'max-w-[14rem]'}`}
    >
      {message}
    </span>
  ) : null;
  const windowOffsetCue = focused && livePreview?.status === 'clock' && livePreview.dayOffset ? (
    <span data-call-day-offset title={dayOffsetTitle(livePreview.dayOffset)} className="shrink-0 text-[9px] font-semibold tabular-nums text-[color:var(--ui-text-muted)]">
      {dayOffsetText(livePreview.dayOffset)}
    </span>
  ) : null;

  if (readOnly) {
    return (
      <span className={`inline-flex items-center gap-1 text-xs tabular-nums ${dark ? 'text-zinc-200' : 'text-zinc-800'} ${className}`}>
        <span>{display || '—'}</span>
        {dayOffsetBadge}
        {cueBadge}
      </span>
    );
  }

  // Simple non-expression touch fields keep the shared fast keypad.
  if (isTouch && !expressionEnabled) {
    return (
      <div className={`flex items-center gap-1 ${className}`}>
        <button
          type="button"
          data-timefield
          aria-label={ariaLabel}
          onClick={openKeypad}
          className={`flex-1 min-w-0 flex items-center ${align === 'left' ? 'justify-start' : 'justify-center'} gap-1 px-2 py-1.5 rounded border text-xs tabular-nums transition-colors ${boxed ? `${inputCls('sm')} flex ${align === 'left' ? 'justify-start' : 'justify-center'}` : dark ? 'bg-zinc-950 border-zinc-700 text-zinc-100 hover:bg-zinc-900' : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50'}`}
        >
          <span className="truncate">{display || <span className="text-zinc-400">{placeholder}</span>}</span>
          {dayOffsetBadge}
          {cueBadge}
        </button>
        {resetBtn}
        {keypadOpen && (
          <TimeKeypad
            value={draft}
            onCommit={v => { commitChange(v.trim()); setKeypadOpen(false); }}
            onCancel={() => setKeypadOpen(false)}
          />
        )}
      </div>
    );
  }

  const inputClass = boxed
    ? `${inputCls('sm')} w-full min-w-[3.25rem] tabular-nums ${alignCls} outline-none${activeError ? ' border-red-500' : ''}`
    : `w-full min-w-[3.25rem] px-1.5 py-0.5 rounded bg-transparent text-xs tabular-nums ${alignCls} outline-none cursor-text transition-colors ${activeError ? 'ring-1 ring-red-500' : ''} ${dark
      ? 'text-zinc-100 hover:bg-zinc-800 hover:ring-1 hover:ring-zinc-700 focus:bg-zinc-800 focus:ring-2 focus:ring-zinc-600'
      : 'text-zinc-800 hover:bg-blue-50 hover:ring-1 hover:ring-blue-200 focus:bg-white focus:ring-2 focus:ring-blue-400'}`;

  return (
    <div className={`relative flex items-center gap-1 min-w-0 ${className}`} data-call-expression-field={expressionEnabled ? '' : undefined}>
      <div ref={anchorRef} className="relative flex-1 min-w-0">
        <input
          ref={inputRef}
          data-timefield
          aria-label={ariaLabel}
          aria-invalid={activeError ? true : undefined}
          aria-describedby={activeError ? errorId : undefined}
          type="text"
          enterKeyHint="done"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          value={focused ? draft : display}
          placeholder={display || placeholder}
          onChange={e => {
            setDraft(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setError(null);
            setDismissed(false);
          }}
          onFocus={e => {
            setFocused(true);
            setDraft(displayForEdit);
            setError(null);
            setDismissed(false);
            const el = e.currentTarget;
            // Select after React swaps the display value for the raw expression.
            requestAnimationFrame(() => {
              el.select();
              setCaret(el.selectionStart ?? displayForEdit.length);
            });
          }}
          onKeyUp={e => syncCaret(e.currentTarget)}
          onClick={e => syncCaret(e.currentTarget)}
          onSelect={e => syncCaret(e.currentTarget)}
          onKeyDown={e => {
            if (menuOpen) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                e.stopPropagation();
                menuRef.current?.moveHighlight(e.key === 'ArrowDown' ? 1 : -1);
                return;
              }
              if (e.key === 'Enter' || e.key === 'Tab') {
                if (!e.shiftKey && menuRef.current?.activateHighlighted()) {
                  e.preventDefault();
                  e.stopPropagation();
                  return;
                }
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setDismissed(true);
                return;
              }
            }
            if (e.key === 'Enter' && !isImeConfirm(e)) {
              e.preventDefault();
              commitMovementRef.current = 'enter';
              e.currentTarget.blur();
            }
            else if (e.key === 'Escape') {
              e.preventDefault();
              cancelRef.current = true;
              setError(null);
              onCancel?.();
              e.currentTarget.blur();
            }
          }}
          onBlur={() => {
            if (cancelRef.current) {
              cancelRef.current = false;
              setDraft(displayForEdit);
              setFocused(false);
              setError(null);
              return;
            }
            commitDraft();
          }}
          className={inputClass}
        />
        {menuOpen && (
          <SearchMenu
            ref={menuRef}
            mode="inline"
            hideTrigger
            open
            anchorRef={anchorRef}
            placeholder="Search call times…"
            items={menuItems}
            query={queryInfo.query}
            panelWidth={260}
            maxMenuHeight={220}
            browseAll={queryInfo.query.trim().length === 0}
            highlightOnOpen={queryInfo.query.trim().length > 0}
            onOpenChange={next => { if (!next) setDismissed(true); }}
            onSelect={item => insertOption(item.id)}
          />
        )}
      </div>
      {windowOffsetCue}
      {dayOffsetBadge}
      {cueBadge}
      {messageNode}
      {overrideDot}
      {resetBtn}
    </div>
  );
};

export default TimeField;
