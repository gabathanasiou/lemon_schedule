/** Inline grouped suggestion panel for the Violet composer (RM-522/523).
 * Reuses the kit SearchMenu (FormulaField pattern); the composer input owns
 * focus and keys. */
import type { RefObject } from 'react';
import { SearchMenu, type SearchMenuHandle } from '@gabriel/ui-kit';
import type { VioletComposerMenuView } from './useVioletMentions';

export interface VioletMentionMenuProps {
  open: boolean;
  view: VioletComposerMenuView | null;
  anchorRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<SearchMenuHandle | null>;
  onSelect: (id: string) => void;
  onClose: () => void;
}

export default function VioletMentionMenu({ open, view, anchorRef, menuRef, onSelect, onClose }: VioletMentionMenuProps) {
  if (!open || !view) return null;
  const browseAll = view.mode === 'property';
  return (
    <SearchMenu
      key={view.mode}
      ref={menuRef}
      mode="inline"
      theme="dark"
      hideTrigger
      open
      anchorRef={anchorRef}
      placeholder={view.mode === 'action' ? 'Actions' : 'Suggestions'}
      items={view.items}
      groups={view.groups}
      browseAll={browseAll}
      browseExpanded={!browseAll}
      expandableGroups={false}
      groupExpandMode="multiple"
      highlightOnOpen={view.mode !== 'field' || !view.queryEmpty}
      query={view.query}
      panelWidth="min(440px, calc(100vw - 24px))"
      maxMenuHeight={280}
      onSelect={item => onSelect(item.id)}
      onClose={onClose}
      renderItem={item => {
        const detail = view.items.find(candidate => candidate.id === item.id)?.detail;
        return (
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {item.icon && <span className="shrink-0 opacity-80">{item.icon}</span>}
            <span className="min-w-0 flex-1 truncate" title={item.label}>{item.label}</span>
            {detail && (
              <span className="shrink-0 max-w-[48%] truncate text-xs opacity-70" title={detail}>{detail}</span>
            )}
          </span>
        );
      }}
    />
  );
}
