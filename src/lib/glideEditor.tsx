import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { GridCellKind, TextCellEntry, type Item } from '@glideapps/glide-data-grid';
import { AutocompleteDropdown } from '../components/AutocompleteDropdown';
import { EntityDropdown, type EntityItem } from '../components/EntityDropdown';
import { FormulaField } from '../components/budget/FormulaField';
import { isInlineArithmeticText, markAbsoluteDraft, markRelativeDraft, relativeOperatorAt } from './relativeExpression';
import { ScheduleLinkField, type ScheduleLinkEditorConfig } from '../components/budget/ScheduleLinkField';
import type { BudgetLineSource } from '../types';
import type { FormulaBookEntry } from './budget/formulaBook';
import type { FormulaPreview } from './budget/formulaEntry';
import type { FormulaLineRefsContext } from './budget/formulaLinePicker';
import type { RecordEdit } from '@gabriel/ui-kit';
import { isKitActionFieldCell } from '@gabriel/ui-kit/glide-controls';
import { isMultiActionFieldCell } from './glideCells';
import TimeKeypad from '../components/TimeKeypad';
import TimeField from '../components/TimeField';
import type { CallRefContext, CallRefOption, ResolvedCallTimeExpression } from './callTimes';
import { useCurrentDocument } from './popoutTarget';
import { useTouchMode } from './useMarquee';

/** Marker payload for an inline formula cell edit (roadmap 419). The Glide
 *  overlay hands a GridCell back through onCellsEdited; this Text cell carries
 *  the live draft plus a `formulaExpression` marker so hosts can keep formula
 *  writes separate from numeric text parsing and paste/fill validation while
 *  the overlay keeps the same cell kind (no editor remount mid-typing). */
export function formulaCommitCell(expression: string): any {
  return {
    kind: GridCellKind.Text,
    data: expression,
    displayData: expression,
    allowOverlay: true,
    formulaExpression: expression,
  };
}

/** Read a formula edit cell's expression; undefined for every other cell. */
export function formulaCommitValue(cell: { kind?: GridCellKind; data?: unknown } | undefined | null): string | undefined {
  const marker = (cell as { formulaExpression?: unknown } | undefined | null)?.formulaExpression;
  return marker === undefined ? undefined : String(marker);
}

/** Marker payload for the Qty `@` schedule-link overlay: a structured
 *  BudgetLineSource (link/change) or 'unlink', never numeric/formula text. */
export function scheduleLinkCommitCell(choice: BudgetLineSource | 'unlink'): any {
  return {
    kind: GridCellKind.Text,
    data: '',
    displayData: '',
    allowOverlay: true,
    scheduleLink: choice,
  };
}

/** Read a schedule-link edit's structured choice; undefined otherwise. */
export function scheduleLinkCommitValue(
  cell: { kind?: GridCellKind; data?: unknown; scheduleLink?: unknown } | undefined | null,
): BudgetLineSource | 'unlink' | undefined {
  const marker = (cell as { scheduleLink?: unknown } | undefined | null)?.scheduleLink;
  if (marker === 'unlink') return 'unlink';
  return marker && typeof marker === 'object' ? marker as BudgetLineSource : undefined;
}

export type GlideColumnEditor =
  | { kind: 'enum'; options: string[]; placeholder?: string }
  | {
      kind: 'entity';
      mode: 'single' | 'multi';
      displayMode?: 'id' | 'name';
      items: { id: string; name: string; group?: string; detail?: string; disabled?: boolean }[];
      placeholder?: string;
      uppercase?: boolean;
      keepAlphabetical?: boolean;
      renderItem?: (item: any, selected: boolean) => React.ReactNode;
      /** Fields the search box matches. Defaults to id+name; add 'group' to
       *  match the dropdown group header (e.g. a location type). */
      searchFields?: ('id' | 'name' | 'group')[];
      /** Item keys that are element-link anchors — Anchor icon in the panel. */
      anchoredKeys?: Set<string>;
      /** Custom ordering (wins over `keepAlphabetical`) — e.g. pin an action
       *  row like "Add new location…" above the alphabetized entities. */
      sortItems?: (items: EntityItem[], selectedIds: string[]) => EntityItem[];
      /** Fires for a committed value with no matching item (the shared
       *  "type a new value" flow) — e.g. open the Add Crew Member modal. */
      onCreateItem?: (val: string) => void;
      /** Grouped panels: `open` (default) or `accordion` (folded groups). */
      browse?: 'open' | 'accordion';
      /** Seed the editor with this value instead of the cell's display text —
       *  an id-keyed picker whose cell renders a NAME still opens on the row. */
      seedValue?: string;
      /** ID-keyed catalogue: show the item NAME in the editing text (commits
       *  still carry the id). */
      resolveEditing?: boolean;
      /** Key space committed by the picker: `'id'` stores stable ids (or raw
       *  typed create text) and enables kit `editRecord`; default is the
       *  entity's display mode (cast ids / name-keyed others). */
      resolveBy?: 'id' | 'name';
      /** Opt-in record-editing lane (roadmap 449) forwarded to EntityDropdown;
       *  only effective for id-valued pickers. */
      editRecord?: RecordEdit<EntityItem>;
      panelWidth?: number | string;
      /** Host suspension callback for an open picker-launched record editor. */
      onEditPendingChange?: (pending: boolean) => void;
      /** Strict palette (I/E, D/N): no "Add …" create row. */
      allowFreeText?: boolean;
    }
  | {
      /** Plain text cell with optional live uppercase (e.g. crew names). */
      kind: 'text';
      uppercase?: boolean;
      placeholder?: string;
      /** Overlay text alignment. Defaults to the column's `align` when the
       *  column is configured through `GlideEditorOptions.columns` — Glide's
       *  default TextCell editor ignores the cell's `contentAlign`, so
       *  centered/right text columns get THIS editor to match (item 223). */
      align?: 'left' | 'center' | 'right';
    }
  | {
      /** Time/duration expression cell (call times, precalls, crew calls).
       *  Desktop = the stock text editor; touch = the shared TimeKeypad, so
       *  grid cells open the SAME `: + - h m` modal as TimeField. */
      kind: 'time';
      placeholder?: string;
      align?: 'left' | 'center' | 'right';
    }
  | {
      /** Call-time expression cell (RM-479): the SAME shared TimeField/token
       *  picker as TimeField + department precalls, with call-reference labels,
       *  live resolution preview, midnight offset and missing-source/cycle
       *  rejection (retains the last valid override). */
      kind: 'callTime';
      placeholder?: string;
      align?: 'left' | 'center' | 'right';
      ariaLabel?: string;
      callRefs: readonly CallRefOption[];
      expressionContext?: CallRefContext;
      resolveExpression: (raw: string) => ResolvedCallTimeExpression;
    }
  | {
      /** Inline formula cell (roadmap 419): a typed leading `=` opens the
       *  shared FormulaField in the cell overlay (the prefix is consumed, never
       *  stored); opening a cell with an existing expression (Enter/double-
       *  click) edits that expression with the whole expression selected.
       *  Typing a non-`=` key on a formula cell opens the normal numeric
       *  TextCellEntry seeded with that key (a replacement draft, committed as
       *  a plain numeric edit without a formula marker); any other activation
       *  of a cell with no formula stays the aligned numeric text editor. */
      kind: 'formula';
      /** Existing stored expression (no leading `=`), if any. */
      formula?: string;
      entries: FormulaBookEntry[];
      preview?: (draft: string) => FormulaPreview | null;
      placeholder?: string;
      ariaLabel?: string;
      /** Optional line-reference picker context (`@<line>.<Property>`
       *  suggestions); Qty, Rate and Mult formula fields receive it in
       *  BudgetGrid; globals UI never does. */
      lineRefs?: FormulaLineRefsContext;
      /** Budget units for unit refs in formulas (HOURS/CONVERT). */
      units?: readonly import('../types').BudgetUnit[];
      /** Optional Qty `@` schedule-link overlay config. Only triggers on a
       *  direct edit-on-type `@` when this cell has NO stored formula (formula
       *  cells reserve `@` for budget-line refs in the formula editor). */
      scheduleLink?: ScheduleLinkEditorConfig;
    /** Base value for relative-operator edits (+10, /2) in this numeric cell. */
    relativeBase?: number;
    relativeBaseLabel?: string;
    absoluteMathBase?: number;
    /** Multi-cell selections only activate relative mode via the = key. */
    relativeDirectTrigger?: boolean;
      /** RM437: live canonical preview while the inline editor is open (null
       *  when empty/invalid or closed) — hosts paint referenced cells in the
       *  same per-reference colours as the formula tokens. */
      onFormulaPreviewChange?: (canonicalExpression: string | null) => void;
    };

export interface GlideEditorOptions {
  readOnlyRef: React.MutableRefObject<boolean>;
  columns: { key: string; align?: 'left' | 'center' | 'right' }[];
  /** Reads the stored cell value for a grid row (used for skipComma semantics). */
  getValue: (row: number, colKey: string) => string;
  /** Per-column editor config; columns without an entry use Glide's default text editor. */
  editors?: Record<string, GlideColumnEditor>;
  /** Per-(row,column) editor config — wins over `editors`. Use when the editor
   *  options depend on the row (e.g. a crew slot's person list is its role's
   *  roster). Return null/undefined for the default text editor. */
  getEditor?: (row: number, colKey: string, multiSelected?: boolean) => GlideColumnEditor | undefined | null;
  portalRef: React.MutableRefObject<HTMLElement | null>;
  /** Offset from Glide's reported column to the data column. Grids with a row
   *  marker use 1 (default); grids without one use 0. */
  columnOffset?: number;
}

/**
 * Builds Glide's provideEditor callback: inline enum/entity dropdowns for the
 * configured columns. Uses the component's row-marker offset
 * (dataCol = col - columnOffset) per Glide's provideEditor contract. Shared by
 * the scenes and crew glides.
 *
 * `getOpts` is read lazily on every call, and ONE component instance per column
 * key is cached for the life of the returned callback. The caller builds the
 * callback ONCE (memoized with no deps) and keeps the mutable config in a ref —
 * recreating the callback on a config change would create a new editor
 * component type and REMOUNT an open overlay, discarding in-progress typing
 * (page re-renders recreated it per keystroke/Shift press).
 *
 * The per-activation config travels through a per-column box the component
 * reads at render time (identity never changes, so a re-render during typing
 * cannot remount the overlay and re-fire select-on-open).
 */
/**
 * Resolve what a plain text editor's Enter commits. Glide's overlay temp value
 * is authoritative when the editor fired onChange (fast Fill→Enter stale fix),
 * but edit-on-type on the stock TextCellEntry opens with a seeded character
 * WITHOUT firing onChange — `committedCell()` is still undefined. In that case
 * (opened by a key, or the editor's value already differs from the stored
 * value) commit a plain Text cell carrying the editor's current value.
 */
export function resolveTextEnterCommit<T>(
  committed: T | undefined,
  opts: { openedByKey: boolean; currentVal: string; storedValue: string },
): T | { kind: GridCellKind.Text; data: string; displayData: string; allowOverlay: true } | undefined {
  if (committed !== undefined) return committed;
  if (!opts.openedByKey && opts.currentVal === opts.storedValue) return undefined;
  return {
    kind: GridCellKind.Text,
    data: opts.currentVal,
    displayData: opts.currentVal,
    allowOverlay: true,
  };
}

/** Count open Glide overlay editors per portal host so the denser cell-picker
 *  CSS stays active while any Glide picker is mounted (RM-464). */
const pickerHostCounts = new WeakMap<HTMLElement, number>();

export function createGlideCellEditor(getOpts: () => GlideEditorOptions | null) {
  interface EditorBox {
    /** null = Glide's stock TextCellEntry, aligned to `align` (item 223). */
    cfg: GlideColumnEditor | null;
    /** Cell coordinates — lets an open overlay refresh its live entity config
     *  (e.g. a renamed shared definition) without remounting the session. */
    row: number;
    colKey: string;
    /** Column alignment — styles the stock entry / a configured text editor. */
    align?: 'left' | 'center' | 'right';
    /** Monotonic per-activation id — the same Editor component instance is
     *  REUSED across overlay sessions, so mount-only effects can't re-run. */
    activation: number;
    skipComma: boolean;
    /** False when Glide opened the overlay BY the first typed key (`cellData`
     *  already differs from the stored value) — the editor must not select the
     *  typed char, or the next keystroke replaces it. */
    selectAllOnOpen: boolean;
    portal: HTMLElement | null;
    /** Seed for the editor's value when the cell's `data` is not a string
     *  (the kit's painted `kit-picker` cell carries the stored value on
     *  `seedValue` while the canvas paints a display name). */
    seed?: string;
    /** The overlay was opened on a painted picker cell. Keep the temp cell
     *  CUSTOM while typing — flipping Custom→Text on the first keystroke
     *  remounts the overlay and re-opens it on the next key. */
    customPicker?: boolean;
    /** The overlay was opened on a kit action-field cell (value + info lane):
     *  keep the temp cell CUSTOM while typing and seed its `value` — the host
     *  extracts the edited text via `actionFieldCellText`. */
    customField?: boolean;
    /** The cell's painted display value before this edit (math-mode ghost). */
    baseDisplay?: string;
    /** Stored value when the overlay opened — the baseline for edit-on-type
     *  Enter commits on the stock text entry (no onChange fires for the key
     *  that opened the editor). */
    storedValue: string;
  }
  const boxes = new Map<string, { current: EditorBox | null }>();
  const components = new Map<string, React.ComponentType<any>>();
  let activationCounter = 0;

  const editorFor = (colKey: string) => {
    let box = boxes.get(colKey);
    if (!box) {
      box = { current: null };
      boxes.set(colKey, box);
    }
    let Editor = components.get(colKey);
    if (!Editor) {
      Editor = (p: any) => {
        const { value: cellValue, onChange, onFinishedEditing, isHighlighted, validatedSelection, initialValue } = p;
        const current = box!.current as EditorBox;
        // Snapshot the activation's config ONCE per mounted editor session.
        // `provideEditor` can be called again while this editor is still open
        // (a parent/DataEditor re-render bumps box.current.activation); reading
        // the mutable box would re-run the activation effect with the stale
        // initialValue and reset the typed text to the first key (roadmap 416
        // R2 HIGH). Closing unmounts the overlay, so a new session mounts a
        // fresh snapshot.
        const sessionRef = useRef<EditorBox | null>(null);
        if (sessionRef.current === null) sessionRef.current = { ...current };
        /* An entity picker can outlive a shared definition edit launched from
           one of its rows (roadmap 449): keep its catalogue/edit hooks live by
           ID so a rename updates labels/rebases the draft in place without
           touching the session's seed/activation state. */
        if (sessionRef.current.cfg?.kind === 'entity') {
          const liveOpts = getOpts();
          const liveCfg = liveOpts
            ? (liveOpts.getEditor?.(sessionRef.current.row, sessionRef.current.colKey)
              ?? liveOpts.editors?.[sessionRef.current.colKey])
            : undefined;
          if (liveCfg?.kind === 'entity' && liveCfg !== sessionRef.current.cfg) {
            sessionRef.current.cfg = liveCfg;
          }
        }
        const { cfg, align, activation, skipComma, selectAllOnOpen, portal, seed, customPicker, customField, storedValue, baseDisplay } = sessionRef.current;
        // Mark the portal host while this Glide cell editor is open so its
        // spawned dropdown rows are a little shorter than page menus.
        useEffect(() => {
          const host = portal ?? (typeof document !== 'undefined' ? document.body : null);
          if (!host) return;
          pickerHostCounts.set(host, (pickerHostCounts.get(host) ?? 0) + 1);
          host.classList.add('glide-picker-open');
          return () => {
            const next = (pickerHostCounts.get(host) ?? 1) - 1;
            if (next <= 0) {
              pickerHostCounts.delete(host);
              host.classList.remove('glide-picker-open');
            }
            else pickerHostCounts.set(host, next);
          };
        }, [portal]);
        const isTouch = useTouchMode();
        // RM437: forward the live formula preview only while this editor
        // session is mounted, and guarantee a null clear when it closes even
        // if the formula field's own cleanup timing differs.
        const formulaPreviewRef = useRef<((canonicalExpression: string | null) => void) | undefined>(undefined);
        formulaPreviewRef.current = cfg?.kind === 'formula' ? cfg.onFormulaPreviewChange : undefined;
        useEffect(() => () => { formulaPreviewRef.current?.(null); }, []);
        // Type-to-open on a painted picker: Glide leaves a CUSTOM cell's data
        // untouched (a TEXT cell's data is replaced by the typed key), so the
        // first character seeds the editor itself. The typed key must not be
        // SELECTED on open, or the next keystroke replaces it ("MARY" → "ARY").
        const openedByKey = initialValue !== undefined;
        // Direct `@` on any Qty cell (including one with a stored formula)
        // opens the dedicated schedule-link overlay to replace the formula
        // with a live link. Formula line references still work with `@` once
        // the formula editor is open via Enter/F2/=.
        const scheduleLinkConfig = cfg?.kind === 'formula' && cfg.scheduleLink
          ? cfg.scheduleLink
          : undefined;
        const scheduleLinkMode = !!scheduleLinkConfig && initialValue === '@';
        const [scheduleLinkForced, setScheduleLinkForced] = React.useState(false);
        const scheduleLinkOpen = !!scheduleLinkConfig && (scheduleLinkMode || scheduleLinkForced);
        const relativeTrigger = cfg?.kind === 'formula'
          && cfg.relativeBase !== undefined
          && cfg.relativeDirectTrigger !== false
          && cfg.formula === undefined
          && initialValue !== undefined
          && /^[+\-*/×÷]$/.test(String(initialValue));
        const relativeSeed = relativeTrigger
          ? (initialValue === '*' ? '×' : initialValue === '/' ? '÷' : String(initialValue))
          : undefined;
        const [relativeDraft, setRelativeDraft] = React.useState<string | undefined>(relativeSeed);
        const [relativeMode, setRelativeMode] = React.useState(relativeSeed !== undefined);
        const [absoluteMode, setAbsoluteMode] = React.useState(false);
        const [formulaSeed, setFormulaSeed] = React.useState<string | undefined>(() => {
          if (cfg?.kind !== 'formula') return undefined;
          // Edit-on-type: `=` opens a fresh formula draft; on a plain numeric
          // cell a leading operator (+ - * /) opens relative mode directly.
          if (initialValue !== undefined) {
            if (initialValue.startsWith('=')) return initialValue.slice(1);
            if (relativeSeed !== undefined) return relativeSeed;
            return undefined;
          }
          return cfg.formula;
        });
        const selectOnOpen = selectAllOnOpen && !openedByKey;
        const skipLeadingComma = skipComma || openedByKey;
        const liveValRef = useRef<{ activation: number; value: string } | null>(null);
        // Action-field overlays stay CUSTOM while typing (live temp value is
        // `cellValue.data.value`). The activation seed only applies until the
        // first onChange of this session — using the stale `seed` on every
        // re-render reset the typed characters back to the original/first key
        // (roadmap 416 R2 HIGH). Painted pickers keep their seed contract.
        const liveFieldText = customField && cellValue?.kind === GridCellKind.Custom
          ? String((cellValue.data as { value?: unknown } | undefined)?.value ?? '')
          : undefined;
        const currentVal = customField
          ? (liveValRef.current?.activation === activation
            ? liveValRef.current.value
            : (openedByKey ? String(initialValue) : liveFieldText ?? seed ?? ''))
          : openedByKey && seed !== undefined
            ? String(initialValue)
            : seed ?? cellValue?.data ?? '';
        // Glide seeds its overlay temp value with the typed key that OPENED
        // the editor (edit-on-type rewrites the TEXT cell's data). That seed
        // is a search query, not a value: an outside click would commit the
        // first typed key even when the picker rejects it. Picker editors
        // only commit through their own onChange.
        const isPicker = cfg !== null && (cfg.kind === 'entity' || cfg.kind === 'enum');
        // Only a value the editor actually COMMITTED (onChange) may close the
        // cell edit. The editing seed is NOT a value: a strict picker
        // (`allowFreeText: false` — I/E, D/N, crew role, categories) rejects
        // text outside its catalogue, and committing the seed on close would
        // write the first typed key into the cell anyway.
        const latestRef = useRef<{ activation: number; cell: any } | null>(null);
        const committedCell = () =>
          latestRef.current?.activation === activation ? latestRef.current.cell : undefined;

        /** Formula drafts keep a custom-cell overlay on the same cell kind
         *  while typing (a Custom→Text flip would remount the overlay mid-key);
         *  the top-level `formulaExpression` marker is what the host reads. */
        const formulaOverlayCell = (draft: string) => {
          if (customField && cellValue?.kind === GridCellKind.Custom) {
            const data = (cellValue.data ?? {}) as Record<string, unknown>;
            return {
              ...cellValue,
              copyData: draft,
              formulaExpression: draft,
              data: { ...data, value: draft, displayValue: draft, formulaExpression: draft },
            };
          }
          return formulaCommitCell(draft);
        };
        const handleChange = (newVal: string, valueKind?: 'id') => {
          const next = {
            kind: GridCellKind.Text,
            data: newVal,
            displayData: newVal,
            allowOverlay: true,
            ...(valueKind ? { valueKind } : {}),
          };
          // The COMMITTED value is always the plain Text cell (the host grid
          // extracts `data`); a painted custom cell only keeps the overlay's
          // live temp value on the same kind while typing (customPicker /
          // customField) so it never remounts mid-edit.
          latestRef.current = { activation, cell: next };
          liveValRef.current = { activation, value: newVal };
          // A formula cell copied by the fill handle / read back from the grid
          // carries a `formulaExpression` marker for formula fills. A plain
          // text/numeric edit in this editor must NOT inherit that marker, or
          // numeric replacement would be interpreted as re-committing the old
          // formula.
          const baseCell = cellValue && typeof cellValue === 'object'
            ? (() => {
                const { formulaExpression: _drop, ...rest } = cellValue as Record<string, unknown>;
                const data = (rest.data ?? {}) as Record<string, unknown>;
                const { formulaExpression: _dropData, ...cleanData } = data;
                return { ...rest, data: cleanData } as typeof cellValue;
              })()
            : cellValue;
          if ((customPicker || customField) && baseCell?.kind === GridCellKind.Custom) {
            // Stay on the SAME custom cell kind while typing (see EditorBox).
            const data = (baseCell.data ?? {}) as Record<string, unknown>;
            onChange(customField
              ? { ...baseCell, copyData: newVal, data: { ...data, value: newVal, displayValue: newVal } }
              : { ...baseCell, copyData: newVal, data: { ...data, value: newVal } });
          } else {
            onChange(next);
          }
        };
        // Direct `@` on a formula cell seeds the formula editor with `@`: the
        // FormulaField selects the whole seed on open, which would park the
        // caret at 0 and hide the line-ref picker. Move the caret past the `@`
        // once the inline field takes focus so the picker opens immediately.
        useEffect(() => {
          if (cfg?.kind !== 'formula') return;
          const atSeed = formulaSeed === '@' && !!cfg.formula && !!cfg.lineRefs;
          const relativeOperatorSeed = relativeSeed !== undefined && formulaSeed === relativeSeed;
          if (!openedByKey || (!atSeed && !relativeOperatorSeed)) return;
          let cancelled = false;
          let tries = 0;
          const placeCaret = () => {
            if (cancelled) return;
            const active = document.activeElement as (HTMLInputElement | HTMLTextAreaElement) | null;
            const isFormulaInput = !!active && active.hasAttribute('data-formula-inline');
            if (!isFormulaInput) {
              if (tries++ < 30) requestAnimationFrame(placeCaret);
              return;
            }
            const end = active.value.length;
            active.setSelectionRange(end, end);
            document.dispatchEvent(new Event('selectionchange', { bubbles: true }));
          };
          placeCaret();
          return () => { cancelled = true; };
        }, [activation, cfg, formulaSeed, openedByKey]);
        useLayoutEffect(() => {
          if (isPicker) onChange(undefined as any);
          // The schedule-link overlay never commits its `@` trigger as text:
          // clear Glide's overlay temp value so click-away cancels silently.
          if (scheduleLinkOpen) {
            onChange(undefined as any);
            return;
          }
          // A custom action-field cell is not rewritten by Glide on
          // edit-on-type: commit the typed first key as the editing seed so an
          // outside click / Enter keeps it.
          if (customField && openedByKey && formulaSeed === undefined) handleChange(String(initialValue));
          // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [activation]);
        // A free-text SINGLE picker (Set, a new cast name) treats the key that
        // opened the cell as its value — typing one char and leaving keeps it.
        // Strict catalogues never do: their seed is only a search query.
        const seedIsValue = openedByKey
          && cfg !== null && cfg.kind === 'entity' && cfg.mode === 'single' && cfg.allowFreeText !== false;
        const seedCell = () => ({ kind: GridCellKind.Text, data: currentVal, displayData: currentVal, allowOverlay: true });
        const closeCell = () => committedCell() ?? (seedIsValue ? seedCell() : undefined);
        const handleClose = () => onFinishedEditing(closeCell());
        const handleTabClose = () => onFinishedEditing(closeCell(), [1, 0] as any);
        // Escape leaves the whole editing session: the dropdown closes itself
        // (useEscapeCapture) and calls this — Glide's cancel path (undefined,
        // no commit), so the cell editor box goes away with the panel.
        const handleEscape = () => onFinishedEditing(undefined, [0, 0] as any);

        if (cfg?.kind === 'formula' && scheduleLinkOpen && scheduleLinkConfig) {
          return (
            <ScheduleLinkField
              options={scheduleLinkConfig.options}
              currentOptionId={scheduleLinkConfig.currentOptionId}
              currentLabel={scheduleLinkConfig.currentLabel}
              currentQty={scheduleLinkConfig.currentQty}
              onSelect={choice => onFinishedEditing(scheduleLinkCommitCell(choice), [0, 0] as any)}
              onCancel={() => onFinishedEditing(undefined, [0, 0] as any)}
            />
          );
        }
        if (cfg?.kind === 'callTime') {
          const storedRes = cfg.resolveExpression(currentVal);
          return (
            <TimeField
              key={activation}
              autoFocus
              value={currentVal}
              onChange={() => {}}
              onDone={(raw, changed, movement) => {
                if (changed) handleChange(raw);
                if (movement === 'enter') onFinishedEditing(closeCell(), [0, 1] as any);
                else handleClose();
              }}
              onCancel={() => onFinishedEditing(undefined, [0, 0] as any)}
              resolvedTime={storedRes.status === 'clock' ? storedRes.time || '' : ''}
              resolvedDayOffset={storedRes.dayOffset}
              resolvedIssue={storedRes.issue}
              callRefs={cfg.callRefs}
              expressionContext={cfg.expressionContext}
              resolveExpression={cfg.resolveExpression}
              placeholder={cfg.placeholder}
              ariaLabel={cfg.ariaLabel}
              align={cfg.align === 'left' ? 'left' : 'center'}
              className="w-full"
              inlineOpenedByKey={openedByKey}
              inlineBaseDisplay={baseDisplay}
            />
          );
        }
        if (cfg === null || (cfg.kind === 'time' && !isTouch) || (cfg.kind === 'formula' && formulaSeed === undefined)) {
          // Glide's OWN TextCell editor, re-wrapped with the column's
          // alignment (item 223): the cell's `contentAlign` is canvas-draw-only
          // and the stock editor ignores it, so centered/right columns would
          // edit left-aligned. Same textarea + seed-selection contract as
          // Glide's default — only `textAlign` is added (and it still lands in
          // the grid's `#portal`). Time cells keep this on desktop; touch
          // opens the shared keypad below.
          const textAlign = cfg?.kind === 'time' ? cfg.align : align;
          return (
            <TextCellEntry
              style={textAlign ? { textAlign } : undefined}
              highlight={isHighlighted}
              autoFocus={cellValue?.readonly !== true}
              disabled={cellValue?.readonly === true}
              altNewline
              value={currentVal}
              validatedSelection={validatedSelection}
              onChange={e => {
                const text = e.target.value;
                if (cfg?.kind === 'formula' && text.startsWith('==')) {
                  const expression = text.slice(2);
                  setAbsoluteMode(true);
                  setFormulaSeed(expression);
                  onChange(expression ? formulaOverlayCell(markAbsoluteDraft(expression)) : undefined);
                } else if (cfg?.kind === 'formula' && text.startsWith('=')) {
                  const expression = text.slice(1);
                  setFormulaSeed(expression);
                  onChange(expression ? formulaOverlayCell(expression) : undefined);
                } else if (
                  cfg?.kind === 'formula'
                  && cfg.relativeBase !== undefined
                  && cfg.relativeDirectTrigger !== false
                  && cfg.formula === undefined
                  && /^[+\-*/×÷]$/.test(text)
                ) {
                  // Typing an operator in the already-open normal cell editor
                  // spawns the same Math adjustment editor as edit-on-type.
                  const operator = text === '*' ? '×' : text === '/' ? '÷' : text;
                  setRelativeMode(true);
                  setRelativeDraft(operator);
                  setFormulaSeed(operator);
                  onChange(formulaOverlayCell(operator));
                } else if (scheduleLinkConfig && text.includes('@')) {
                  // Typing/pasting `@` in the normal Qty editor switches to the
                  // schedule-link overlay instead of committing invalid text.
                  onChange(undefined as any);
                  setScheduleLinkForced(true);
                } else handleChange(text);
              }}
              // Commit from the editor's own latest value instead of letting
              // the overlay wrapper read its async tempValue state: a fast
              // Fill→Enter (or typing + Enter right after a repaint) could
              // otherwise close with the stale `undefined` and drop the edit.
              onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>) => {
                if (e.key !== 'Enter' || e.shiftKey) return;
                e.preventDefault();
                e.stopPropagation();
                const committed = resolveTextEnterCommit(committedCell(), { openedByKey, currentVal, storedValue });
                // Inline math resolves in place; stay on the cell. Other commits
                // keep Glide's stock Enter movement (one row down).
                const committedText = typeof committed === 'string'
                  ? committed
                  : String((committed as { data?: unknown } | undefined)?.data ?? currentVal ?? '');
                const stay = cfg?.kind === 'formula' && isInlineArithmeticText(committedText);
                window.setTimeout(() => onFinishedEditing(committed, [stay ? 0 : 0, stay ? 0 : 1] as any), 0);
              }}
            />
          );
        }
        if (cfg.kind === 'formula') {
          // The `=` trigger is consumed: a bare typed `=` seeds an empty
          // expression (not "="). Opening an existing formula cell (Enter /
          // double-click) seeds the stored expression for inspection/editing.
          const seedFormula = formulaSeed ?? '';
          const relativeOperator = relativeMode ? relativeOperatorAt(relativeDraft ?? seedFormula) : null;
          return (
            <FormulaField
              value={seedFormula}
              onCommit={() => {}}
              entries={cfg.entries}
              ariaLabel={cfg.ariaLabel}
              placeholder={absoluteMode ? 'New value or expression…' : cfg.placeholder}
              lineRefs={cfg.lineRefs}
              units={cfg.units}
              inline={{
                portal,
                onCommit: (next, { changed, movement }) => {
                  if (!changed && (!next || next === cfg.formula)) {
                    onFinishedEditing(undefined, movement as any);
                    return;
                  }
                  onFinishedEditing(formulaCommitCell(absoluteMode ? markAbsoluteDraft(next) : relativeMode ? markRelativeDraft(next) : next), movement as any);
                },
                onCancel: () => onFinishedEditing(undefined, [0, 0] as any),
                onEntryTrigger: () => setFormulaSeed(''),
              }}
              preview={cfg.preview ? (absoluteMode ? (draft: string) => cfg.preview!(markAbsoluteDraft(draft)) : relativeMode ? (draft: string) => cfg.preview!(markRelativeDraft(draft)) : cfg.preview) : undefined}
              relativeOperator={absoluteMode ? null : relativeOperator}
              absoluteMathMode={absoluteMode}
              canToggleRelativeMode={cfg.relativeBase !== undefined && !absoluteMode}
              onAbsoluteModeShortcut={cfg.absoluteMathBase !== undefined ? () => setAbsoluteMode(true) : undefined}
              onAbsoluteModeExit={() => setAbsoluteMode(false)}
              relativeBaseLabel={cfg.relativeBaseLabel}
              onFormulaPreviewChange={cfg.onFormulaPreviewChange}
              onDraftChange={(draft) => {
                setRelativeDraft(draft);
                if (cfg.relativeBase !== undefined) {
                  if (relativeMode) {
                    if (!relativeOperatorAt(draft)) setRelativeMode(false);
                  } else if (relativeOperatorAt(draft) && (draft.trim().length === 1 || (formulaSeed ?? '').trim() === '')) {
                    setRelativeMode(true);
                  }
                }
                // Keep Glide's overlay temp value in sync so a click-away
                // commits once through onCellsEdited (unchanged -> cancel).
                const baseline = formulaSeed ?? '';
                onChange(draft === baseline ? undefined as any : formulaOverlayCell(draft));
              }}
            />
          );
        }
        if (cfg.kind === 'enum') {
          // `initialValue` is the character that OPENED the overlay (Glide
          // handles that first key itself — no input event ever fires), so the
          // picker must take it as its search query or the first letter is
          // silently lost and the list opens on its first row. `selectAllOnOpen`
          // false keeps that character out of the next keystroke's way.
          return <AutocompleteDropdown value={currentVal} initialQuery={initialValue} selectAllOnOpen={selectOnOpen} onChange={handleChange} onExit={handleClose} onTabExit={handleTabClose} onEscape={handleEscape} options={cfg.options} showAll portalTarget={portal} defaultOpen autoFocus placeholder={cfg.placeholder} autoGrow />;
        }
        if (cfg.kind === 'text') {
          // Plain text editor (Glide's own is unavailable to custom editors):
          // Enter/Tab/Escape are handled by the clip region around us. Focus +
          // select ONCE on mount — a re-rendering ref callback would re-select
          // on every keystroke and eat the typed chars.
          const inputRef = useRef<HTMLInputElement>(null);
          /** Live uppercase rewrites the controlled value; the browser then
           *  parks the caret at the end. Remember where the user was and put
           *  it back after the re-render (mid-name edits stay put). */
          const caretRef = useRef<number | null>(null);
          const apply = (raw: string, caret: number | null) => {
            caretRef.current = caret;
            handleChange(cfg.uppercase ? raw.toUpperCase() : raw);
          };
          // The typed key that OPENED the cell is seeded raw ('m'); render and
          // commit it in the column's case so a one-key edit doesn't look (or
          // save) lowercase until the next keystroke.
          const textValue = cfg.uppercase ? currentVal.toUpperCase() : currentVal;
          useLayoutEffect(() => {
            const el = inputRef.current;
            const pos = caretRef.current;
            if (!el || pos == null) return;
            caretRef.current = null;
            el.setSelectionRange(pos, pos);
          });
          useEffect(() => {
            const el = inputRef.current;
            if (!el) return;
            el.focus();
            if (selectAllOnOpen) el.select();
            else el.setSelectionRange(el.value.length, el.value.length);
            // eslint-disable-next-line react-hooks/exhaustive-deps
          }, [activation]);
          return (
            <input
              ref={inputRef}
              className="gdg-input"
              value={textValue}
              style={cfg.align ? { textAlign: cfg.align } : undefined}
              onChange={e => apply(e.target.value, e.target.selectionStart)}
              // Enter commits like the entity dropdown (no row movement): the
              // grid canvas keeps focus so arrows keep navigating. Letting the
              // clip region handle it moved the selection and parked focus on
              // the a11y cell, killing keyboard navigation.
              onKeyDown={e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  e.stopPropagation();
                  // The typed key that OPENED a text cell never fires an input
                  // event, so the seed IS the value (range fill relies on it).
                  const value = committedCell() ?? { ...seedCell(), data: textValue, displayData: textValue };
                  window.setTimeout(() => onFinishedEditing(value), 0);
                }
              }}
              // Glide's canvas/a11y focus churn can pull focus off the editor
              // right after it opens (seen on the trailing add row) — take it
              // back while the editor is still mounted. If the user clicked
              // elsewhere the editor unmounts first, so this never fights a
              // deliberate outside interaction.
              onBlur={() => {
                const reclaim = () => {
                  const el = inputRef.current;
                  if (!el || !document.contains(el) || document.activeElement === el) return;
                  const active = document.activeElement as HTMLElement | null;
                  if (active && (active.matches('td[role="gridcell"], canvas') || active === document.body)) el.focus();
                };
                requestAnimationFrame(reclaim);
                window.setTimeout(reclaim, 80);
              }}
              placeholder={cfg.placeholder}
            />
          );
        }
        if (cfg.kind === 'time') {
          // Touch (desktop returned above): open the shared time keypad on the
          // cell. Commit closes the Glide edit through the normal path.
          return (
            <TimeKeypad
              key={activation}
              value={currentVal}
              onCommit={v => { handleChange(v); handleClose(); }}
              onCancel={handleEscape}
              portalTarget={portal}
            />
          );
        }
        const pickerValueKind = (cfg.resolveBy ?? (cfg.displayMode === 'id' ? 'id' : 'name')) === 'id' ? 'id' as const : undefined;
        return <EntityDropdown panelWidth={cfg.panelWidth} value={openedByKey ? currentVal : (cfg.seedValue ?? currentVal)} initialQuery={initialValue} resolveEditing={cfg.resolveEditing} resolveBy={cfg.resolveBy} allowFreeText={cfg.allowFreeText} editRecord={cfg.editRecord} onEditPendingChange={cfg.onEditPendingChange} onChange={newVal => handleChange(newVal, pickerValueKind)} onExit={handleClose} onTabExit={handleTabClose} onEscape={handleEscape} items={cfg.items} mode={cfg.mode} displayMode={cfg.displayMode} skipComma={skipLeadingComma} selectAllOnOpen={selectOnOpen} portalTarget={portal} defaultOpen autoFocus placeholder={cfg.placeholder} uppercase={cfg.uppercase} keepAlphabetical={cfg.keepAlphabetical} sortItems={cfg.sortItems} searchFields={cfg.searchFields} renderItem={cfg.renderItem} anchoredKeys={cfg.anchoredKeys} onCreateItem={cfg.onCreateItem} browse={cfg.browse} autoGrow style={align && align !== 'left' ? { textAlign: align } : undefined} />;
      };
      components.set(colKey, Editor);
    }
    return { Editor, box };
  };

  return (cellData: any & { location?: Item }): any => {
    const opts = getOpts();
    if (!opts) return undefined;
    const { readOnlyRef, columns, getValue, editors, getEditor, portalRef } = opts;
    const columnOffset = opts.columnOffset ?? 1;
    if (readOnlyRef.current) return undefined;
    const loc = cellData.location;
    // Text cells use the configured editor; the kit's painted picker cell is
    // the CLOSED face of the same picker (the chevron lane opens this overlay),
    // and a kit action-field cell edits its text value the same way.
    const isKitPicker = cellData.kind === GridCellKind.Custom
      && (cellData.data as { kind?: string } | undefined)?.kind === 'kit-picker';
    const isActionField = isKitActionFieldCell(cellData);
    const isMultiActionField = isMultiActionFieldCell(cellData);
    const isEditableField = isActionField || isMultiActionField;
    if (!loc || (cellData.kind !== GridCellKind.Text && !isKitPicker && !isEditableField)) return undefined;
    const [col, row] = loc;
    const dataCol = col - columnOffset;
    const colDef = columns[dataCol];
    if (!colDef) return undefined;
    const colKey = colDef.key;
    let editorCfg = getEditor?.(row, colKey) ?? editors?.[colKey];
    // A configured text editor inherits its column's alignment unless it
    // overrides it.
    if (editorCfg?.kind === 'text' && editorCfg.align === undefined && colDef.align) {
      editorCfg = { ...editorCfg, align: colDef.align };
    }
    // Centered/right text columns with no configured editor get the stock
    // Glide entry re-styled (`cfg: null`): its default editor ignores the
    // cell's `contentAlign`, so the overlay text would sit left while the
    // committed value renders aligned (item 223).
    const alignedStock = !editorCfg && (colDef.align === 'center' || colDef.align === 'right');
    if (!editorCfg && !alignedStock && !isEditableField) return undefined;

    const seed = isKitPicker
      ? String((cellData.data as { seedValue?: string; value?: string }).seedValue
        ?? (cellData.data as { value?: string }).value ?? '')
      : isEditableField
        ? String((cellData.data as { value?: string }).value ?? '')
        : undefined;
    const cellText = seed ?? String(cellData.data ?? '');
    // An id-keyed picker seeds the hidden stored value while the canvas paints
    // a name — use that same key space as the close/edit-on-type baseline.
    const storedVal = editorCfg?.kind === 'entity' && editorCfg.seedValue !== undefined
      ? String(editorCfg.seedValue)
      : String(getValue(row, colKey) ?? '');
    const skipComma = storedVal !== cellText;
    const selectAllOnOpen = !skipComma;
    const { Editor, box } = editorFor(colKey);
    box.current = { cfg: editorCfg ?? null, row, colKey, align: colDef.align, activation: ++activationCounter, skipComma, selectAllOnOpen, portal: portalRef.current, seed, customPicker: isKitPicker, customField: isEditableField, storedValue: storedVal, baseDisplay: isEditableField ? String((cellData.data as { displayValue?: string }).displayValue ?? '') : undefined };
    // Plain text (and time, whose desktop arm IS the stock text entry) keeps
    // Glide's default overlay chrome (padding); entity/enum editors use the
    // SAME padded box (roadmap 347) so the popout text sits exactly where the
    // cell's canvas text does — never a `disablePadding` full-bleed editor that
    // drifts a few pixels off the cell's margins/sizing.
    if (!editorCfg || editorCfg.kind === 'text' || editorCfg.kind === 'time' || editorCfg.kind === 'callTime' || editorCfg.kind === 'formula') return { editor: Editor };
    return { editor: Editor, styleOverride: { overflow: 'visible' } };
  };
}

/**
 * Escape while a Glide cell editor is open cancels JUST the edit. A modal's
 * Escape listener (Radix, document capture) would close the enclosing dialog
 * before Glide's own overlay handler sees the key — so this window-capture
 * interceptor marks the event `preventDefault`ed while an editor is open
 * (Radix skips dismissal for handled events) and lets it continue to the
 * overlay, where Glide's native Escape path cancels the edit without
 * committing. With no editor open it stays silent and Esc behaves as before.
 *
 * Registered at grid mount, so it runs before the dropdowns' own
 * window-capture interceptors (mounted with the overlay) — entity dropdowns
 * still close themselves via their `onEscape`.
 * Spread the returned handlers onto the grid's DataEditor.
 */
export function useGlideEscapeCancel(): {
  onCellActivated: () => void;
  onFinishedEditing: () => void;
} {
  const currentDocument = useCurrentDocument();
  const openRef = useRef(false);
  useEffect(() => {
    const doc = currentDocument ?? document;
    const win = doc.defaultView;
    if (!win) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !openRef.current) return;
      // A picker-launched definition editor is a real modal above the cell:
      // Escape belongs to that topmost modal, not the underlying cell edit.
      const inModal = (node: EventTarget | null) => {
        const el = node as Element | null;
        return !!el && typeof el.closest === 'function'
          && !!el.closest('[data-modal-stack], [role="dialog"], .ui-modal-overlay');
      };
      if (inModal(e.target) || inModal(doc.activeElement)) return;
      e.preventDefault();
    };
    win.addEventListener('keydown', onKey, { capture: true });
    return () => win.removeEventListener('keydown', onKey, { capture: true });
  }, [currentDocument]);
  return {
    onCellActivated: () => { openRef.current = true; },
    onFinishedEditing: () => { openRef.current = false; },
  };
}
