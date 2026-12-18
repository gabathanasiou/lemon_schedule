import React from 'react';
import { RichTextEditor as KitRichTextEditor, RICH_TEXT_STATE_IDLE } from '@gabriel/ui-kit';
import type { RichTextEditorHandle, RichTextState, TokenItem } from '@gabriel/ui-kit';
import {
  ReportFieldDef, searchReportFields, fieldChipColor, parseToken, parseLookupKey, LookupTokenItem,
  lookupIdentityField, composeLookupKey, composeLookupPathKey, referenceOffer, lookupReferenceLabel,
  CHILD_NAVIGATION_ENABLED, TOKEN_RE,
  parseCellRefKey, cellRefChipMeta, cellRefAttributeItems, type CellRefEditorInfo,
} from '../../lib/reportFields';
import type { ReportCtx } from '../../lib/reportData';
import { parseSummaryToken } from '../../lib/reportSummary';
import { summaryChipLabel } from './ReportSummaryPicker';
import { markReportTokenLinks } from './reportTokenEditor';
import { useCompoundTokenNavigation } from './useCompoundTokenNavigation';
import { useReportAttributeMenu } from './useReportAttributeMenu';

// App adapter: wires the kit's generic rich-text editor to the report field
// vocabulary — `{{field}}` tokens resolve to report attributes (label + group
// color) and the `@` autocomplete searches report fields. Item lookup tokens
// (`lookup.<collection>.<field>.<key>`) render with a fixed reference color.
// The two-stage picker (item 121) lives here: `@` lists ITEMS ONLY (each entry
// in `lookupTokens` is one item keyed by its collection's identity field) and
// the kit's `.` trigger asks this adapter for that item's attributes, inserting
// the picked field as a SECOND chip (`nested` — the linked attribute bubble).
//
// Chip selection changes are forwarded to the consumer (`onSelectionChange`) —
// the block properties panel shows the item-formatting controls while a chip
// is selected, patching it via the kit's replaceToken handle.

const LOOKUP_COLOR = { text: '#7c3aed', bg: 'rgba(124, 58, 237, 0.12)' };
/** Cellref chips (roadmap 190) — teal, distinct from item references. */
const CELLREF_COLOR = { text: '#0f766e', bg: 'rgba(13, 148, 136, 0.12)' };
const CELLREF_ERROR_COLOR = { text: '#b91c1c', bg: 'rgba(220, 38, 38, 0.12)' };
/** Summary chips (RM-361 Wave 6) — amber, distinct from refs/cellrefs. */
const SUMMARY_COLOR = { text: '#b45309', bg: 'rgba(217, 119, 6, 0.12)' };

/** Reference caps for the `@` autocomplete: a bare `@` must never dump every
 *  scene/element of a large project into the popup. Each collection (elements
 *  per category) keeps its first matches; the total is capped too. Query
 *  narrowing happens BEFORE the caps, so a typed search reaches any item. */
const MAX_REFERENCE_RESULTS = 50;
const MAX_PER_REFERENCE_GROUP = 8;

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** Scope-filtered attributes for the `@` token autocomplete. */
  fields?: ReportFieldDef[];
  /** Full registry — resolves lookup chip labels and the `.` attribute stage
   *  (the `fields` prop stays scope-filtered for the `@` field list). */
  allFields?: ReportFieldDef[];
  /** Stage-1 item references ("Bob", "Day 3 (…)", "23 · DINER") for `@`. */
  lookupTokens?: LookupTokenItem[];
  /** Report context (roadmap 196): resolves live labels for chained reference
   *  chips and the child steps they navigate to. Optional — keys present in
   *  `lookupTokens` still label without it. */
  ctx?: ReportCtx;
  /** Free-table cell editing (roadmap 190): labels `cellref.…` chips from the
   *  target cell and feeds the `.` stage the target item's attributes. */
  cellRef?: CellRefEditorInfo;
  /** Fired whenever the caret/selection moves or formatting changes. */
  onStateChange?: (state: RichTextState) => void;
  /** Fired when the selected chip changes: key + doc pos, or null on deselect. */
  onSelectionChange?: (sel: { key: string; pos: number } | null) => void;
  /** Hovering a token chip reports its key (null when the pointer leaves a
   *  chip) — free tables use it to outline a cellref's target. */
  onTokenHover?: (key: string | null) => void;
}

const toToken = (f: ReportFieldDef): TokenItem => {
  const c = fieldChipColor(f.group);
  return { key: f.key, label: f.label, color: c, group: f.group };
};

const RichTextEditor = React.forwardRef<RichTextEditorHandle, RichTextEditorProps>(({ fields, allFields, lookupTokens, cellRef, ctx, onSelectionChange, onTokenHover, ...rest }, ref) => {
  const fieldsRef = React.useRef(fields);
  fieldsRef.current = fields;
  const allFieldsRef = React.useRef(allFields);
  allFieldsRef.current = allFields;
  const lookupsRef = React.useRef(lookupTokens);
  lookupsRef.current = lookupTokens;
  const ctxRef = React.useRef(ctx);
  ctxRef.current = ctx;
  const cellRefRef = React.useRef(cellRef);
  cellRefRef.current = cellRef;
  const editorRef = React.useRef<RichTextEditorHandle | null>(null);
  const wrapperRef = React.useRef<HTMLDivElement>(null);
  useCompoundTokenNavigation(wrapperRef);

  React.useLayoutEffect(() => {
    const root = wrapperRef.current;
    if (!root) return;
    // React node views can mount after the editor transaction.
    const observer = new MutationObserver(() => markReportTokenLinks(root));
    observer.observe(root, { childList: true, subtree: true });
    markReportTokenLinks(root);
    return () => observer.disconnect();
  }, []);

  /** The kit renders a chip's label + color once. When external data changes
   *  what a cellref resolves to (the target was edited in another cell), the
   *  NodeView would keep the stale label/style until a remount — re-apply both
   *  after every render (`#VALUE!`/`#REF!` turn the chip red live). */
  React.useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;
    const chips = Array.from(wrapper.querySelectorAll('[data-type="token"]'));
    if (chips.length === 0) return;
    const keys = [...(rest.value || '').matchAll(TOKEN_RE)].map(m => m[1]);
    chips.forEach((chip, i) => {
      const key = keys[i];
      if (!key) return;
      const meta = resolveTokenMeta(key);
      if (!meta) return;
      const chipEl = chip as HTMLElement;
      if (chipEl.dataset.chipColor !== meta.color.text) {
        chipEl.dataset.chipColor = meta.color.text;
        chipEl.style.background = meta.color.text;
      }
      const labelEl = (chip.querySelector('.rt-token-nested') ?? chip) as HTMLElement;
      if (labelEl.textContent !== meta.label) labelEl.textContent = meta.label;
    });
  });

  /** The kit's chip DOM carries no key attribute — map the hovered chip's
   *  DOCUMENT ORDER to the token list parsed from `value` (the same order). */
  const hoveredTokenKey = (target: EventTarget | null): string | null => {
    const chip = (target as HTMLElement | null)?.closest?.('[data-type="token"]');
    if (!chip || !wrapperRef.current) return null;
    const chips = Array.from(wrapperRef.current.querySelectorAll('[data-type="token"]'));
    const idx = chips.indexOf(chip as HTMLElement);
    if (idx < 0) return null;
    const keys = [...(rest.value || '').matchAll(TOKEN_RE)].map(m => m[1]);
    return keys[idx] ?? null;
  };

  const resolveTokenMeta = (key: string) => {
    const summary = parseSummaryToken(key);
    if (summary) {
      return { label: summaryChipLabel(summary, allFieldsRef.current || fieldsRef.current), color: SUMMARY_COLOR };
    }
    const cref = parseCellRefKey(key);
    if (cref) {
      const info = cellRefRef.current;
      if (!info) return { label: '#REF!', color: CELLREF_ERROR_COLOR };
      const meta = cellRefChipMeta(info, key);
      if (!meta) return null;
      return { label: meta.label, color: meta.error ? CELLREF_ERROR_COLOR : CELLREF_COLOR, nested: meta.nested };
    }
    const lookup = parseLookupKey(key);
    if (lookup) {
      if (lookup.field === lookupIdentityField(lookup.collection)) {
        // Static @ list first; chained reference chips (roadmap 196) aren't in
        // it, so resolve their label live from the path's final item.
        const hit = lookupsRef.current?.find(t => t.key === key);
        const live = hit?.label || (ctxRef.current ? lookupReferenceLabel(ctxRef.current, allFieldsRef.current || fieldsRef.current || [], key) : '');
        return { label: live || key, color: LOOKUP_COLOR };
      }
      // An attached attribute is its own chip — a nested bubble.
      const f = (allFieldsRef.current || fieldsRef.current)?.find(f => f.key === lookup.field);
      return { label: f?.label || lookup.field, color: LOOKUP_COLOR, nested: true };
    }
    const { field } = parseToken(key);
    const customized = key.includes('|');
    const f = fieldsRef.current?.find(f => f.key === field);
    if (!f) return null;
    const c = fieldChipColor(f.group);
    return { label: customized ? `${f.label} *` : f.label, color: c };
  };

  /** Stage 2 after a reference chip: the target's attributes (each key is the
   *  full lookup key the kit inserts as a SECOND chip) plus navigable child
   *  steps (roadmap 196) — First/Last and specific children, which insert a
   *  chained reference chip that anchors the following `.` stage. Attribute
   *  chips themselves don't drill further (the dot does nothing). */
  const attributeItems = (chipKey: string, q: string): TokenItem[] => {
    const cref = parseCellRefKey(chipKey);
    if (cref) {
      const info = cellRefRef.current;
      if (!info) return [];
      return cellRefAttributeItems(info, chipKey, q, allFieldsRef.current || fieldsRef.current || [])
        .map(i => ({ key: i.key, label: i.label, color: CELLREF_COLOR, group: i.group }));
    }
    const lookup = parseLookupKey(chipKey);
    if (!lookup || lookup.field !== lookupIdentityField(lookup.collection)) return [];
    const ctxNow = ctxRef.current;
    if (!ctxNow) return [];
    const all = allFieldsRef.current || fieldsRef.current || [];
    const offer = referenceOffer(all, ctxNow, lookup, q);
    const itemLabel = lookupsRef.current?.find(t => t.key === chipKey)?.label
      || lookupReferenceLabel(ctxNow, all, chipKey) || '';
    const attrKey = (field: string) => lookup.path
      ? composeLookupPathKey(lookup.collection, field, lookup.path)
      : composeLookupKey(lookup.collection, field, lookup.itemKey);
    const items: TokenItem[] = offer.attributes.map(f => ({ key: attrKey(f.key), label: f.label, color: LOOKUP_COLOR, group: itemLabel }));
    // Child navigation (roadmap 196) is locked for now (roadmap 215) — the
    // offer machinery stays live; only the picker hides the steps.
    if (!CHILD_NAVIGATION_ENABLED) return items;
    for (const child of offer.children) {
      items.push({
        key: composeLookupPathKey(child.collection, lookupIdentityField(child.collection), child.path),
        label: child.label,
        color: LOOKUP_COLOR,
        group: child.group,
      });
    }
    return items;
  };

  const menu = useReportAttributeMenu(wrapperRef, attributeItems);
  return (
    <div
      ref={wrapperRef}
      onKeyDownCapture={menu.onKeyDown}
      onMouseOver={onTokenHover ? e => onTokenHover(hoveredTokenKey(e.target)) : undefined}
      onMouseLeave={onTokenHover ? () => onTokenHover(null) : undefined}
    >
      <KitRichTextEditor
        ref={node => {
          editorRef.current = node;
          if (typeof ref === 'function') ref(node);
          else if (ref) ref.current = node;
        }}
        {...rest}
        resolveToken={resolveTokenMeta}
        suggestionItems={q => {
          const query = q.trim().toLowerCase();
          const fieldTokens = searchReportFields(fieldsRef.current, q).map(toToken);
          const perGroup = new Map<string, number>();
          const references: TokenItem[] = [];
          for (const t of lookupsRef.current || []) {
            if (references.length >= MAX_REFERENCE_RESULTS) break;
            const hint = t.hint || '';
            if (query && !t.label.toLowerCase().includes(query) && !t.key.toLowerCase().includes(query) && !hint.toLowerCase().includes(query)) continue;
            // Cap per COLLECTION (elements split by category) — hints repeat and
            // can be empty, so they must never drive the cap.
            const capKey = t.category ? `${t.collection}:${t.category}` : t.collection;
            const n = perGroup.get(capKey) ?? 0;
            if (n >= MAX_PER_REFERENCE_GROUP) continue;
            perGroup.set(capKey, n + 1);
            references.push({ key: t.key, label: t.label, color: LOOKUP_COLOR, group: t.hint });
          }
          return [...fieldTokens, ...references];
        }}
        attributeItems={attributeItems}
        onSelectionChange={onSelectionChange}
      />
      {menu.panel}
    </div>
  );
});

RichTextEditor.displayName = 'RichTextEditor';

export default RichTextEditor;
export { RICH_TEXT_STATE_IDLE };
export type { RichTextEditorHandle, RichTextState };
