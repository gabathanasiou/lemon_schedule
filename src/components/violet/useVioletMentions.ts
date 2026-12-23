/** Composer mention/formula controller (RM-522/523): controlled input,
 * session-bound mention tokens, inline `@`/`.` suggestions and formula-mode
 * autocomplete over the shared formula registry. Read-only until Send. */
import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { Project } from '../../types';
import type { SearchMenuHandle, SearchMenuItem } from '@gabriel/ui-kit';
import { buildVioletQueryContext } from '../../lib/violet/query/context';
import { fieldsForMentionSubject } from '../../lib/violet/mentions/catalog';
import { searchMentionsWithCounts } from '../../lib/violet/mentions/search';
import {
  activeMentionAt, applyFieldSuggestion, applyMentionSuggestion, approvedFieldSuggestions,
  arrowMentionSelection, editMention, fieldCompletionAt, isLiteralPayloadAt, mentionRanges,
  mentionValidationMessage, reconcileMentionBindings, validateMentionBindings,
} from '../../lib/violet/mentions/editing';
import {
  applyFormulaMenuItem, buildFormulaCompletionContext, buildFormulaMenuModel, formulaBaseOwners,
  formulaRangesFor, isFormulaComposerText, reconcileFormulaBindings, serializeFormulaComposerText,
  type FormulaMenuItem, type PendingFormulaBase,
} from '../../lib/violet/mentions/formulaAdapter';
import type { MentionFieldSuggestion, MentionSuggestion } from '../../lib/violet/mentions/types';
import type { VioletSubjectRef } from '../../lib/violet/bindings';
import {
  formulaRefArrowSelection, formulaRefBackspace, formulaRefDelete, formulaRefForSelection,
} from '../../lib/budget/formulaRefEditing';
import { isImeConfirm } from '../../lib/keys';
import { CAT_ICONS, getCustomIcon } from '../../lib/categories';
import { CalendarDays, Clapperboard, Hash, MapPin, Receipt, UserRound, Users, Wrench } from 'lucide-react';
import { useEscapeCapture } from '../../lib/dropdown';

export interface VioletComposerMenuView {
  key: string;
  mode: 'mention' | 'field' | 'book' | 'line' | 'property' | 'action';
  items: SearchMenuItem[];
  groups: { key: string; label: string; count?: number; icon?: ReactNode }[];
  query: string;
  queryEmpty: boolean;
}

export interface UseVioletMentionsArgs {
  project: Project;
  scopeKey: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  disabled?: boolean;
}

type MenuPayload =
  | { kind: 'mention'; suggestion: MentionSuggestion; range: { start: number; end: number } }
  | { kind: 'field'; field: MentionFieldSuggestion; range: { start: number; end: number } }
  | { kind: 'formula'; item: FormulaMenuItem };

const LISTBOX_ID = 'violet-mention-listbox';

function selectionOf(input: HTMLInputElement | null): { start: number; end: number } {
  if (!input) return { start: 0, end: 0 };
  return { start: input.selectionStart ?? input.value.length, end: input.selectionEnd ?? input.value.length };
}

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

function suggestionIcon(project: Project, suggestion: { namespace: string; category?: string }): ReactNode {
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
    case 'field': return iconNode(Hash);
    case 'prop':
    case 'set':
    case 'element': return categoryIconNode(project, suggestion.namespace === 'prop' ? 'props' : suggestion.namespace === 'set' ? 'set' : undefined);
    default: return iconNode(Hash);
  }
}

export function useVioletMentions(args: UseVioletMentionsArgs) {
  const { project, scopeKey, value, onChange, onSubmit, inputRef, disabled } = args;
  const [caret, setCaret] = useState(value.length);
  const [mentionBindings, setMentionBindings] = useState<Record<string, VioletSubjectRef>>({});
  const [formulaBindings, setFormulaBindings] = useState<Record<string, string>>({});
  const [pendingBase, setPendingBase] = useState<PendingFormulaBase | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [suppressedValue, setSuppressedValue] = useState<string | null>(null);
  const [literalPicker, setLiteralPicker] = useState(false);
  const [composing, setComposing] = useState(false);
  const [listboxId, setListboxId] = useState<string | undefined>(undefined);
  const [activeDescendantId, setActiveDescendantId] = useState<string | undefined>(undefined);
  const pasteRef = useRef(false);
  const skipCloseRef = useRef(false);
  const menuRef = useRef<SearchMenuHandle | null>(null);

  const queryCtx = useMemo(() => buildVioletQueryContext(project), [project]);
  const formulaCtx = useMemo(() => buildFormulaCompletionContext(project), [project]);

  useEffect(() => {
    setMentionBindings({});
    setFormulaBindings({});
    setPendingBase(null);
    setError('');
    setStatus('');
    setDismissedAt(null);
    setSuppressedValue(null);
    setLiteralPicker(false);
    setComposing(false);
  }, [scopeKey]);

  useEffect(() => {
    if (value === '') {
      setMentionBindings({});
      setFormulaBindings({});
      setPendingBase(null);
      setError('');
      setDismissedAt(null);
      setSuppressedValue(null);
      setLiteralPicker(false);
      setCaret(0);
    }
  }, [value]);

  const literalHere = isLiteralPayloadAt(value, caret) && !literalPicker;
  const formulaContext = !literalHere && isFormulaComposerText(value, false);
  const fieldQuery = !formulaContext && !literalHere ? fieldCompletionAt(value, caret, mentionBindings) : null;
  const mentionQuery = !formulaContext && !literalHere && !fieldQuery ? activeMentionAt(value, caret) : null;

  const formulaModel = useMemo(() => {
    if (!formulaContext) return null;
    return buildFormulaMenuModel({ text: value, caret, context: formulaCtx, bindings: formulaBindings, pendingBase });
  }, [formulaContext, value, caret, formulaCtx, formulaBindings, pendingBase]);

  const mentionModel = useMemo(() => {
    if (formulaContext) return null;
    if (fieldQuery) {
      const all = fieldsForMentionSubject(queryCtx, fieldQuery.binding.kind, fieldQuery.binding.category);
      const suggestions = approvedFieldSuggestions(all, fieldQuery.binding, fieldQuery.query);
      if (!suggestions.length) return null;
      const fieldIcon = iconNode(Hash);
      const groups = [{ key: fieldQuery.binding.label, label: fieldQuery.binding.label, count: suggestions.length, icon: fieldIcon }];
      const payload = new Map<string, MenuPayload>();
      const items: SearchMenuItem[] = suggestions.map((field, index) => {
        const id = `field:${field.scopedId}:${index}`;
        payload.set(id, { kind: 'field', field, range: { start: fieldQuery.start, end: fieldQuery.end } });
        return {
          id, label: field.label, detail: `${field.scope}:${field.key}`, group: fieldQuery.binding.label,
          icon: fieldIcon,
          keywords: `${field.key} ${field.scopedId} ${field.label}`,
        };
      });
      return {
        view: { key: `field:${fieldQuery.baseToken}:${fieldQuery.start}`, mode: 'field' as const, items, groups, query: fieldQuery.query, queryEmpty: fieldQuery.query === '' },
        payload,
      };
    }
    if (mentionQuery) {
      const { items: matches, counts } = searchMentionsWithCounts(`@${mentionQuery.raw}`, {
        ctx: queryCtx, namespace: mentionQuery.namespace, limit: 24, balanced: true, perGroup: 6,
      });
      if (!matches.length) return null;
      const groupsMap = new Map<string, { key: string; label: string; count: number; icon?: ReactNode }>();
      const payload = new Map<string, MenuPayload>();
      const items: SearchMenuItem[] = matches.map((suggestion, index) => {
        const group = suggestion.group || 'Records';
        const icon = suggestionIcon(project, suggestion);
        if (!groupsMap.has(group)) {
          groupsMap.set(group, { key: group, label: group, count: counts[group] || 1, icon });
        }
        const id = `mention:${suggestion.namespace}:${suggestion.kind}:${suggestion.id}:${index}`;
        payload.set(id, { kind: 'mention', suggestion, range: { start: mentionQuery.start, end: mentionQuery.end } });
        return {
          id,
          label: suggestion.label,
          ...(suggestion.detail ? { detail: suggestion.detail } : {}),
          group,
          icon,
          keywords: `${suggestion.token} ${suggestion.namespace} ${suggestion.id} ${suggestion.label} ${suggestion.detail || ''}`,
        };
      });
      return {
        view: {
          key: `mention:${mentionQuery.start}:${mentionQuery.end}`,
          mode: 'mention' as const, items, groups: [...groupsMap.values()],
          query: mentionQuery.query, queryEmpty: mentionQuery.query === '',
        },
        payload,
      };
    }
    return null;
  }, [formulaContext, queryCtx, mentionQuery, fieldQuery, project]);

  const formulaView = useMemo(() => {
    if (!formulaModel) return null;
    const payload = new Map<string, MenuPayload>();
    const items: SearchMenuItem[] = formulaModel.items.map(item => {
      payload.set(item.id, { kind: 'formula', item });
      return {
        id: item.id,
        label: item.label,
        ...(item.detail ? { detail: item.detail } : {}),
        group: item.group,
        keywords: `${item.label} ${item.detail || ''} ${item.entry?.key || ''} ${item.entry?.detail || ''}`,
      };
    });
    return {
      view: {
        key: formulaModel.key, mode: formulaModel.mode, items,
        groups: formulaModel.groups, query: formulaModel.query, queryEmpty: formulaModel.queryEmpty,
      },
      payload,
    };
  }, [formulaModel]);

  const activeMenuPayload = formulaContext ? formulaView?.payload : mentionModel?.payload;
  const activeMenuView = formulaContext ? formulaView?.view : mentionModel?.view;
  const menuSuppressed = Boolean(activeMenuView && (dismissedAt === caret || suppressedValue === value));
  const menuOpen = Boolean(!disabled && !composing && activeMenuView && !menuSuppressed);
  const menuView: VioletComposerMenuView | null = activeMenuView || null;

  const syncAria = useCallback(() => {
    if (!menuOpen) {
      setListboxId(undefined);
      setActiveDescendantId(undefined);
      return;
    }
    const panel = document.querySelector('[data-search-panel]');
    const listbox = panel?.querySelector('[role="listbox"]') as HTMLElement | null;
    if (listbox) listbox.id = LISTBOX_ID;
    const active = panel?.querySelector('.ui-item-highlighted[role="option"]') as HTMLElement | null;
    setListboxId(listbox ? LISTBOX_ID : undefined);
    setActiveDescendantId(active?.id || undefined);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) {
      syncAria();
      return;
    }
    syncAria();
    let second = 0;
    const frame = requestAnimationFrame(() => {
      const hasActiveOption = !!document.querySelector('[data-search-panel] .ui-item-highlighted[role="option"]');
      if (menuView?.queryEmpty && menuView.mode !== 'field' && !hasActiveOption) {
        menuRef.current?.moveHighlight(1);
        second = requestAnimationFrame(() => syncAria());
      } else {
        syncAria();
      }
    });
    if (menuView) {
      setStatus(`${menuView.items.length} suggestion${menuView.items.length === 1 ? '' : 's'} available.`);
    }
    return () => {
      cancelAnimationFrame(frame);
      if (second) cancelAnimationFrame(second);
    };
  }, [menuOpen, menuView?.mode, menuView?.queryEmpty, menuView?.items.length, syncAria]);

  useEffect(() => {
    if (!inputRef.current) return;
    const el = inputRef.current;
    const sync = () => {
      const sel = selectionOf(el);
      setCaret(sel.start);
    };
    el.addEventListener('select', sync);
    el.addEventListener('keyup', sync);
    el.addEventListener('mouseup', sync);
    return () => {
      el.removeEventListener('select', sync);
      el.removeEventListener('keyup', sync);
      el.removeEventListener('mouseup', sync);
    };
  }, [inputRef]);

  const focusAt = useCallback((position: number) => {
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      const at = Math.max(0, Math.min(position, el.value.length));
      el.focus({ preventScroll: true });
      el.setSelectionRange(at, at);
      setCaret(at);
    });
  }, [inputRef]);

  const clearFormulaBase = useCallback((tokenBase: string) => {
    setFormulaBindings(previous => {
      const next: Record<string, string> = {};
      for (const [token, lineId] of Object.entries(previous)) {
        if (token.startsWith(`${tokenBase}.`) || token === tokenBase) continue;
        next[token] = lineId;
      }
      return next;
    });
  }, []);

  const applyExternalValue = useCallback((next: string, nextCaret: number) => {
    onChange(next);
    setCaret(nextCaret);
    focusAt(nextCaret);
  }, [onChange, focusAt]);

  const selectMenuItem = useCallback((id: string) => {
    const payload = activeMenuPayload?.get(id);
    if (!payload) return;
    skipCloseRef.current = true;
    requestAnimationFrame(() => { skipCloseRef.current = false; });
    setDismissedAt(null);
    setSuppressedValue(null);
    setStatus('');
    if (payload.kind === 'mention') {
      const result = applyMentionSuggestion(value, payload.range, payload.suggestion, project, scopeKey, mentionBindings);
      setMentionBindings(result.bindings);
      setError('');
      setSuppressedValue(result.text);
      applyExternalValue(result.text, result.caret);
      return;
    }
    if (payload.kind === 'field') {
      const result = applyFieldSuggestion(value, payload.range, payload.field);
      setError('');
      setSuppressedValue(result.text);
      applyExternalValue(result.text, result.caret);
      return;
    }
    const result = applyFormulaMenuItem({
      text: value, caret, bindings: formulaBindings, pendingBase, context: formulaCtx, item: payload.item,
    });
    setFormulaBindings(result.bindings);
    setPendingBase(result.pendingBase);
    setError('');
    applyExternalValue(result.text, result.caret);
  }, [activeMenuPayload, value, project, scopeKey, mentionBindings, caret, formulaBindings, pendingBase, formulaCtx, applyExternalValue]);

  const closeMenu = useCallback(() => {
    if (skipCloseRef.current) {
      skipCloseRef.current = false;
      return;
    }
    setDismissedAt(caret);
  }, [caret]);

  useEscapeCapture(menuOpen, closeMenu);

  const handleChange = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const raw = event.target.value;
    const inputType = (event.nativeEvent as InputEvent).inputType || '';
    const pasted = pasteRef.current || inputType === 'insertFromPaste';
    pasteRef.current = false;
    const nextCaret = event.target.selectionStart ?? raw.length;
    onChange(raw);
    setCaret(nextCaret);
    setDismissedAt(null);
    setError('');
    setLiteralPicker(false);
    if (pasted) setSuppressedValue(raw);
    else setSuppressedValue(null);
    const reconciled = reconcileMentionBindings(raw, mentionBindings);
    if (Object.keys(reconciled).length !== Object.keys(mentionBindings).length) setMentionBindings(reconciled);
    const reconciledFormula = reconcileFormulaBindings(raw, formulaBindings, pendingBase);
    if (Object.keys(reconciledFormula.bindings).length !== Object.keys(formulaBindings).length) {
      setFormulaBindings(reconciledFormula.bindings);
    }
    if (reconciledFormula.pendingBase !== pendingBase) setPendingBase(reconciledFormula.pendingBase);
  }, [onChange, mentionBindings, formulaBindings, pendingBase]);

  const handlePaste = useCallback(() => {
    pasteRef.current = true;
  }, []);

  const handleCompositionStart = useCallback(() => {
    setComposing(true);
  }, []);

  const handleCompositionEnd = useCallback((event: React.CompositionEvent<HTMLInputElement>) => {
    setComposing(false);
    const el = event.currentTarget;
    setCaret(el.selectionStart ?? el.value.length);
  }, []);

  const submit = useCallback(() => {
    const trimmed = value.trim();
    if (!trimmed || disabled) return;
    if (literalHere) {
      setError('');
      setStatus('');
      setMentionBindings({});
      setFormulaBindings({});
      setPendingBase(null);
      onSubmit(trimmed);
      return;
    }
    if (formulaContext) {
      const result = serializeFormulaComposerText({
        text: value, bindings: formulaBindings, pendingBase, context: formulaCtx,
      });
      if ('error' in result) {
        setError(result.error);
        setStatus(result.error);
        focusAt(caret);
        return;
      }
      setError('');
      setStatus('');
      setFormulaBindings({});
      setPendingBase(null);
      onSubmit(result.text);
      return;
    }
    const checked = validateMentionBindings(value, mentionBindings, project, scopeKey);
    if (!checked.ok) {
      const message = mentionValidationMessage(checked.invalid);
      setMentionBindings(checked.bindings);
      setError(message);
      setStatus(message);
      focusAt(caret);
      return;
    }
    setError('');
    setStatus('');
    setMentionBindings({});
    onSubmit(trimmed);
  }, [value, disabled, literalHere, formulaContext, formulaBindings, pendingBase, formulaCtx, mentionBindings, project, scopeKey, caret, focusAt, onSubmit]);

  const applyCaretSelection = useCallback((start: number, end: number, direction: 'forward' | 'backward' | 'none' = 'none') => {
    const el = inputRef.current;
    if (!el) return;
    setCaret(end);
    const apply = () => {
      el.focus({ preventScroll: true });
      if (direction === 'backward') el.setSelectionRange(start, end, 'backward');
      else if (direction === 'forward') el.setSelectionRange(start, end, 'forward');
      else el.setSelectionRange(start, end);
    };
    apply();
    requestAnimationFrame(apply);
  }, [inputRef]);

  const handleFormulaKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>): boolean => {
    if (!formulaContext) return false;
    const el = event.currentTarget;
    const sel = selectionOf(el);
    const ranges = formulaRangesFor(value, formulaCtx, formulaBindings, pendingBase);
    const owners = formulaBaseOwners(formulaCtx, formulaBindings, pendingBase);
    if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const next = formulaRefArrowSelection(ranges, sel, event.key, event.shiftKey);
      if (next) {
        event.preventDefault();
        event.stopPropagation();
        applyCaretSelection(next.start, next.end, event.shiftKey ? (event.key === 'ArrowLeft' ? 'backward' : 'forward') : 'none');
        return true;
      }
    }
    if (event.key === 'Backspace' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && sel.start === sel.end) {
      const edit = formulaRefBackspace(value, ranges, sel.start, owners);
      if (edit) {
        event.preventDefault();
        event.stopPropagation();
        const hit = ranges.find(range => range.end === sel.start);
        if (hit) {
          setPendingBase({ base: hit.base, lineId: hit.lineId });
          clearFormulaBase(hit.base);
        }
        const reconciled = reconcileFormulaBindings(edit.draft, formulaBindings, pendingBase);
        setFormulaBindings(reconciled.bindings);
        setPendingBase(hit ? { base: hit.base, lineId: hit.lineId } : reconciled.pendingBase);
        setDismissedAt(null);
        onChange(edit.draft);
        applyCaretSelection(edit.selection.start, edit.selection.end);
        return true;
      }
    }
    if (event.key === 'Delete' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && sel.start === sel.end) {
      const edit = formulaRefDelete(value, ranges, { start: sel.start, end: sel.end });
      if (edit) {
        event.preventDefault();
        event.stopPropagation();
        const hit = ranges.find(range => range.start === sel.start);
        if (hit) clearFormulaBase(hit.base);
        const reconciled = reconcileFormulaBindings(edit.draft, formulaBindings, pendingBase);
        setFormulaBindings(reconciled.bindings);
        setPendingBase(reconciled.pendingBase);
        setDismissedAt(null);
        onChange(edit.draft);
        applyCaretSelection(edit.selection.start, edit.selection.end);
        return true;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const selected = formulaRefForSelection(ranges, sel);
      if (selected) {
        event.preventDefault();
        event.stopPropagation();
        setDismissedAt(null);
        applyCaretSelection(selected.propertyStart, selected.propertyStart);
        return true;
      }
    }
    return false;
  }, [formulaContext, value, formulaCtx, formulaBindings, pendingBase, applyCaretSelection, clearFormulaBase, onChange]);

  const handleKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isImeConfirm(event) || event.nativeEvent.isComposing || composing) return;
    if (menuOpen) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        menuRef.current?.moveHighlight(event.key === 'ArrowDown' ? 1 : -1);
        requestAnimationFrame(() => syncAria());
        return;
      }
      if (((event.key === 'Enter') || event.key === 'Tab') && !event.shiftKey) {
        const activated = menuRef.current?.activateHighlighted();
        if (activated) {
          event.preventDefault();
          event.stopPropagation();
          requestAnimationFrame(() => syncAria());
          return;
        }
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        return;
      }
    }
    if (handleFormulaKeyDown(event)) return;
    if (!formulaContext) {
      const el = event.currentTarget;
      const sel = selectionOf(el);
      if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !event.altKey && !event.ctrlKey && !event.metaKey) {
        const next = arrowMentionSelection(value, sel.start, sel.end, event.key, event.shiftKey, mentionBindings);
        if (next) {
          event.preventDefault();
          event.stopPropagation();
          applyCaretSelection(next.start, next.end, event.shiftKey ? (event.key === 'ArrowLeft' ? 'backward' : 'forward') : 'none');
          return;
        }
      }
      if (event.key === 'Backspace' || event.key === 'Delete') {
        const edit = editMention(value, sel.start, sel.end, event.key, mentionBindings);
        if (edit) {
          event.preventDefault();
          event.stopPropagation();
          setMentionBindings(edit.bindings);
          setDismissedAt(null);
          onChange(edit.text);
          applyCaretSelection(edit.caret, edit.caret);
          setStatus(edit.removed ? 'Reference removed.' : '');
          return;
        }
      }
      void mentionRanges;
    } else if (event.key === 'Escape' && error) {
      setError('');
      setStatus('');
    }
  }, [composing, menuOpen, closeMenu, syncAria, handleFormulaKeyDown, formulaContext, value, mentionBindings, applyCaretSelection, onChange, error]);

  return {
    menuRef,
    menuOpen,
    menuView,
    selectMenuItem,
    closeMenu,
    handleKeyDown,
    handleChange,
    handlePaste,
    handleCompositionStart,
    handleCompositionEnd,
    error,
    status,
    submit,
    mentionBindings,
    formulaContext,
    caret,
    listboxId,
    activeDescendantId,
  };
}
