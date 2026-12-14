import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { SearchMenu, TB_PICKER } from '@gabriel/ui-kit';
import type { SearchMenuEmptyAction, SearchMenuGroup, SearchMenuItem } from '@gabriel/ui-kit';
import { InspectorPickerTooltip } from '../inspector';

export interface ReportSearchTriggerProps {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  open?: boolean;
  fill?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}

export const ReportSearchTrigger: React.FC<ReportSearchTriggerProps> = ({
  label, onClick, disabled, className, ariaLabel, open, fill, ref,
}) => (
  <InspectorPickerTooltip content={ariaLabel || label} fill={fill}>
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel || label}
      aria-expanded={open}
      aria-haspopup="listbox"
      className={`flex items-center justify-between gap-1 ${className || TB_PICKER}`}
    >
      <span className="min-w-0 truncate">{label}</span>
      <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
    </button>
  </InspectorPickerTooltip>
);

export interface ReportSearchMenuProps {
  items: SearchMenuItem[];
  groups?: SearchMenuGroup[];
  label: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  selectedId?: string;
  placeholder: string;
  emptyHint?: string;
  panelWidth: number;
  maxMenuHeight: number;
  browseExpanded?: boolean;
  expandableGroups?: boolean;
  groupExpandMode?: 'multiple' | 'single';
  browseAll?: boolean;
  footerActions?: SearchMenuEmptyAction[];
  onSelect: (item: SearchMenuItem) => void;
}

export const ReportSearchMenu: React.FC<ReportSearchMenuProps> = ({
  items, groups, label, ariaLabel, className, disabled, selectedId, placeholder, emptyHint,
  panelWidth, maxMenuHeight, browseExpanded, expandableGroups, groupExpandMode, browseAll,
  footerActions, onSelect,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const pointerAway = useRef(false);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);
  const fill = !!className?.split(/\s+/).includes('w-full');

  useLayoutEffect(() => {
    const el = triggerRef.current;
    if (!el) return;
    const win = el.ownerDocument.defaultView;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width * 100) / 100;
      setWidth(prev => (prev === next ? prev : next));
    };
    measure();
    if (!win?.ResizeObserver) return;
    const ro = new win.ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const doc = triggerRef.current?.ownerDocument;
    if (!doc) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      const root = triggerRef.current?.closest('[data-search-menu]');
      if (root?.contains(target) || target.closest('[data-search-panel]')) return;
      pointerAway.current = true;
    };
    doc.addEventListener('pointerdown', onDown, true);
    return () => doc.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  const onClose = () => {
    const win = triggerRef.current?.ownerDocument.defaultView;
    win?.queueMicrotask(() => {
      if (!pointerAway.current) triggerRef.current?.focus({ preventScroll: true });
    });
  };

  return (
    <div className={`min-w-0${fill ? ' w-full [&>[data-search-menu]]:w-full! [&>[data-search-menu]>div:first-child]:w-full!' : ''}`}>
      <SearchMenu
        mode="expandable"
        theme="dark"
        items={items}
        groups={groups}
        selectedId={selectedId}
        placeholder={placeholder}
        emptyHint={emptyHint}
        panelWidth={panelWidth}
        maxMenuHeight={maxMenuHeight}
        browseExpanded={browseExpanded}
        expandableGroups={expandableGroups}
        groupExpandMode={groupExpandMode}
        browseAll={browseAll}
        footerActions={footerActions}
        collapsedWidth="auto"
        expandedWidth={width}
        onOpenChange={next => {
          if (next) pointerAway.current = false;
          setOpen(next);
        }}
        onClose={onClose}
        onSelect={onSelect}
        renderTrigger={({ toggle, open: isOpen }) => (
          <ReportSearchTrigger
            ref={triggerRef}
            label={label}
            ariaLabel={ariaLabel}
            onClick={toggle}
            open={isOpen}
            disabled={disabled}
            fill={fill}
            className={className || TB_PICKER}
          />
        )}
      />
    </div>
  );
};

export default ReportSearchTrigger;
