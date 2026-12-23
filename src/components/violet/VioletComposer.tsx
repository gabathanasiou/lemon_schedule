/** Violet composer (RM-522/523): mention text uses the shared kit
 * RichTextEditor token chips (the Reports Designer token surface) while the
 * autocomplete stays our grouped SearchMenu (category icons, balanced results,
 * `.` field completion). Formula expressions switch to the plain formula input
 * with atom references and the canonical formula book. */
import {
  createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject,
} from 'react';
import {
  RichTextEditor as KitRichTextEditor, inputCls,
  type RichTextEditorHandle, type SearchMenuHandle, type SearchMenuItem, type TokenMeta,
} from '@gabriel/ui-kit';
import { ArrowUp, CalendarDays, Clapperboard, Hash, MapPin, Receipt, Sparkles, UserRound, Users, Wrench } from 'lucide-react';
import Button from '../Button';
import type { Project } from '../../types';
import { buildVioletQueryContext } from '../../lib/violet/query/context';
import { buildMentionCatalog, fieldMentionSuggestions, fieldsForMentionSubject } from '../../lib/violet/mentions/catalog';
import { searchMentionsWithCounts, suggestionToBinding } from '../../lib/violet/mentions/search';
import {
  activeMentionAt, approvedFieldSuggestions, fieldCompletionAt, isLiteralPayloadAt,
  mentionRanges, mentionValidationMessage, validateMentionBindings,
} from '../../lib/violet/mentions/editing';
import { isFormulaComposerText } from '../../lib/violet/mentions/formulaAdapter';
import {
  domRangeForPlainOffsets, editorCurrentPlain, editorHtmlToPlain, fieldChipKey,
  mentionTokenColor, plainToEditorHtml, splitFieldChipKey,
} from '../../lib/violet/mentions/richTokens';
import type { MentionFieldSuggestion, MentionSuggestion } from '../../lib/violet/mentions/types';
import type { VioletSubjectRef } from '../../lib/violet/bindings';
import { CAT_ICONS, getCustomIcon } from '../../lib/categories';
import { isImeConfirm } from '../../lib/keys';
import { useEscapeCapture } from '../../lib/dropdown';
import type { VioletActionTemplate } from '../../lib/violet/actionTemplates';
import VioletMentionMenu from './VioletMentionMenu';
import { useVioletMentions, type VioletComposerMenuView } from './useVioletMentions';

export interface VioletComposerProps {
  project: Project;
  scopeKey: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void;
  inputRef: RefObject<HTMLElement | null>;
  hint?: string;
  disabled?: boolean;
  /** Suppress the placeholder while the typed text is flying into the thread. */
  flying?: boolean;
  /** Deterministic action palette (typed “/”) using the shared SearchMenu. */
  actionTemplates?: VioletActionTemplate[];
  onSelectAction?: (template: VioletActionTemplate) => void;
}

const LISTBOX_ID = 'violet-mention-listbox';

export default function VioletComposer(props: VioletComposerProps) {
  const literal = isLiteralPayloadAt(props.value, props.value.length);
  const formula = !literal && isFormulaComposerText(props.value, false);
  return formula
    ? <VioletFormulaComposer {...props} />
    : <VioletRichComposer {...props} />;
}

/** Formula mode: plain expression input with canonical line references and the
 *  shared formula book (registered as the one formula completion source). */
function VioletFormulaComposer({
  project, scopeKey, value, onChange, onSubmit, inputRef, hint, disabled, flying,
}: VioletComposerProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const formulaInputRef = useRef<HTMLInputElement>(null);
  const composer = useVioletMentions({
    project, scopeKey, value, onChange, onSubmit, inputRef: formulaInputRef, disabled,
  });
  const {
    menuRef, menuOpen, menuView, selectMenuItem, closeMenu, handleKeyDown, handleChange, handlePaste,
    handleCompositionStart, handleCompositionEnd, error, status, submit, formulaContext,
    listboxId, activeDescendantId,
  } = composer;

  useEffect(() => {
    const el = formulaInputRef.current;
    if (!el || disabled) return;
    inputRef.current = el;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
  }, [disabled, inputRef]);

  const hintText = error
    || (formulaContext
      ? 'Formula expression — @ references lines, globals and functions; line . offers Qty/Rate/Mult/Total.'
      : hint || '');

  return (
    <form
      className="violet-composer"
      data-flying={flying ? 'true' : undefined}
      onSubmit={event => { event.preventDefault(); submit(); }}
    >
      <label htmlFor="violet-input" className="sr-only">Ask Violet</label>
      <div ref={anchorRef} className="violet-composer-row relative">
        <input
          ref={formulaInputRef}
          id="violet-input"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          maxLength={500}
          className={`${inputCls('md')} violet-composer-input min-w-0 flex-1`}
          placeholder="e.g. = @Camera days.Qty * 2"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-expanded={menuOpen}
          aria-controls={menuOpen ? listboxId : undefined}
          aria-activedescendant={menuOpen ? activeDescendantId : undefined}
          aria-describedby="violet-input-hint"
        />
        <Button type="submit" variant="primary" className="violet-send shrink-0"
          aria-label="Send" disabled={disabled || !value.trim()}>
          <ArrowUp size={20} strokeWidth={2.4} aria-hidden />
        </Button>
        <VioletMentionMenu
          open={menuOpen}
          view={menuView}
          anchorRef={anchorRef}
          menuRef={menuRef}
          onSelect={selectMenuItem}
          onClose={closeMenu}
        />
      </div>
      <div id="violet-input-hint" className={`violet-composer-hint ${error ? 'text-red-600' : ''}`}>
        {hintText}
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {status}
      </div>
    </form>
  );
}

type RichMenuPayload =
  | { kind: 'mention'; suggestion: MentionSuggestion; range: { start: number; end: number } }
  | { kind: 'field'; field: MentionFieldSuggestion; baseToken: string; range: { start: number; end: number } }
  | { kind: 'action'; template: VioletActionTemplate };

function iconNode(Icon: React.ElementType): ReactNode {
  return createElement(Icon, { className: 'w-3.5 h-3.5 shrink-0', 'aria-hidden': true });
}

function categoryIconNode(project: Project, category: string | undefined): ReactNode {
  if (!category) return iconNode(Hash);
  const custom = (project.customCategories || []).find(item => item.key === category);
  if (custom) return iconNode(getCustomIcon(custom.icon || 'Tag'));
  const Icon = CAT_ICONS[category] || getCustomIcon('Tag');
  return iconNode(Icon);
}

function suggestionIcon(project: Project, suggestion: MentionSuggestion): ReactNode {
  if (suggestion.category) return categoryIconNode(project, suggestion.category);
  switch (suggestion.namespace) {
    case 'day': return iconNode(CalendarDays);
    case 'scene': return iconNode(Clapperboard);
    case 'cast': return iconNode(UserRound);
    case 'crew': return iconNode(Users);
    case 'role': return iconNode(Wrench);
    case 'dept': return iconNode(Users);
    case 'location': return iconNode(MapPin);
    case 'line':
    case 'account':
    case 'global': return iconNode(Receipt);
    default: return iconNode(Hash);
  }
}

/** Mention mode: kit RichTextEditor token chips + our grouped SearchMenu
 *  autocomplete (mapped through the flat editor text). */
function VioletRichComposer({
  project, scopeKey, value, onChange, onSubmit, inputRef, hint, disabled, flying, actionTemplates, onSelectAction,
}: VioletComposerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<RichTextEditorHandle | null>(null);
  const menuRef = useRef<SearchMenuHandle | null>(null);
  const lastReportedRef = useRef(value);
  const keysRef = useRef<string[]>([]);
  const bindingsRef = useRef<Record<string, VioletSubjectRef>>({});
  const payloadRef = useRef(new Map<string, RichMenuPayload>());
  const [html, setHtml] = useState(() => plainToEditorHtml(value));
  const [editorNonce, setEditorNonce] = useState(0);
  const [editorState, setEditorState] = useState({ plain: value, caret: value.length });
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const queryCtx = useMemo(() => buildVioletQueryContext(project), [project]);
  const catalog = useMemo(
    () => [...buildMentionCatalog(queryCtx), ...fieldMentionSuggestions(queryCtx)],
    [queryCtx],
  );
  const catalogByToken = useMemo(() => new Map(catalog.map(item => [item.token, item])), [catalog]);
  const isKnownChipKey = useCallback((key: string) => {
    const field = splitFieldChipKey(key);
    return field ? catalogByToken.has(field.base) : catalogByToken.has(key);
  }, [catalogByToken]);

  const editorSurface = useCallback(
    () => (rootRef.current?.querySelector('.tiptap') as HTMLElement | null) ?? null,
    [],
  );

  const refreshEditorState = useCallback(() => {
    const live = editorCurrentPlain(editorSurface(), keysRef.current);
    if (!live) return;
    setEditorState(previous =>
      previous.plain === live.plain && previous.caret === live.caret ? previous : live);
  }, [editorSurface]);

  useEffect(() => {
    let cancelled = false;
    let tries = 0;
    const attach = () => {
      if (cancelled) return;
      const el = editorSurface();
      if (!el) {
        if (tries++ < 20) requestAnimationFrame(attach);
        return;
      }
      inputRef.current = el;
      el.setAttribute('aria-describedby', 'violet-input-hint');
      el.setAttribute('aria-autocomplete', 'list');
      el.setAttribute('aria-haspopup', 'listbox');
      if (!disabled) el.focus({ preventScroll: true });
    };
    attach();
    return () => { cancelled = true; };
  }, [disabled, editorNonce, editorSurface, inputRef]);

  useEffect(() => {
    const onSelection = () => refreshEditorState();
    document.addEventListener('selectionchange', onSelection);
    return () => document.removeEventListener('selectionchange', onSelection);
  }, [refreshEditorState]);

  // Clicking a mention/attribute chip puts the caret after it instead of
  // selecting the token atom (typing "." next should append a field, not
  // replace the chip).
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onMouseDown = (event: MouseEvent) => {
      if (event.button !== 0) return;
      const surface = editorSurface();
      const token = (event.target as HTMLElement | null)?.closest?.('.rt-token') as HTMLElement | null;
      if (!surface || !token || !surface.contains(token)) return;
      const wrapper = token.closest('.react-renderer.node-token') ?? token;
      event.preventDefault();
      event.stopPropagation();
      surface.focus({ preventScroll: true });
      const range = document.createRange();
      range.setStartAfter(wrapper);
      range.collapse(true);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      refreshEditorState();
    };
    root.addEventListener('mousedown', onMouseDown, true);
    return () => root.removeEventListener('mousedown', onMouseDown, true);
  }, [editorSurface, refreshEditorState]);

  useEffect(() => {
    if (value === lastReportedRef.current) return;
    const next = plainToEditorHtml(value);
    setHtml(next);
    lastReportedRef.current = value;
    const parsed = editorHtmlToPlain(next, isKnownChipKey);
    keysRef.current = parsed.keys;
    bindingsRef.current = {};
    setEditorState({ plain: value, caret: value.length });
    setError('');
  }, [isKnownChipKey, value]);

  const handleEditorChange = useCallback((nextHtml: string) => {
    setHtml(nextHtml);
    const { plain, keys } = editorHtmlToPlain(nextHtml, isKnownChipKey);
    keysRef.current = keys;
    const nextBindings: Record<string, VioletSubjectRef> = {};
    for (const [token, ref] of Object.entries(bindingsRef.current)) {
      if (keys.includes(token)) nextBindings[token] = ref;
    }
    for (const key of keys) {
      if (nextBindings[key] || splitFieldChipKey(key)) continue;
      const item = catalogByToken.get(key);
      if (item) nextBindings[key] = suggestionToBinding(item, project, scopeKey);
    }
    bindingsRef.current = nextBindings;
    lastReportedRef.current = plain;
    setError('');
    onChange(plain);
    const live = editorCurrentPlain(editorSurface(), keys);
    setEditorState(live ?? { plain, caret: plain.length });
    requestAnimationFrame(() => refreshEditorState());
  }, [catalogByToken, editorSurface, isKnownChipKey, onChange, project, refreshEditorState, scopeKey]);

  // ---- Custom grouped autocomplete over the flat editor text ----
  const plain = editorState.plain;
  const caret = Math.max(0, Math.min(editorState.caret, plain.length));
  const literalHere = isLiteralPayloadAt(plain, caret);
  const boundRanges = mentionRanges(plain, bindingsRef.current).filter(range => range.bound);
  const rawFieldQuery = !literalHere ? fieldCompletionAt(plain, caret, bindingsRef.current) : null;
  const fieldAlreadyChip = !!rawFieldQuery && keysRef.current.some(key => splitFieldChipKey(key)?.base === rawFieldQuery.baseToken);
  const fieldQuery = rawFieldQuery && !fieldAlreadyChip ? rawFieldQuery : null;
  const rawMention = !literalHere && !fieldQuery ? activeMentionAt(plain, caret) : null;
  const mentionQuery = rawMention && !boundRanges.some(range => rawMention.start >= range.start && rawMention.start < range.end)
    ? rawMention
    : null;

  const payload = new Map<string, RichMenuPayload>();
  let menuView: VioletComposerMenuView | null = null;
  const slashAction = plain.startsWith('/') && !!actionTemplates?.length;
  if (slashAction) {
    const query = plain.slice(1);
    const needle = query.trim().toLowerCase();
    const matches = actionTemplates!
      .filter(template => !needle
        || template.label.toLowerCase().includes(needle)
        || (template.keywords || '').toLowerCase().includes(needle))
      .slice(0, 10);
    const icon = iconNode(Sparkles);
    if (matches.length) {
      const items: SearchMenuItem[] = matches.map(template => {
        const id = `action:${template.id}`;
        payload.set(id, { kind: 'action', template });
        return {
          id, label: template.label, group: 'Actions', icon,
          ...(template.prefill ? { detail: 'fills composer' } : {}),
          keywords: `${template.label} ${template.keywords || ''}`,
        };
      });
      menuView = {
        key: `action:${query}`,
        mode: 'action', items,
        groups: [{ key: 'Actions', label: 'Actions', count: matches.length, icon }],
        query, queryEmpty: needle === '',
      };
    }
  } else if (fieldQuery) {
    const all = fieldsForMentionSubject(queryCtx, fieldQuery.binding.kind, fieldQuery.binding.category);
    const suggested = approvedFieldSuggestions(all, fieldQuery.binding, fieldQuery.query);
    const seenLabels = new Set<string>();
    const suggestions = suggested.filter(field => {
      if (seenLabels.has(field.label)) return false;
      seenLabels.add(field.label);
      return true;
    });
    if (suggestions.length) {
      const fieldIcon = iconNode(Hash);
      const groupLabel = fieldQuery.binding.label;
      const items: SearchMenuItem[] = suggestions.map((field, index) => {
        const id = `field:${field.scopedId}:${index}`;
        payload.set(id, {
          kind: 'field', field, baseToken: fieldQuery.baseToken,
          range: { start: fieldQuery.start, end: fieldQuery.end },
        });
        return {
          id, label: field.label, detail: `${field.scope}:${field.key}`, group: groupLabel, icon: fieldIcon,
          keywords: `${field.key} ${field.scopedId} ${field.label}`,
        };
      });
      menuView = {
        key: `field:${fieldQuery.baseToken}:${fieldQuery.start}`,
        mode: 'field', items,
        groups: [{ key: groupLabel, label: groupLabel, count: suggestions.length, icon: fieldIcon }],
        query: fieldQuery.query, queryEmpty: fieldQuery.query === '',
      };
    }
  } else if (mentionQuery) {
    const { items: matches, counts } = searchMentionsWithCounts(`@${mentionQuery.raw}`, {
      ctx: queryCtx, namespace: mentionQuery.namespace, limit: 24, balanced: true, perGroup: 6,
    });
    if (matches.length) {
      const groupsMap = new Map<string, { key: string; label: string; count: number; icon?: ReactNode }>();
      const items: SearchMenuItem[] = matches.map((suggestion, index) => {
        const group = suggestion.group || 'Records';
        const icon = suggestionIcon(project, suggestion);
        if (!groupsMap.has(group)) {
          groupsMap.set(group, { key: group, label: group, count: counts[group] || 1, icon });
        }
        const id = `mention:${suggestion.namespace}:${suggestion.kind}:${suggestion.id}:${index}`;
        payload.set(id, {
          kind: 'mention', suggestion,
          range: { start: mentionQuery.start, end: mentionQuery.end },
        });
        return {
          id, label: suggestion.label,
          ...(suggestion.detail ? { detail: suggestion.detail } : {}),
          group, icon,
          keywords: `${suggestion.token} ${suggestion.namespace} ${suggestion.id} ${suggestion.label} ${suggestion.detail || ''}`,
        };
      });
      menuView = {
        key: `mention:${mentionQuery.start}:${mentionQuery.end}`,
        mode: 'mention', items, groups: [...groupsMap.values()],
        query: mentionQuery.query, queryEmpty: mentionQuery.query === '',
      };
    }
  }
  payloadRef.current = payload;
  const stateKey = `${plain}|${caret}`;
  const menuOpen = Boolean(!disabled && menuView && dismissedKey !== stateKey);
  const activeView = menuOpen ? menuView : null;

  const closeMenu = useCallback(() => {
    setDismissedKey(`${editorState.plain}|${editorState.caret}`);
  }, [editorState]);
  useEscapeCapture(menuOpen, closeMenu);

  const applyToken = useCallback((key: string, range: { start: number; end: number }) => {
    const root = editorSurface();
    if (!root) return;
    setDismissedKey(null);
    const domRange = domRangeForPlainOffsets(root, keysRef.current, range.start, range.end);
    if (domRange) {
      root.focus({ preventScroll: true });
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(domRange);
    }
    requestAnimationFrame(() => {
      editorRef.current?.insertToken(key);
      requestAnimationFrame(() => refreshEditorState());
    });
  }, [editorSurface, refreshEditorState]);

  const clearEditor = useCallback(() => {
    bindingsRef.current = {};
    keysRef.current = [];
    lastReportedRef.current = '';
    setEditorState({ plain: '', caret: 0 });
    setDismissedKey(null);
    setHtml('');
    setEditorNonce(n => n + 1);
  }, []);

  const selectMenuItem = useCallback((id: string) => {
    const item = payloadRef.current.get(id);
    if (!item) return;
    setDismissedKey(null);
    setStatus('');
    if (item.kind === 'action') {
      // Reset the rich editor itself (not just the parent value) so the typed
      // “/query” never lingers after picking an action.
      clearEditor();
      onChange('');
      onSelectAction?.(item.template);
      return;
    }
    if (item.kind === 'mention') {
      applyToken(item.suggestion.token, item.range);
      return;
    }
    applyToken(fieldChipKey(item.baseToken, item.field.key), item.range);
  }, [applyToken, clearEditor, onChange, onSelectAction]);

  // Keep the editor's combobox ARIA pointed at the SearchMenu listbox and
  // start with the first option lit on an empty query (after SearchMenu's own
  // group-head initial state).
  useEffect(() => {
    const el = editorSurface();
    if (!el) return;
    if (!menuOpen || !activeView) {
      el.removeAttribute('aria-expanded');
      el.removeAttribute('aria-controls');
      el.removeAttribute('aria-activedescendant');
      return;
    }
    let second = 0;
    const syncAria = () => {
      const panel = document.querySelector('[data-search-panel]');
      const listbox = panel?.querySelector('[role="listbox"]') as HTMLElement | null;
      if (listbox) listbox.id = LISTBOX_ID;
      const active = panel?.querySelector('.ui-item-highlighted[role="option"]') as HTMLElement | null;
      el.setAttribute('aria-expanded', 'true');
      if (listbox) el.setAttribute('aria-controls', LISTBOX_ID);
      if (active?.id) el.setAttribute('aria-activedescendant', active.id);
      else el.removeAttribute('aria-activedescendant');
      return !!active;
    };
    let frames = 0;
    // SearchMenu can leave no option lit (group rows on an empty query, a
    // group-expansion refresh, or an exact field-label match whose own effect
    // clears the highlight after paint); keep watch briefly and light the
    // first option so Enter always picks it.
    const ensureHighlight = () => {
      const active = syncAria();
      if (!active) menuRef.current?.moveHighlight(1);
      frames += 1;
      if (frames < 8) second = requestAnimationFrame(ensureHighlight);
    };
    const frame = requestAnimationFrame(ensureHighlight);
    setStatus(`${activeView.items.length} suggestion${activeView.items.length === 1 ? '' : 's'} available.`);
    return () => {
      cancelAnimationFrame(frame);
      if (second) cancelAnimationFrame(second);
    };
  }, [activeView?.key, activeView?.mode, activeView?.query, activeView?.queryEmpty, activeView?.items.length, editorSurface, menuOpen]);

  const submit = useCallback(() => {
    if (disabled) return;
    const current = lastReportedRef.current;
    const trimmed = current.trim();
    if (!trimmed) return;
    if (isLiteralPayloadAt(current, current.length)) {
      setError('');
      clearEditor();
      onSubmit(trimmed);
      return;
    }
    const checked = validateMentionBindings(current, bindingsRef.current, project, scopeKey);
    if (!checked.ok) {
      const message = mentionValidationMessage(checked.invalid);
      bindingsRef.current = checked.bindings;
      setError(message);
      setStatus(message);
      return;
    }
    setError('');
    setStatus('');
    clearEditor();
    onSubmit(trimmed);
  }, [clearEditor, disabled, onSubmit, project, scopeKey]);

  const handleKeyDownCapture = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (isImeConfirm(event) || event.nativeEvent.isComposing) return;
    if (menuOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        menuRef.current?.moveHighlight(event.key === 'ArrowDown' ? 1 : -1);
        requestAnimationFrame(() => {
          const panel = document.querySelector('[data-search-panel]');
          const active = panel?.querySelector('.ui-item-highlighted[role="option"]') as HTMLElement | null;
          const el = editorSurface();
          if (active?.id) el?.setAttribute('aria-activedescendant', active.id);
        });
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
        // Enter/Tab with the suggestion list open always picks a suggestion —
        // never submit the raw uncommitted `@query` text.
        event.preventDefault();
        event.stopPropagation();
        const hasActive = !!document.querySelector('[data-search-panel] .ui-item-highlighted[role="option"]');
        const activated = hasActive ? menuRef.current?.activateHighlighted() : false;
        if (!activated) {
          const first = activeView?.items[0];
          if (first) selectMenuItem(first.id);
        }
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      event.stopPropagation();
      submit();
    }
  }, [activeView, editorSurface, menuOpen, selectMenuItem, submit]);

  const tokenColor = useCallback((item: MentionSuggestion) => mentionTokenColor(item), []);

  const resolveToken = useCallback((key: string): TokenMeta | null => {
    const field = splitFieldChipKey(key);
    if (field) {
      const baseItem = catalogByToken.get(field.base);
      if (baseItem) {
        const binding = suggestionToBinding(baseItem, project, scopeKey);
        const fields = fieldsForMentionSubject(queryCtx, binding.kind, binding.category);
        const match = fields.find(candidate => candidate.key === field.fieldKey);
        return { label: match?.label || field.fieldKey, color: tokenColor(baseItem), nested: true };
      }
      return { label: field.fieldKey, color: { text: '#7c3aed', bg: 'rgba(124,58,237,0.12)' }, nested: true };
    }
    const item = catalogByToken.get(key);
    if (item) return { label: item.label, color: tokenColor(item) };
    return { label: key, color: { text: '#52525b', bg: 'rgba(82,82,91,0.12)' } };
  }, [catalogByToken, project, queryCtx, scopeKey, tokenColor]);

  const hintText = error || hint || '';

  return (
    <form
      className="violet-composer"
      data-flying={flying ? 'true' : undefined}
      onSubmit={event => { event.preventDefault(); submit(); }}
    >
      <div ref={rootRef} className="violet-composer-row relative" onKeyDownCapture={handleKeyDownCapture}>
        <div ref={anchorRef} className="violet-composer-editor min-w-0 flex-1">
          <KitRichTextEditor
            key={editorNonce}
            ref={editorRef}
            value={html}
            onChange={handleEditorChange}
            placeholder="Ask Violet…"
            label="Ask Violet"
            disabled={disabled}
            resolveToken={resolveToken}
            suggestionItems={() => []}
            attributeItems={() => []}
            tokenRelationship={(left, right) => {
              const field = splitFieldChipKey(right);
              return !!field && field.base === left;
            }}
            markBoundarySpaces
          />
        </div>
        <Button type="submit" variant="primary" className="violet-send shrink-0"
          aria-label="Send" disabled={disabled || !value.trim()}>
          <ArrowUp size={20} strokeWidth={2.4} aria-hidden />
        </Button>
        <VioletMentionMenu
          open={menuOpen}
          view={activeView}
          anchorRef={anchorRef}
          menuRef={menuRef}
          onSelect={selectMenuItem}
          onClose={closeMenu}
        />
      </div>
      <div id="violet-input-hint" className={`violet-composer-hint ${error ? 'text-red-600' : ''}`}>
        {hintText}
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {status}
      </div>
    </form>
  );
}
