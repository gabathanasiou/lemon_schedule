import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, RotateCcw } from 'lucide-react';
import {
  FormulaBrowserDialog,
  FormulaInput,
  IS_COARSE,
  coarsePx,
  inputCls,
  useCoarseScale,
  useKitTheme,
  type FormulaPreview,
  type FormulaInputHandle,
} from '@gabriel/ui-kit';
import { useTouchMode } from '../lib/useMarquee';
import { useAmbientKitMode } from '../lib/useAmbientKitMode';
import TimeKeypad from './TimeKeypad';
import { isImeConfirm } from '../lib/keys';
import { useCommittedGlideNotify } from '../lib/useGlideFlash';
import { useGlideModalShield } from '../lib/glideModalShield';
import { useCurrentDocument } from '../lib/popoutTarget';
import { RelativeEquationGhost } from './RelativeEquation';
import {
  INLINE_PAD_BOTTOM,
  INLINE_PAD_LEFT,
  INLINE_PAD_RIGHT,
  INLINE_PAD_TOP,
  useFormulaInlineGeometry,
  type FormulaInlineGeometry,
} from './formulaInlineOverlay';
import {
  callFieldCatalog,
  callFieldCommit,
  callFieldDecorate,
  callFieldPreview,
  callFieldRestState,
  callFieldSuggestions,
  type CallFieldCommitOptions,
  type CallFieldFailure,
  type CallFieldRestState,
} from '../lib/callTimeFieldAdapter';
import {
  resolveCallTimeExpression,
  type CallRefContext,
  type CallRefOption,
  type CallResolutionIssue,
  type ResolvedCallTimeExpression,
} from '../lib/callTimes';

const EMPTY_REFS: readonly CallRefOption[] = [];

/**
 * Shared call-time expression input (D11/D19/RM-479).
 *
 * A thin shell over the kit `FormulaInput` (rest display ↔ editable expression
 * in place, suggestion picker, reference decorations, live preview popover)
 * and kit `FormulaBrowserDialog` (call-reference catalog). All call semantics
 * — readable `[Label]` serialization, resolution/cycle/missing-source preview,
 * canonical commit validation, midnight offset cues — live in the pure
 * `lib/callTimeFieldAdapter.ts` over `lib/callTimes.ts`. Non-expression fields
 * (legacy absolute/relative time, weather, touch keypad) keep the plain input
 * path; Glide call cells pass `onDone` and render the compact bare core.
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
  /** Draw the kit textbox (`.ui-input`) — the shared formula-field frame —
   *  instead of the compact inline cell. For chrome-level fields (crew
   *  pre-calls) that sit beside pickers. */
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
  /** Internal Glide-cell hint: the overlay opened by typing a key (so the
   *  normal cell editor keeps that key instead of selecting all). */
  inlineOpenedByKey?: boolean;
  /** Internal Glide-cell hint: the cell's painted display value before this
   *  edit (the math-mode ghost / absolute-mode base). */
  inlineBaseDisplay?: string;
}

function ResetButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Reset to calculated"
      title="Reset to calculated"
      onClick={onClick}
      className="p-1 rounded shrink-0 text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-item-hover-bg)] transition-colors"
    >
      <RotateCcw className="w-3 h-3" />
    </button>
  );
}

function DayOffsetBadge({ rest }: { rest: CallFieldRestState }) {
  if (!rest.dayOffset) return null;
  return (
    <span
      data-call-day-offset
      title={rest.dayOffsetTitle}
      className="shrink-0 text-[9px] font-semibold tabular-nums text-[color:var(--ui-text-muted)]"
    >
      {rest.dayOffsetText}
    </span>
  );
}

function FormulaCueBadge({ rest }: { rest: CallFieldRestState }) {
  if (!rest.formulaCue) return null;
  return (
    <span
      data-call-formula-cue
      aria-label="Live call expression"
      title="Live call expression"
      className="shrink-0 text-[10px] italic text-[color:var(--ui-text-faint)]"
    >
      ƒ
    </span>
  );
}

function OverrideDot() {
  return <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" title="Overridden" />;
}

function StoredIssue({ message, id }: { message: string; id?: string }) {
  return (
    <span
      data-call-issue
      role="alert"
      title={message}
      id={id}
      className="min-w-0 max-w-[14rem] truncate text-[10px] font-semibold leading-tight text-red-600 dark:text-red-400"
    >
      {message}
    </span>
  );
}

/** Inline Glide-cell editor chrome — mirrors Budget FormulaField's floating
 *  formula box (same geometry, padding, accent ring and shadow). */
const TIME_INLINE_INPUT_CLASS = 'min-w-0 bg-transparent border-0 outline-none p-0 font-sans text-[12px] leading-[16px] text-[color:var(--ui-text-strong)] placeholder:text-[color:var(--ui-text-faint)]';
const TIME_INLINE_INPUT_STYLE: React.CSSProperties = {
  textAlign: 'left',
  padding: 0,
  paddingRight: INLINE_PAD_RIGHT,
  margin: 0,
  background: 'transparent',
  border: 'none',
  outline: 'none',
  boxShadow: 'none',
  resize: 'none',
  width: '100%',
  fontSize: 12,
  lineHeight: '16px',
  color: 'var(--ui-text-strong)',
  caretColor: 'var(--ui-text-strong)',
  overflowWrap: 'anywhere',
  wordBreak: 'break-word',
};

function timeFieldInlineBoxStyle(geometry: FormulaInlineGeometry, kind: InlineFormulaKind): React.CSSProperties {
  return {
    position: 'fixed',
    left: geometry.left,
    top: geometry.top,
    width: geometry.width,
    maxWidth: geometry.maxW,
    minHeight: geometry.cellH,
    visibility: 'visible',
    zIndex: 20,
    padding: `${INLINE_PAD_TOP}px 0 ${INLINE_PAD_BOTTOM}px ${INLINE_PAD_LEFT}px`,
    boxSizing: 'border-box',
    display: 'flex',
    alignItems: 'center',
    transition: 'box-shadow 180ms ease-out, background-color 180ms ease-out',
    background: 'var(--ui-panel-bg, #fff)',
    borderRadius: 3,
    boxShadow: inlineModeRing(kind),
  };
}

export const TimeField: React.FC<TimeFieldProps> = (props) => {
  const {
    value = '',
    resolvedTime,
    readOnly,
    className = '',
    theme,
    callRefs,
    expressionContext,
    anchorTime,
    resolvedDayOffset,
    resolvedIssue,
    hideOverrideDot,
    onReset,
    notifyGlide = true,
  } = props;
  const armGlideNotify = useCommittedGlideNotify(value, notifyGlide);
  const ambient = useAmbientKitMode();
  const kitTheme = useKitTheme();
  const dark = (theme ?? ambient) === 'dark';
  const expressionEnabled = !!(callRefs || expressionContext);
  const refOptions = callRefs ?? EMPTY_REFS;

  const rest = useMemo(
    () => callFieldRestState({
      value,
      resolvedTime,
      refOptions,
      expressionEnabled,
      resolvedDayOffset,
      expressionContext,
      anchorTime,
    }),
    [value, resolvedTime, refOptions, expressionEnabled, resolvedDayOffset, expressionContext, anchorTime],
  );

  if (readOnly) {
    return (
      <span className={`inline-flex items-center gap-1 text-xs tabular-nums ${dark ? 'text-zinc-200' : 'text-zinc-800'} ${className}`}>
        <span>{rest.display || '—'}</span>
        <DayOffsetBadge rest={rest} />
        <FormulaCueBadge rest={rest} />
      </span>
    );
  }

  if (!expressionEnabled) {
    return (
      <PlainTimeField
        {...props}
        value={value}
        rest={rest}
        dark={dark}
        armGlideNotify={armGlideNotify}
        hideOverrideDot={hideOverrideDot}
        onReset={onReset}
        resolvedIssue={resolvedIssue}
      />
    );
  }

  const themeAttrs = kitTheme
    ? {
      'data-mode': kitTheme.mode,
      'data-accent': kitTheme.accent,
      'data-surface': kitTheme.surface,
      'data-context': kitTheme.context,
    }
    : undefined;

  return (
    <ExpressionTimeField
      {...props}
      value={value}
      rest={rest}
      refOptions={refOptions}
      armGlideNotify={armGlideNotify}
      hideOverrideDot={hideOverrideDot}
      onReset={onReset}
      resolvedIssue={resolvedIssue}
      className={className}
      themeAttrs={themeAttrs}
    />
  );
};

interface PlainTimeFieldProps extends TimeFieldProps {
  value: string;
  rest: CallFieldRestState;
  dark: boolean;
  armGlideNotify: () => void;
}

/** Legacy absolute/relative time field (no call references): plain input on
 *  desktop, shared keypad trigger on touch. Kept as the existing path. */
function PlainTimeField({
  value,
  onChange,
  readOnly,
  placeholder = '—',
  className = '',
  onReset,
  autoFocus,
  hideOverrideDot,
  ariaLabel,
  align = 'center',
  boxed = false,
  onDone,
  onCancel,
  rest,
  dark,
  armGlideNotify,
  resolvedIssue,
}: PlainTimeFieldProps) {
  const isTouch = useTouchMode();
  const alignCls = align === 'left' ? 'text-left' : 'text-center';
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const [keypadOpen, setKeypadOpen] = useState(false);
  const cancelRef = useRef(false);
  const commitMovementRef = useRef<'enter' | 'blur'>('blur');
  const inputRef = useRef<HTMLInputElement>(null);
  const errorId = useId();

  useEffect(() => {
    if (!focused) setDraft(rest.editText);
  }, [value, focused, rest.editText]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const commitChange = (raw: string) => {
    armGlideNotify();
    onChange(raw);
  };

  const hasOverride = rest.hasOverride;
  const resetBtn = onReset && hasOverride ? (
    <ResetButton onClick={() => { armGlideNotify(); setError(null); onReset(); }} />
  ) : null;
  const overrideDot = hasOverride && !hideOverrideDot ? <OverrideDot /> : null;
  const storedError = error || resolvedIssue?.message || null;
  const activeError = focused ? null : storedError;

  if (isTouch) {
    return (
      <div className={`flex items-center gap-1 ${className}`}>
        <button
          type="button"
          data-timefield
          aria-label={ariaLabel}
          onClick={() => { setDraft(value); setKeypadOpen(true); }}
          className={`flex-1 min-w-0 flex items-center ${align === 'left' ? 'justify-start' : 'justify-center'} gap-1 px-2 py-1.5 rounded border text-xs tabular-nums transition-colors ${boxed ? `${inputCls('sm')} flex ${align === 'left' ? 'justify-start' : 'justify-center'}` : dark ? 'bg-zinc-950 border-zinc-700 text-zinc-100 hover:bg-zinc-900' : 'border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-50'}`}
        >
          <span className="truncate">{rest.display || <span className="text-zinc-400">{placeholder}</span>}</span>
          <DayOffsetBadge rest={rest} />
          <FormulaCueBadge rest={rest} />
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
    : `w-full min-w-[3.25rem] px-1.5 py-0.5 rounded bg-transparent text-xs tabular-nums ${alignCls} outline-none cursor-text transition-colors ${activeError ? ' ring-1 ring-red-500' : ''} ${dark
      ? 'text-zinc-100 hover:bg-zinc-800 hover:ring-1 hover:ring-zinc-700 focus:bg-zinc-800 focus:ring-2 focus:ring-zinc-600'
      : 'text-zinc-800 hover:bg-blue-50 hover:ring-1 hover:ring-blue-200 focus:bg-white focus:ring-2 focus:ring-blue-400'}`;

  return (
    <div className={`relative flex items-center gap-1 min-w-0 ${className}`}>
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
        value={focused ? draft : rest.display}
        placeholder={rest.display || placeholder}
        onChange={e => {
          setDraft(e.target.value);
          setError(null);
        }}
        onFocus={e => {
          setFocused(true);
          setDraft(rest.editText);
          setError(null);
          const el = e.currentTarget;
          requestAnimationFrame(() => {
            el.select();
          });
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !isImeConfirm(e)) {
            e.preventDefault();
            commitMovementRef.current = 'enter';
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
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
            setDraft(rest.editText);
            setFocused(false);
            setError(null);
            return;
          }
          const movement = commitMovementRef.current;
          commitMovementRef.current = 'blur';
          const committed = callFieldCommit(draft, { expressionEnabled: false, value });
          const raw = committed.ok ? committed.raw : draft.trim();
          const changed = committed.ok ? committed.changed : raw !== value;
          if (changed) commitChange(raw);
          setError(null);
          setFocused(false);
          onDone?.(raw, changed, movement);
        }}
        className={inputClass}
      />
      <DayOffsetBadge rest={rest} />
      <FormulaCueBadge rest={rest} />
      {storedError && !focused ? <StoredIssue message={storedError} id={errorId} /> : null}
      {overrideDot}
      {resetBtn}
    </div>
  );
}

type InlinePhase = 'normal' | 'formula';
type InlineFormulaKind = 'formula' | 'math' | 'absolute';

/** Inline Glide cell entry trigger: `=` starts formula mode (consumed), `==`
 *  starts absolute/replace mode (green, consumed), a leading operator starts
 *  math mode, `@` starts reference/formula mode. Any other activation stays a
 *  plain normal cell edit. */
function inlineStartTrigger(rawValue: string): { kind: InlineFormulaKind; draft: string } | null {
  const raw = String(rawValue ?? '');
  if (raw === '==' || raw === '＝=') return { kind: 'absolute', draft: '' };
  if (raw === '=' || raw === '＝') return { kind: 'formula', draft: '' };
  if (/^[+\-*/×÷]$/.test(raw)) return { kind: 'math', draft: raw };
  if (raw === '@') return { kind: 'formula', draft: '@' };
  return null;
}

/** Budget-page mode accents: formula blue, relative math amber, absolute /
 *  replace math green. */
function inlineModeRing(kind: InlineFormulaKind): string {
  if (kind === 'math') return '0 0 0 1px #d97706, 0 6px 16px rgba(0, 0, 0, 0.18)';
  if (kind === 'absolute') return '0 0 0 1px #059669, 0 6px 16px rgba(0, 0, 0, 0.18)';
  return '0 0 0 1px #2563eb, 0 6px 16px rgba(0, 0, 0, 0.18)';
}

interface ExpressionTimeFieldProps extends TimeFieldProps {
  value: string;
  rest: CallFieldRestState;
  refOptions: readonly CallRefOption[];
  armGlideNotify: () => void;
  /** Ambient kit theme axes re-published on the wrapper so kit tokens resolve
   *  correctly inside body-level portals (Glide overlay editors, pop-outs). */
  themeAttrs?: Record<string, string>;
}

function ExpressionTimeField({
  value,
  onChange,
  placeholder = '—',
  className = '',
  onReset,
  autoFocus,
  hideOverrideDot,
  ariaLabel,
  align = 'center',
  boxed = false,
  expressionContext,
  anchorTime,
  resolveExpression,
  onDone,
  onCancel,
  inlineOpenedByKey,
  inlineBaseDisplay: inlineBaseDisplayProp,
  rest,
  refOptions,
  armGlideNotify,
  resolvedIssue,
  themeAttrs,
}: ExpressionTimeFieldProps) {
  const inline = !!onDone;
  const bareField = inline || !boxed;
  const currentDocument = useCurrentDocument();
  const startTrigger = useMemo(
    () => (inline ? inlineStartTrigger(value) : null),
    // Cell activations remount this field (key={activation}); read once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [inlinePhase, setInlinePhase] = useState<InlinePhase>(() => (startTrigger ? 'formula' : 'normal'));
  const [formulaKind, setFormulaKind] = useState<InlineFormulaKind>(() => startTrigger?.kind ?? 'formula');
  const [formulaSeed, setFormulaSeed] = useState(() => startTrigger?.draft ?? '');
  const [normalDraft, setNormalDraft] = useState(() => (startTrigger ? startTrigger.draft : rest.editText));
  const [focused, setFocused] = useState(() => (inline ? inlinePhase === 'formula' : false));
  const focusedRef = useRef(inline && inlinePhase === 'formula');
  const [browserOpen, setBrowserOpen] = useState(false);
  const browserOpenRef = useRef(false);
  const [rejectedError, setRejectedError] = useState<string | null>(null);
  const movementRef = useRef<'enter' | 'blur'>('blur');
  const handleRef = useRef<FormulaInputHandle>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const normalInputRef = useRef<HTMLInputElement>(null);
  const normalDoneRef = useRef(false);
  const normalCancelRef = useRef(false);
  const normalAbandonedRef = useRef(false);
  const normalDraftRef = useRef(normalDraft);
  normalDraftRef.current = normalDraft;
  const openedRestRef = useRef(false);
  const insertedInBrowserRef = useRef(false);
  const draftRef = useRef(startTrigger?.draft ?? rest.editText);
  const editTextRef = useRef(rest.editText);
  editTextRef.current = rest.editText;
  const focusSelectionRef = useRef<'all' | 'end'>('all');
  const coarseScale = useCoarseScale();
  const bookReserve = IS_COARSE && coarseScale > 0 ? coarsePx(28, 36, coarseScale) + 8 : 28;
  const [inlineDraft, setInlineDraft] = useState(() => startTrigger?.draft ?? rest.editText);
  const inlineDraftRef = useRef(inlineDraft);
  inlineDraftRef.current = inlineDraft;
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);

  useGlideModalShield(browserOpen);

  const inlineReady = () => {
    focusedRef.current = true;
    setFocused(true);
    const handle = handleRef.current;
    if (!handle) return;
    const text = inlineDraftRef.current;
    handle.setDraft(text, { start: text.length, end: text.length });
    handle.focusAt(text.length);
  };

  const baseDisplayFallback = rest.display || rest.editText;
  const inlineBaseDisplay = inlineBaseDisplayProp
    && inlineBaseDisplayProp !== '—'
    && inlineBaseDisplayProp !== '!'
    ? inlineBaseDisplayProp.replace(/\s+[+-]\d+d$/i, '')
    : baseDisplayFallback;
  const mathBaseClock = (() => {
    const match = /(\d{1,2}:\d{2}(?:\s*(?:am|pm))?)/i.exec(inlineBaseDisplay);
    return match ? match[1].replace(/\s+/g, '') : '';
  })();
  const hasMathBase = mathBaseClock.length > 0;
  const formulaPhase = inline && inlinePhase === 'formula';
  const { overlayMarkerRef, inlineCell, inlineGeometry } = useFormulaInlineGeometry({
    inline: formulaPhase,
    wrapperRef: rootRef,
    draft: inline ? inlineDraft : rest.editText,
    placeholder,
    relativeOperator: formulaPhase && formulaKind === 'math' && hasMathBase ? '+' : null,
    absoluteMathMode: formulaPhase && formulaKind === 'absolute' && hasMathBase,
    relativeBaseLabel: formulaPhase && formulaKind === 'absolute' && hasMathBase ? inlineBaseDisplay : undefined,
    relativeEquationLeft: formulaPhase && formulaKind === 'math' && hasMathBase ? inlineBaseDisplay : null,
    // Call-time cell boxes size to their content (leading ghost/prefix +
    // typed text + book button) and grow as text is typed instead of starting
    // at the wider Budget formula-cell floor.
    minWidth: 56,
    onReady: inlineReady,
  });

  // Inline Glide cells portal the Floating editor box like Budget FormulaField
  // (Glide's own overlay clips + uses a dark grid accent, not the formula-box
  // look). Measure from the hidden marker inside the Glide overlay; render in
  // the overlay layer inside modals so it stays above the dialog content.
  useLayoutEffect(() => {
    if (!inline) return;
    const doc = currentDocument ?? document;
    const marker = overlayMarkerRef.current;
    const host = marker?.closest<HTMLElement>('[data-glide-overlay-layer]')
      ?? doc.getElementById('portal')
      ?? doc.body;
    setPortalHost(host);
  }, [inline, currentDocument, overlayMarkerRef]);

  // Kit `FormulaInput` owns the input node; expose the shared test hook on it.
  useEffect(() => {
    const input = rootRef.current?.querySelector('input, textarea');
    input?.setAttribute('data-timefield', '');
  }, [inline, portalHost, inlineCell]);

  // Normal (non-formula) Glide cell editor: focus + select-all (or keep the
  // typed trigger key at the caret when the overlay opened by typing).
  useEffect(() => {
    if (!inline || inlinePhase !== 'normal') return;
    const el = normalInputRef.current;
    if (!el) return;
    el.focus();
    if (inlineOpenedByKey) {
      const end = el.value.length;
      el.setSelectionRange(end, end);
    } else {
      el.select();
    }
  }, [inline, inlinePhase, inlineOpenedByKey]);

  // On entering edit mode swap the rest display for the readable expression in
  // the SAME mounted input (after the focused render, so the kit's reset
  // effect sees the edit value prop and never restores the rest clock).
  useLayoutEffect(() => {
    if (!focused || inline) return;
    const text = editTextRef.current;
    if (focusSelectionRef.current === 'end') {
      focusSelectionRef.current = 'all';
      handleRef.current?.setDraft(text, { start: text.length, end: text.length });
    } else {
      handleRef.current?.setDraft(text, { start: 0, end: text.length });
    }
  }, [focused]);

  const suggestions = useMemo(() => callFieldSuggestions({ refOptions }), [refOptions]);
  const decorate = useMemo(() => callFieldDecorate({ refOptions }), [refOptions]);
  const catalog = useMemo(() => callFieldCatalog({ refOptions }), [refOptions]);
  const preview = useMemo(() => {
    const base = callFieldPreview({ refOptions, expressionContext, anchorTime, resolveExpression });
    if (resolveExpression || expressionContext) return base;
    return (draft: string): FormulaPreview | null => {
      const existing = base(draft);
      if (existing) return existing;
      const text = String(draft ?? '').trim();
      if (!text || text === '=') return null;
      const committed = callFieldCommit(text, { refOptions, expressionEnabled: true });
      if (!committed.ok) {
        const failure = committed as CallFieldFailure;
        return { result: failure.error, error: failure.error };
      }
      return null;
    };
  }, [refOptions, expressionContext, anchorTime, resolveExpression]);

  const mathPreview = (draft: string): FormulaPreview | null => {
    const trimmed = String(draft ?? '').trim();
    if (!trimmed) return null;
    // No anchored clock (e.g. project-template crew defaults): there is
    // nothing to adjust relatively; fall back to the expression preview path.
    if (!mathBaseClock) return null;
    const resolved = resolveCallTimeExpression(trimmed, {
      anchor: mathBaseClock,
      ...(expressionContext ? { context: expressionContext } : {}),
    });
    if (resolved.status === 'error') {
      const issueMessage = resolved.issue?.message || 'Invalid time adjustment.';
      return { result: issueMessage, error: issueMessage };
    }
    if (resolved.status === 'clock' && resolved.time) {
      const offset = resolved.dayOffset
        ? (resolved.dayOffset > 0 ? ` +${resolved.dayOffset}d` : ` -${Math.abs(resolved.dayOffset)}d`)
        : '';
      return { result: `→ ${resolved.time}${offset}` };
    }
    return null;
  };

  const activePreview = inline && formulaKind === 'math' ? mathPreview : preview;

  const commitOptions = useMemo<CallFieldCommitOptions>(() => ({
    refOptions,
    value,
    expressionContext,
    anchorTime,
    resolveExpression,
    expressionEnabled: true,
  }), [refOptions, value, expressionContext, anchorTime, resolveExpression]);

  const switchToFormula = (kind: InlineFormulaKind, draft: string) => {
    normalAbandonedRef.current = true;
    draftRef.current = draft;
    inlineDraftRef.current = draft;
    setFormulaKind(kind);
    setFormulaSeed(draft);
    setInlineDraft(draft);
    setInlinePhase('formula');
    setRejectedError(null);
    focusedRef.current = true;
    setFocused(true);
    movementRef.current = 'blur';
  };

  const commitNormal = (movement: 'enter' | 'blur') => {
    if (normalDoneRef.current || normalAbandonedRef.current) return false;
    if (normalCancelRef.current) {
      normalCancelRef.current = false;
      return false;
    }
    const result = callFieldCommit(normalDraftRef.current, commitOptions);
    if (!result.ok) {
      setRejectedError((result as CallFieldFailure).error);
      return false;
    }
    normalDoneRef.current = true;
    setRejectedError(null);
    if (result.changed) {
      armGlideNotify();
      onChange(result.raw);
    }
    onDone?.(result.raw, result.changed, movement);
    return true;
  };

  const handleNormalChange = (next: string) => {
    setRejectedError(null);
    if (next === '==') {
      switchToFormula('absolute', '');
      return;
    }
    if (next.startsWith('=')) {
      switchToFormula('formula', next.slice(1));
      return;
    }
    if (next.startsWith('@')) {
      switchToFormula('formula', next);
      return;
    }
    if (/^[+\-*/×÷]$/.test(next)) {
      switchToFormula('math', next);
      return;
    }
    normalDraftRef.current = next;
    setNormalDraft(next);
  };

  const handleNormalKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !isImeConfirm(event.nativeEvent)) {
      event.preventDefault();
      event.stopPropagation();
      commitNormal('enter');
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      normalCancelRef.current = true;
      onCancel?.();
    }
  };

  const handleNormalBlur = () => {
    commitNormal('blur');
  };

  const commit = (expression: string) => {
    const movement = movementRef.current;
    movementRef.current = 'blur';
    // Inline cell math mode adjusts the cell's CURRENT displayed time (the
    // ghost value), then stores the resulting fixed clock — unlike formula
    // mode, which stores the typed expression relative to the call graph.
    if (inline && formulaKind === 'math' && expression.trim() && mathBaseClock) {
      const resolved = resolveCallTimeExpression(expression.trim(), {
        anchor: mathBaseClock,
        ...(expressionContext ? { context: expressionContext } : {}),
      });
      if (resolved.status !== 'clock' || !resolved.time) {
        setRejectedError(resolved.issue?.message || 'Invalid time adjustment.');
        return;
      }
      const raw = resolved.time;
      const changed = raw !== value;
      setRejectedError(null);
      if (changed) {
        armGlideNotify();
        onChange(raw);
      }
      onDone?.(raw, changed, movement);
      if (movement === 'enter') {
        const input = rootRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
        if (input?.isConnected) input.blur();
      }
      return;
    }
    const result = callFieldCommit(expression, commitOptions);
    if (!result.ok) {
      // The kit preview normally blocks invalid commits; keep this fallback so
      // a host without a graph resolver can never store an invalid draft.
      setRejectedError((result as CallFieldFailure).error);
      return;
    }
    setRejectedError(null);
    if (result.changed) {
      armGlideNotify();
      onChange(result.raw);
    }
    onDone?.(result.raw, result.changed, movement);
    if (movement === 'enter') {
      const input = rootRef.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
      if (input?.isConnected) input.blur();
    }
  };

  const handleFocus = (event: React.FocusEvent<HTMLDivElement>) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
    if (focusedRef.current) return;
    focusedRef.current = true;
    focusSelectionRef.current = 'all';
    setFocused(true);
    setRejectedError(null);
    movementRef.current = 'blur';
  };

  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    const tag = (event.target as HTMLElement | null)?.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
    if (browserOpenRef.current) return;
    if (!focusedRef.current) return;
    focusedRef.current = false;
    setFocused(false);
    setRejectedError(null);
    movementRef.current = 'blur';
  };

  const handleDraftChange = (next: string) => {
    draftRef.current = next;
    setInlineDraft(next);
    setRejectedError(previous => (previous ? null : previous));
  };

  // Any caret/selection edit (typing, suggestion pick, paste) is no longer an
  // Enter commit. The kit calls this on text edits but not on its commit-time
  // draft trim, which preserves the Enter movement tag set in onKeyDown.
  const handleSelectionChange = () => {
    movementRef.current = 'blur';
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (
      inline
      && formulaKind === 'formula'
      && event.key === '='
      && draftRef.current === ''
    ) {
      // Second `=` on an empty fresh formula draft enters absolute/replace
      // mode (green ring), matching Budget's inline formula editor.
      event.preventDefault();
      event.stopPropagation();
      switchToFormula('absolute', '');
      return;
    }
    if (event.key === 'Enter' && !isImeConfirm(event.nativeEvent)) {
      movementRef.current = 'enter';
    } else if (event.key === 'Tab' || event.key === 'Escape') {
      movementRef.current = 'blur';
    }
  };

  const openBrowser = () => {
    if (!focusedRef.current) {
      openedRestRef.current = true;
      focusedRef.current = true;
      focusSelectionRef.current = 'end';
      setFocused(true);
      setRejectedError(null);
      const text = rest.editText;
      draftRef.current = text;
    } else {
      openedRestRef.current = false;
    }
    insertedInBrowserRef.current = false;
    browserOpenRef.current = true;
    setBrowserOpen(true);
  };

  const closeBrowser = () => {
    browserOpenRef.current = false;
    setBrowserOpen(false);
    if (openedRestRef.current && !insertedInBrowserRef.current) {
      // Cancelling a book opened at rest: put the caret at the end of the
      // editable expression after the kit restores focus.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (focusedRef.current) handleRef.current?.focusAt(draftRef.current.length);
        });
      });
    }
    openedRestRef.current = false;
  };

  const handleBrowserInsert = (entry: { insert?: string; label: string }) => {
    const handle = handleRef.current;
    if (!handle) return false;
    insertedInBrowserRef.current = true;
    // Literal caret insertion: passing an explicit collapsed range keeps the
    // kit's no-range identifier-fragment replacement from eating the word
    // before the caret (e.g. the trailing `m` of `- 30m`).
    const caret = handle.getCaret();
    handle.insert(entry.insert ?? `@${entry.label.replace(/ · Call time$/i, '')} `, { start: caret, end: caret });
    return true;
  };

  const resetBtn = onReset && rest.hasOverride ? (
    <ResetButton onClick={() => { armGlideNotify(); setRejectedError(null); onReset(); }} />
  ) : null;
  const overrideDot = rest.hasOverride && !hideOverrideDot ? <OverrideDot /> : null;
  const storedError = rejectedError ?? resolvedIssue?.message ?? null;
  const visibleStoredError = focused ? rejectedError : storedError;

  const textAlignStyle: React.CSSProperties = {
    textAlign: align === 'left' ? 'left' : 'center',
    ...(bareField ? { paddingTop: 2, paddingBottom: 2 } : {}),
    ...(align === 'center' ? { paddingLeft: bookReserve } : {}),
  };
  const fieldClass = bareField
    ? `w-full min-w-0 rounded-[var(--ui-radius-input)] focus-within:bg-[var(--ui-input-focus-bg)] focus-within:ring-1 focus-within:ring-[color:var(--ui-input-focus-border)]${inline ? '' : ' hover:bg-[var(--ui-input-hover-bg)]'}`
    : 'w-full min-w-0';

  const modePrefix = inline
    ? (formulaKind === 'absolute' ? '==' : formulaKind === 'formula' ? '=' : null)
    : null;
  const formulaLeading = inline && formulaKind === 'math' && hasMathBase ? (
    <RelativeEquationGhost kind="left">{inlineBaseDisplay}</RelativeEquationGhost>
  ) : inline && formulaKind === 'absolute' && hasMathBase ? (
    <>
      <RelativeEquationGhost kind="left">{inlineBaseDisplay}</RelativeEquationGhost>
      <span
        aria-hidden="true"
        className="shrink-0 select-none font-sans text-[12px] leading-[16px] text-[color:var(--ui-text-muted)]"
        data-formula-equation-arrow
      >
        →
      </span>
    </>
  ) : modePrefix ? (
    <span
      aria-hidden="true"
      data-formula-mode-prefix={formulaKind}
      className="shrink-0 select-none font-sans text-[12px] leading-[16px] text-[color:var(--ui-text-muted)]"
    >
      {modePrefix}
    </span>
  ) : undefined;
  const formulaInput = (
    <FormulaInput
      ref={handleRef}
      value={inline ? formulaSeed : (focused ? rest.editText : rest.display)}
      onCommit={commit}
      onDraftChange={handleDraftChange}
      onCancel={onCancel}
      onOpenBrowser={openBrowser}
      browserOpen={browserOpen}
      suggestions={suggestions}
      preview={activePreview}
      previewPlacement="popover"
      decorate={decorate}
      clearDecorationsOnBlur
      blockCommitOnError
      containEscape={inline}
      wrap={inline}
      maxLines={6}
      bare={bareField}
      leading={formulaLeading}
      inputClassName={inline ? TIME_INLINE_INPUT_CLASS : undefined}
      inputStyle={inline ? TIME_INLINE_INPUT_STYLE : textAlignStyle}
      readOnly={false}
      ariaLabel={ariaLabel}
      placeholder={inline ? (placeholder === '—' ? undefined : placeholder) : rest.display || placeholder}
      autoFocus={inline ? false : autoFocus}
      className={inline ? 'w-full min-w-0' : fieldClass}
      onKeyDown={handleKeyDown}
      onSelectionChange={handleSelectionChange}
    />
  );

  const browserDialog = (
    <FormulaBrowserDialog
      open={browserOpen}
      onClose={closeBrowser}
      entries={catalog}
      onInsert={entry => handleBrowserInsert(entry)}
      title="Call references"
      icon={<BookOpen className="w-4 h-4" />}
      searchPlaceholder="Search call references…"
      emptyLabel="No matching call references"
      width="max-w-lg"
    />
  );

  if (inline && inlinePhase === 'normal') {
    return (
      <>
        <div ref={overlayMarkerRef} className="hidden" aria-hidden="true" data-formula-inline-marker />
        <div
          data-call-expression-field=""
          {...themeAttrs}
          className="w-full min-w-0 max-w-full"
          style={{ width: '100%', minWidth: 0, maxWidth: '100%' }}
        >
          <input
            ref={normalInputRef}
            data-timefield=""
            aria-label={ariaLabel}
            aria-invalid={rejectedError ? true : undefined}
            title={rejectedError ?? undefined}
            type="text"
            size={1}
            enterKeyHint="done"
            autoComplete="off"
            spellCheck={false}
            value={normalDraft}
            placeholder={placeholder === '—' ? undefined : placeholder}
            onChange={event => handleNormalChange(event.target.value)}
            onKeyDown={handleNormalKeyDown}
            onBlur={handleNormalBlur}
            className={`gdg-input w-full min-w-0 max-w-full border-0 bg-transparent p-0 outline-none ${rejectedError ? 'text-[color:var(--ui-danger-text)]' : ''}`}
            style={{
              textAlign: align === 'left' ? 'left' : 'center',
              font: 'inherit',
              width: '100%',
              minWidth: 0,
              maxWidth: '100%',
              boxSizing: 'border-box',
              color: rejectedError ? undefined : 'var(--ui-text-strong)',
            }}
          />
        </div>
      </>
    );
  }

  if (inline) {
    return (
      <>
        <div ref={overlayMarkerRef} className="hidden" aria-hidden="true" data-formula-inline-marker />
        {portalHost && inlineCell && inlineGeometry
          ? createPortal(
            <div
              ref={rootRef}
              data-call-expression-field=""
              data-call-inline-mode={formulaKind}
              {...themeAttrs}
              className="click-outside-ignore min-w-0"
              style={timeFieldInlineBoxStyle(inlineGeometry, formulaKind)}
              onFocus={handleFocus}
              onBlur={handleBlur}
            >
              {formulaInput}
              {browserDialog}
            </div>,
            portalHost,
          )
          : null}
      </>
    );
  }

  return (
    <div
      ref={rootRef}
      data-call-expression-field=""
      {...themeAttrs}
      className={`relative flex items-center gap-1 min-w-0 ${className}`}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      {formulaInput}
      <DayOffsetBadge rest={rest} />
      <FormulaCueBadge rest={rest} />
      {visibleStoredError ? <StoredIssue message={visibleStoredError} /> : null}
      {overrideDot}
      {resetBtn}
      {browserDialog}
    </div>
  );
}

export default TimeField;
