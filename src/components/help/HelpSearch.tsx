/**
 * Shared Help search UI (RM-415): header SearchMenu trigger, in-modal
 * search field/results, File → Help fallback modal and result highlight.
 * Every surface reads the ONE searchHelp index — no second matching list.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CircleHelp, Search, X } from 'lucide-react';
import { inputCls, SearchMenu } from '@gabriel/ui-kit';
import type { SearchMenuGroup, SearchMenuItem } from '@gabriel/ui-kit';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import { searchHelp, type HelpSearchHit } from '../../lib/helpSearch';

export interface HelpOpenTarget {
  modal: 'Schedule' | 'Calendar' | 'Budget';
  tab: string;
  title: string;
  body: string;
  nonce: number;
}

/** Ranked hits scoped to one Help modal's sections and Dictionary tabs. */
export function searchModalHelp(modal: HelpOpenTarget['modal'], query: string): HelpSearchHit[] {
  const q = query.trim();
  return q ? searchHelp(q, { modal, scopeModal: modal, limit: 30 }) : [];
}

export function helpResultItems(hits: HelpSearchHit[], query: string): { items: SearchMenuItem[]; groups: SearchMenuGroup[] } {
  const groupMap = new Map<string, SearchMenuGroup>();
  const items: SearchMenuItem[] = hits.map(hit => {
    const groupKey = `${hit.modal}::${hit.tab}`;
    const groupLabel = hit.kind === 'wiki' ? `Wiki › ${hit.tab}` : `${hit.modal} Help › ${hit.tab}`;
    const detail = hit.kind === 'wiki' ? (hit.summary || hit.body) : hit.body;
    const existing = groupMap.get(groupKey);
    if (existing) existing.count = (existing.count || 0) + 1;
    else groupMap.set(groupKey, { key: groupKey, label: groupLabel, count: 1 });
    return {
      id: hit.id,
      label: hit.title,
      group: groupKey,
      detail,
      // SearchMenu runs its own tag filter over the items it receives; keep
      // every hit produced by the shared ranked index visible.
      keywords: `${query} ${hit.title} ${detail} ${hit.source}`,
    };
  });
  return { items, groups: [...groupMap.values()] };
}

/** Header trigger next to File: opens the kit SearchMenu inline field. */
export function HelpHeaderSearch({
  modal, onSelect,
}: {
  modal?: string;
  onSelect: (hit: HelpSearchHit) => void;
}) {
  const [active, setActive] = useState(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const hits = useMemo(() => {
    const q = query.trim();
    return q ? searchHelp(q, { modal, limit: 8 }) : [];
  }, [query, modal]);
  const model = useMemo(() => helpResultItems(hits, query.trim()), [hits, query]);
  useEffect(() => {
    if (!active) return;
    const input = wrapRef.current?.querySelector<HTMLInputElement>('input');
    input?.focus();
  }, [active]);
  const close = () => {
    setActive(false);
    setQuery('');
    setOpen(false);
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };
  if (!active) {
    return (
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setActive(true)}
        aria-label="Search Help"
        aria-haspopup="listbox"
        title="Search Help"
        data-help-search-open="true"
        className="flex items-center gap-1.5 rounded px-2 py-1.5 font-sans font-medium cursor-pointer select-none text-[color:var(--ui-text-muted)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-accent-header-hover)]"
      >
        <CircleHelp className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Help</span>
      </button>
    );
  }
  return (
    <div ref={wrapRef} className="w-[248px] shrink-0">
      <SearchMenu
        mode="inline"
        theme="dark"
        autoFocus
        leadingIcon={<Search className="w-3.5 h-3.5" />}
        placeholder="Search Help…"
        query={query}
        onQueryChange={setQuery}
        open={open && query.trim().length > 0}
        onOpenChange={setOpen}
        onClose={close}
        items={model.items}
        groups={model.groups}
        onSelect={(item) => {
          const hit = hits.find(candidate => candidate.id === item.id);
          if (hit) onSelect(hit);
        }}
        emptyTitle="No Help matches"
        emptyHint="Try a shortcut, control name, Dictionary term or how-to."
        panelWidth={420}
        panelMinWidth={320}
        maxMenuHeight={420}
        aria-label="Search Help"
      />
    </div>
  );
}

export function HelpSearchField({
  query, onQueryChange, resultCount, autoFocus = false,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  resultCount?: number;
  autoFocus?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);
  return (
    <div className="relative flex min-w-0 flex-1 items-center">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ui-text-faint)]" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query) {
            event.preventDefault();
            event.stopPropagation();
            onQueryChange('');
          }
        }}
        placeholder="Search Help…"
        aria-label="Search Help"
        data-help-search-input="true"
        className={`${inputCls('sm')} w-full pl-8 pr-20`}
      />
      {query && (
        <span role="status" aria-live="polite" className="pointer-events-none absolute right-8 text-[10px] tabular-nums text-[color:var(--ui-text-faint)]">
          {resultCount ?? 0} result{(resultCount ?? 0) === 1 ? '' : 's'}
        </span>
      )}
      {query && (
        <button
          type="button"
          aria-label="Clear Help search"
          onClick={() => onQueryChange('')}
          className="absolute right-2 flex h-6 w-6 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-item-hover-bg)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function HelpSearchResults({
  query, hits, onSelect,
}: {
  query: string;
  hits: HelpSearchHit[];
  onSelect: (hit: HelpSearchHit) => void;
}) {
  if (!query.trim()) return null;
  if (hits.length === 0) {
    return (
      <div role="status" className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-4 py-6 text-center text-xs text-[color:var(--ui-text-muted)]">
        <p className="font-semibold text-[color:var(--ui-text-strong)]">No Help matches “{query.trim()}”.</p>
        <p className="mt-1">Try a shorter phrase, a shortcut key, or a term from the Dictionary.</p>
      </div>
    );
  }
  return (
    <div role="region" aria-label={`Help search results for ${query.trim()}`} className="space-y-1.5">
      {hits.map(hit => (
        <button
          key={hit.id}
          type="button"
          data-help-hit={hit.id}
          onClick={() => onSelect(hit)}
          className="block w-full rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 text-left transition-colors hover:bg-[var(--ui-item-hover-bg)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
        >
          <span className="flex items-baseline justify-between gap-3">
            <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{hit.title}</span>
            <span className="shrink-0 text-[10px] text-[color:var(--ui-text-faint)]">{hit.modal} Help › {hit.tab}</span>
          </span>
          <span className="mt-0.5 block text-[11px] leading-5 text-[color:var(--ui-text-muted)]">{hit.body}</span>
          <span className="mt-0.5 block text-[10px] text-[color:var(--ui-text-faint)]">{hit.source}</span>
        </button>
      ))}
    </div>
  );
}

/** Scroll the matching Help row/card into view and briefly highlight it. */
export function useHelpHighlight(
  modalName: HelpOpenTarget['modal'],
  target: { title: string; body: string; nonce: number } | null,
  onClear?: () => void,
) {
  const timerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    const highlight = () => {
      if (cancelled) return;
      const rows = Array.from(document.querySelectorAll<HTMLElement>('[data-help-row="true"]'));
      const row = rows.find(candidate =>
        candidate.closest('[data-help-modal]')?.getAttribute('data-help-modal') === modalName
        && candidate.dataset.helpTitle === target.title
        && candidate.dataset.helpBody === target.body);
      if (!row) return;
      row.setAttribute('data-help-highlighted', 'true');
      row.scrollIntoView({ block: 'center', behavior: 'smooth' });
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        row.removeAttribute('data-help-highlighted');
        onClear?.();
      }, 2200);
    };
    const frame = window.requestAnimationFrame(highlight);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [modalName, target?.nonce, onClear]);
}

/**
 * Shared in-modal search state: query/results, jump to a hit's tab, and
 * consume a header/fallback target (switch tab + highlight its row).
 */
export function useHelpModalSearch({
  open,
  modal,
  target,
  onTargetConsumed,
  onTabChange,
}: {
  open: boolean;
  modal: HelpOpenTarget['modal'];
  target?: HelpOpenTarget | null;
  onTargetConsumed?: () => void;
  onTabChange: (tabId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState<{ title: string; body: string; nonce: number } | null>(null);
  const hits = useMemo(() => searchModalHelp(modal, query), [modal, query]);
  useEffect(() => {
    if (!open || !target) return;
    onTabChange(target.tab.trim().toLowerCase());
    setQuery('');
    setHighlight({ title: target.title, body: target.body, nonce: target.nonce });
    onTargetConsumed?.();
  }, [open, target, onTargetConsumed, onTabChange]);
  useEffect(() => {
    if (!open) {
      setQuery('');
      setHighlight(null);
    }
  }, [open]);
  useHelpHighlight(modal, highlight, () => setHighlight(null));
  return { query, setQuery, hits, highlight, setHighlight };
}

/** File → Help → Search Help… fallback (coarse pointers and tight headers). */
export function HelpSearchModal({
  open, onClose, onSelect,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (hit: HelpSearchHit) => void;
}) {
  const [query, setQuery] = useState('');
  useEffect(() => { if (open) setQuery(''); }, [open]);
  const hits = useMemo(() => {
    const q = query.trim();
    return q ? searchHelp(q, { limit: 10 }) : [];
  }, [query]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Search Help"
      width="max-w-lg"
      footer={<ModalFooter><ModalFooterButton onClick={onClose}>Close</ModalFooterButton></ModalFooter>}
    >
      <div className="space-y-3 p-5">
        <HelpSearchField query={query} onQueryChange={setQuery} resultCount={hits.length} autoFocus />
        {query.trim() ? (
          <div className="max-h-[55vh] overflow-y-auto pr-1">
            <HelpSearchResults
              query={query}
              hits={hits}
              onSelect={(hit) => { setQuery(''); onSelect(hit); }}
            />
          </div>
        ) : (
          <p className="text-xs text-[color:var(--ui-text-muted)]">
            Search Help cards, shortcuts, the Dictionary, the Formula Book and wiki how-tos for any tab.
          </p>
        )}
      </div>
    </Modal>
  );
}
