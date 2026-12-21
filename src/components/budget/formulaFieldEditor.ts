import type {
  FormulaReferenceDecoration, FormulaSuggestion, FormulaSuggestionGroup, FormulaSuggestionResult,
} from '@gabriel/ui-kit';
import {
  canonicalLineRefProperty,
  formulaSerializeExpression,
  type FormulaSerializeResult, type LineRefProperty,
} from '../../lib/budget/formula';
import {
  formatFormulaNumber, type FormulaFieldKey, type FormulaPreview,
} from '../../lib/budget/formulaEntry';
import {
  formulaBookKindLabel, searchFormulaBook, type FormulaBookEntry, type FormulaBookKind,
} from '../../lib/budget/formulaBook';
import {
  formulaLinePropertyQueryAt, formulaLinePropertySuggestions, formulaLineQueryAt,
  formulaLineRefAccountGroups, formulaLineRefBaseBindings, formulaLineRefBaseToken,
  formulaLineRefEntryMeta, formulaLineRefSuggestions, resolveTypedFormulaLineRefs,
  serializeFormulaLineDisplay, type FormulaLineRefsContext,
  type TypedFormulaLineRefResult,
} from '../../lib/budget/formulaLinePicker';

/** Editor-only helpers for `FormulaField`: column-matched property defaults,
 *  mapping canonical reference colours onto display-draft token ranges, and
 *  the pure adapter model (serialization, preview, suggestion provider,
 *  decoration ranges, entry insertion planning) consumed by the kit
 *  `FormulaInput` shell. No React or DOM here. */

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

/** Split display text around highlight segments for a plain text mirror. */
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

/** Kit decoration ranges for the reference mirror (the kit owns the mirror). */
export function formulaFieldDecorations(
  draft: string,
  baseOwners: Readonly<Record<string, string>>,
  highlights: readonly FormulaReferenceColor[],
): FormulaReferenceDecoration[] {
  return formulaDisplayHighlightSegments(draft, baseOwners, highlights).map(segment => ({
    start: segment.start,
    end: segment.end,
    id: segment.lineId,
    color: segment.color,
    backgroundColor: segment.backgroundColor,
  }));
}

/** Base token → line id map for the field: derived from complete property
 *  bindings, plus the pending stage-1 line choice and known canonical ids. */
export function formulaFieldBaseOwners(
  bindings: Readonly<Record<string, string>>,
  pendingBase: { base: string; lineId: string } | null,
  knownLineIds: ReadonlySet<string> | Iterable<string>,
): Record<string, string> {
  const map = formulaLineRefBaseBindings(bindings);
  if (pendingBase && !(pendingBase.base in map)) map[pendingBase.base] = pendingBase.lineId;
  for (const id of knownLineIds) {
    const base = `@${id}`;
    if (!(base in map)) map[base] = id;
  }
  return map;
}

export function sameFormulaBindings(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every(key => a[key] === b[key]);
}

/** True when the caret sits inside a unit argument (HOURS(unit) or
 *  CONVERT(qty, from, to)) — the only positions where a bare unit name is a
 *  valid formula token. Anywhere else a time unit must be wrapped in HOURS(). */
export function caretInsideUnitArgument(text: string): boolean {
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

/** Kit-shaped identifier fragment at the caret (`{start,end,text}`). */
export function formulaFragmentAtCaret(
  text: string,
  caret: number,
): { start: number; end: number; text: string } {
  const source = String(text ?? '');
  const pos = Math.max(0, Math.min(Number.isFinite(caret) ? Math.trunc(caret) : source.length, source.length));
  const before = source.slice(0, pos);
  const match = /[A-Za-z_][A-Za-z0-9_]*$/.exec(before);
  if (!match) return { start: pos, end: pos, text: '' };
  const start = pos - match[0].length;
  return { start, end: pos, text: match[0] };
}

export interface FormulaFieldSerializationOptions {
  lineRefsActive: boolean;
  lineRefs?: FormulaLineRefsContext;
  lineRefLabels?: FormulaLineRefsContext['labels'];
  knownLineIds: ReadonlySet<string>;
  bindings: Readonly<Record<string, string>>;
  pendingBase: { base: string; lineId: string } | null;
  unitsActive: boolean;
}

export interface FormulaFieldSerialization {
  /** Typed-reference resolution with trailing tokens included (valid commit). */
  typedResolution: TypedFormulaLineRefResult | null;
  serialization: FormulaSerializeResult;
  serializedExpression: string | null;
  serializationError: string | null;
  /** Canonical stored draft, falling back to the committed value while invalid. */
  canonicalDraft: string;
  /** Short preview headline for serialization failures (#REF!/Choose …). */
  errorResult: string | null;
}

/** Serialize a display draft to canonical storage exactly like the field's
 *  preview/commit path (typed trailing `@Label.Property` refs included). */
export function serializeFormulaFieldDraft(
  draft: string,
  valueTrim: string,
  options: FormulaFieldSerializationOptions,
): FormulaFieldSerialization {
  const { lineRefsActive, lineRefs, lineRefLabels, knownLineIds, bindings, pendingBase, unitsActive } = options;
  const typedResolution = lineRefsActive && lineRefs
    ? resolveTypedFormulaLineRefs(draft, bindings, lineRefs.targets, lineRefLabels ?? {}, {
      includeTrailing: true,
    })
    : null;
  const serialization: FormulaSerializeResult = lineRefsActive
    ? serializeFormulaLineDisplay(
      typedResolution?.display ?? draft,
      typedResolution?.bindings ?? bindings,
      knownLineIds,
      { pendingBaseBinding: pendingBase },
    )
    : unitsActive
      ? formulaSerializeExpression(draft, bindings)
      : { ok: true, expression: draft };
  const serializedExpression = 'expression' in serialization ? serialization.expression : null;
  const serializationError = ('error' in serialization ? serialization.error : null)
    ?? (serializedExpression === null ? 'Choose a line from suggestions.' : null);
  const canonicalDraft = serializedExpression !== null ? serializedExpression : valueTrim;
  const errorResult = serializationError === null
    ? null
    : serializationError.startsWith('Unknown line property') || /Unknown or edited line reference/i.test(serializationError)
      ? '#REF!'
      : serializationError.startsWith('Choose a property')
        ? 'Choose a property'
        : 'Choose a line';
  return { typedResolution, serialization, serializedExpression, serializationError, canonicalDraft, errorResult };
}

/** Kit preview payload for a draft: serialization failures take precedence;
 *  relative-mode detail is hidden (the equation ghost carries the left side)
 *  and the host equation field is stripped (the kit popover shows result). */
export function buildFormulaFieldPreview(
  serialization: FormulaFieldSerialization,
  hostPreview: ((canonicalDraft: string) => FormulaPreview | null) | undefined,
  relativeOperator: boolean | string | null | undefined,
): FormulaPreview | null {
  const hideDetail = Boolean(relativeOperator);
  if (serialization.serializationError !== null) {
    return {
      result: serialization.errorResult ?? 'Choose a line',
      error: serialization.serializationError,
    };
  }
  if (!hostPreview) return null;
  const result = hostPreview(serialization.canonicalDraft);
  if (!result) return null;
  return {
    result: result.result,
    ...(result.error !== undefined ? { error: result.error } : {}),
    ...(result.detail !== undefined && !hideDetail ? { detail: result.detail } : {}),
  };
}

// ---------------------------------------------------------------------------
// Entry/book insertion planning
// ---------------------------------------------------------------------------

export type FormulaEntryInsertPlan =
  | {
    ok: true;
    kind: 'line';
    lineId: string;
    base: string;
    insert: string;
    replaceRange?: { start: number; end: number };
  }
  | { ok: true; kind: 'entry'; insert: string }
  | { ok: false };

/** Plan a formula-book entry insertion (stage-1 line token, HOURS(unit)
 *  wrapping and eligibility, or the entry's own insert text). */
export function planFormulaEntryInsert(
  entry: FormulaBookEntry,
  draft: string,
  caret: number,
  options: {
    lineRefsActive: boolean;
    lineRefs?: FormulaLineRefsContext;
    lineRefLabels?: FormulaLineRefsContext['labels'];
    bindings: Readonly<Record<string, string>>;
  },
): FormulaEntryInsertPlan {
  if (entry.kind === 'line' && entry.lineId && options.lineRefsActive && options.lineRefs) {
    const baseToken = formulaLineRefBaseToken(
      entry.lineId, options.lineRefs.targets, options.lineRefLabels ?? {}, options.bindings,
    );
    const activeLineRange = formulaLineQueryAt(draft, caret);
    return {
      ok: true,
      kind: 'line',
      lineId: entry.lineId,
      base: baseToken,
      insert: `${baseToken}.`,
      ...(activeLineRange ? { replaceRange: { start: activeLineRange.start, end: activeLineRange.end } } : {}),
    };
  }
  if (entry.kind === 'unit') {
    if (entry.unitType !== 'time' || entry.unitHoursValid !== true) return { ok: false };
    const before = draft.slice(0, Math.max(0, Math.min(caret, draft.length)));
    const insert = !caretInsideUnitArgument(before) ? `HOURS(${entry.label})` : entry.insert;
    return { ok: true, kind: 'entry', insert };
  }
  return { ok: true, kind: 'entry', insert: entry.insert };
}

// ---------------------------------------------------------------------------
// Suggestion provider (kit FormulaInput result shape)
// ---------------------------------------------------------------------------

const MENU_GROUP_ORDER: FormulaBookKind[] = ['system', 'project', 'context', 'line', 'function'];
const LINE_ACTION_ID = 'line-action:qty';
const LINE_AT_ACTION_ID = 'line-action:at';

const LINE_ACTION_ITEMS: Array<Omit<FormulaSuggestion, 'insert' | 'payload'>> = [
  {
    id: LINE_AT_ACTION_ID,
    label: '@ Reference a line…',
    detail: 'Another line’s Qty',
    group: 'line',
    kind: 'line-action',
  },
  {
    id: LINE_ACTION_ID,
    label: 'Another line’s Qty…',
    detail: 'Pick a line',
    group: 'line',
    kind: 'line-action',
  },
];

export interface FormulaFieldSuggestionConfig {
  entries: readonly FormulaBookEntry[];
  lineRefsActive: boolean;
  lineRefs?: FormulaLineRefsContext;
  labels?: FormulaLineRefsContext['labels'];
  bindings: Readonly<Record<string, string>>;
  baseOwners: Readonly<Record<string, string>>;
  columnProperty: LineRefProperty | null;
  absoluteMathMode?: boolean;
}

export interface FormulaFieldSuggestionInput {
  draft: string;
  caret: number;
  /** Identifier fragment text at the caret (kit context `fragment.text`). */
  fragmentText: string;
}

interface InternalMenuModel {
  key: string;
  query: string;
  queryEmpty: boolean;
  items: FormulaSuggestion[];
  groups: FormulaSuggestionGroup[];
  propertyMenu: boolean;
  lineMode: boolean;
}

function menuPanelWidth(model: InternalMenuModel): string {
  let contentWidth = 0;
  for (const group of model.groups) {
    const countWidth = group.count !== undefined ? String(group.count).length * 6.5 : 0;
    contentWidth = Math.max(contentWidth, group.label.length * 7.4 + countWidth + 52);
  }
  for (const item of model.items) {
    const detailWidth = item.detail ? item.detail.length * 6.2 : 0;
    contentWidth = Math.max(contentWidth, item.label.length * 7.5 + detailWidth + 52);
  }
  const hasLineRows = model.items.some(item => item.kind === 'line');
  const floor = model.propertyMenu ? 220 : hasLineRows ? 440 : 300;
  const width = Math.min(560, Math.max(floor, Math.ceil(contentWidth)));
  return `min(${width}px, calc(100vw - 16px))`;
}

/** Complete suggestion result for the kit `FormulaInput` provider: two-stage
 *  line property picker, line-query list, browse-all on empty, plain typed
 *  search with prefix-first ordering and complete-symbol no-panel. */
export function buildFormulaFieldSuggestionResult(
  input: FormulaFieldSuggestionInput,
  config: FormulaFieldSuggestionConfig,
): FormulaSuggestionResult | null {
  const { draft, caret, fragmentText } = input;
  const {
    entries, lineRefsActive, lineRefs, labels, bindings, baseOwners,
    columnProperty, absoluteMathMode,
  } = config;
  if (absoluteMathMode && !draft.includes('@') && !/[A-Za-z_][A-Za-z0-9_]*$/.test(draft)) return null;
  const propertyRange = lineRefsActive ? formulaLinePropertyQueryAt(draft, caret) : null;
  const propertyOwnerId = propertyRange ? baseOwners[propertyRange.base] : undefined;
  const propertyContext = propertyRange && propertyOwnerId && propertyRange.property === null
    ? { ...propertyRange, lineId: propertyOwnerId }
    : null;
  const lineQuery = lineRefsActive && !propertyContext ? formulaLineQueryAt(draft, caret) : null;
  const browseAllDraft = draft.trim() === '' || draft.trim() === '=';
  const hasIdentifier = fragmentText.length > 0;
  const beforeCaret = draft.slice(0, Math.max(0, Math.min(caret, draft.length)));
  const caretInRefField = lineRefsActive && /@[^\n@]*\.[A-Za-z_][A-Za-z0-9_]*$/.test(beforeCaret);

  if (propertyContext) {
    const target = lineRefs?.targets.find(item => item.id === propertyContext.lineId);
    const choices = formulaLinePropertySuggestions(propertyContext.query, target);
    if (choices.length === 0) return null;
    const model: InternalMenuModel = {
      key: `property:${propertyContext.start}:${propertyContext.tokenStart}`,
      query: propertyContext.query,
      queryEmpty: propertyContext.query.trim() === '',
      items: choices.map(choice => ({
        id: `property:${choice.property}`,
        label: choice.property,
        ...(choice.detail ? { detail: choice.detail } : {}),
        group: 'property',
        keywords: `${choice.property} ${choice.key} ${propertyContext.query}`,
        insert: `.${choice.property}`,
        replaceRange: { start: propertyContext.start, end: propertyContext.end },
        kind: 'property',
        payload: {
          kind: 'property',
          property: choice.property,
          base: propertyContext.base,
          lineId: propertyContext.lineId,
        },
      })),
      groups: [],
      propertyMenu: true,
      lineMode: false,
    };
    return {
      items: model.items,
      groups: [],
      query: model.query,
      browseAll: true,
      browseExpanded: false,
      expandableGroups: false,
      groupExpandMode: 'single',
      highlightOnOpen: true,
      ...(columnProperty ? { selectedId: `property:${columnProperty}` } : {}),
      key: model.key,
      panelWidth: menuPanelWidth(model),
      maxMenuHeight: 280,
    };
  }

  const lineEntriesFor = (query: string): FormulaBookEntry[] => (
    lineRefsActive && lineRefs
      ? formulaLineRefSuggestions(lineRefs.targets, labels ?? {}, query, { bindings })
      : []
  );
  const entryItem = (
    entry: FormulaBookEntry,
    group: string,
    query: string,
    lineMeta?: string,
  ): FormulaSuggestion | null => {
    const plan = planFormulaEntryInsert(entry, draft, caret, {
      lineRefsActive, lineRefs, lineRefLabels: labels, bindings,
    });
    if (!plan.ok) return null;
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
      insert: plan.insert,
      ...(plan.kind === 'line' && plan.replaceRange ? { replaceRange: plan.replaceRange } : {}),
      kind: entry.kind,
      payload: plan.kind === 'line'
        ? { kind: 'line', entry, lineId: plan.lineId, base: plan.base }
        : { kind: 'entry', entry },
    };
  };

  const collect = (
    shownEntries: readonly FormulaBookEntry[],
    query: string,
    queryEmpty: boolean,
    key: string,
    includeLineAction: boolean,
    lineMode: boolean,
  ): InternalMenuModel | null => {
    const buckets = new Map<FormulaBookKind, FormulaSuggestion[]>();
    for (const entry of shownEntries) {
      if (entry.kind === 'line') continue;
      const item = entryItem(entry, entry.kind, query);
      if (!item) continue;
      const list = buckets.get(entry.kind);
      if (list) list.push(item);
      else buckets.set(entry.kind, [item]);
    }
    const lineBuckets = new Map<string, FormulaSuggestion[]>();
    const accountGroups = formulaLineRefAccountGroups(shownEntries);
    for (const accountGroup of accountGroups) {
      const list: FormulaSuggestion[] = [];
      for (const entry of accountGroup.entries) {
        const item = entryItem(entry, accountGroup.key, query, formulaLineRefEntryMeta(entry));
        if (item) list.push(item);
      }
      lineBuckets.set(accountGroup.key, list);
    }
    const actionItems: FormulaSuggestion[] = includeLineAction
      ? LINE_ACTION_ITEMS.map(item => ({
        ...item,
        keywords: `${item.label} ${item.detail ?? ''} ${query}`,
        insert: '@',
        payload: { kind: 'lineAction' },
      }))
      : [];
    const items: FormulaSuggestion[] = [];
    const groups: FormulaSuggestionGroup[] = [];
    const pushGroup = (groupKey: string, label: string, list: FormulaSuggestion[]) => {
      if (list.length === 0) return;
      items.push(...list);
      groups.push({ key: groupKey, label, count: list.length });
    };
    for (const kind of MENU_GROUP_ORDER) {
      if (kind === 'line') {
        pushGroup('line', formulaBookKindLabel('line'), actionItems);
        for (const accountGroup of accountGroups) {
          const list = lineBuckets.get(accountGroup.key) ?? [];
          pushGroup(accountGroup.key, accountGroup.label, list);
        }
        continue;
      }
      pushGroup(kind, formulaBookKindLabel(kind), buckets.get(kind) ?? []);
    }
    if (items.length === 0) return null;
    return { key, query, queryEmpty, items, groups, propertyMenu: false, lineMode };
  };

  let model: InternalMenuModel | null = null;
  if (lineQuery) {
    const lineEntries = lineEntriesFor(lineQuery.query);
    if (lineEntries.length === 0) return null;
    const queryEmpty = lineQuery.query.trim() === '';
    model = collect(lineEntries, lineQuery.query, queryEmpty, `line:${queryEmpty ? 'all' : 'typed'}`, false, true);
  } else if (browseAllDraft) {
    model = collect(entries, '', true, 'browse:all', lineRefsActive, false);
  } else if (caretInRefField || !hasIdentifier) {
    return null;
  } else if (entries.some(entry => entry.insert === fragmentText)) {
    // A complete symbol commits on Enter directly — no panel to re-insert it.
    return null;
  } else {
    const formulaMatches = searchFormulaBook([...entries], fragmentText);
    const lower = fragmentText.toLowerCase();
    const ordered = [
      ...formulaMatches.filter(entry => entry.key.toLowerCase().startsWith(lower)),
      ...formulaMatches.filter(entry => !entry.key.toLowerCase().startsWith(lower)),
    ].slice(0, 12);
    const lineMatches = lineEntriesFor(fragmentText).slice(0, 40);
    if (ordered.length === 0 && lineMatches.length === 0) return null;
    model = collect([...ordered, ...lineMatches], fragmentText, false, 'filter:typed', false, false);
  }
  if (!model || model.items.length === 0) return null;
  return {
    items: model.items,
    groups: model.groups,
    query: model.query,
    browseAll: model.propertyMenu,
    browseExpanded: !model.lineMode && !model.propertyMenu,
    expandableGroups: model.lineMode && !model.propertyMenu,
    groupExpandMode: 'single',
    highlightOnOpen: model.propertyMenu || !model.queryEmpty,
    key: model.key,
    panelWidth: menuPanelWidth(model),
    maxMenuHeight: 280,
  };
}
