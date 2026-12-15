import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCurrentDocument, useCurrentWindow, usePortalTarget } from '../lib/popoutTarget';

export interface CellActionChoice {
  id: string;
  label: string;
  onSelect: () => void;
}

export interface CellActionChooserProps {
  /** Viewport rect of the cell that opened the chooser. */
  anchor: { left: number; top: number; width: number; height: number };
  actions: CellActionChoice[];
  /** `restoreFocus` = true only for keyboard dismissal (Escape) so focus goes
   *  back to the grid canvas; outside click keeps focus where the user clicked. */
  onClose: (restoreFocus: boolean) => void;
}

const MARGIN = 8;
const GAP = 4;

/**
 * Small keyboard-navigable chooser for cells with MULTIPLE painted actions
 * (Alt/Option+Enter). One terse menu row per action label; ↑/↓ move, Enter or
 * Space runs the focused action, Escape closes and returns focus to the grid.
 * Pointer hover/click work too; it closes on outside pointerdown and on
 * scroll/resize so it never lingers detached from its cell.
 */
export function CellActionChooser({ anchor, actions, onClose }: CellActionChooserProps) {
  const portalTarget = usePortalTarget();
  const currentDocument = useCurrentDocument();
  const currentWindow = useCurrentWindow();
  const menuRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const compute = useCallback(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const win = currentWindow ?? (typeof window !== 'undefined' ? window : null);
    if (!win) return;
    const rect = menu.getBoundingClientRect();
    let left = anchor.left;
    let top = anchor.top + anchor.height + GAP;
    if (top + rect.height > win.innerHeight - MARGIN) {
      const above = anchor.top - GAP - rect.height;
      top = above >= MARGIN ? above : win.innerHeight - rect.height - MARGIN;
    }
    if (left + rect.width > win.innerWidth - MARGIN) left = win.innerWidth - rect.width - MARGIN;
    left = Math.max(MARGIN, left);
    top = Math.max(MARGIN, Math.min(top, win.innerHeight - rect.height - MARGIN));
    setPos(prev => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
  }, [anchor, currentWindow]);

  useLayoutEffect(() => {
    compute();
    const raf = requestAnimationFrame(() => itemRefs.current[0]?.focus());
    return () => cancelAnimationFrame(raf);
  }, [compute]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.focus();
  }, [activeIndex]);

  useEffect(() => {
    const doc = currentDocument ?? (typeof document !== 'undefined' ? document : null);
    const win = currentWindow ?? doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    const onPointerDown = (e: PointerEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      onCloseRef.current(false);
    };
    const hide = () => onCloseRef.current(false);
    doc?.addEventListener('pointerdown', onPointerDown, true);
    win?.addEventListener('scroll', hide, true);
    win?.addEventListener('resize', hide);
    return () => {
      doc?.removeEventListener('pointerdown', onPointerDown, true);
      win?.removeEventListener('scroll', hide, true);
      win?.removeEventListener('resize', hide);
    };
  }, [currentDocument, currentWindow]);

  const move = (delta: number) => {
    setActiveIndex(prev => (prev + delta + Math.max(1, actions.length)) % Math.max(1, actions.length));
  };
  const choose = (index: number) => {
    const action = actions[index];
    if (action) action.onSelect();
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Cell actions"
      data-cell-action-chooser
      style={{ position: 'fixed', left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      className="z-[99998] min-w-[180px] max-w-xs rounded-md border border-[color:var(--ui-border-strong)] bg-[var(--ui-panel-bg)] py-1 shadow-lg"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown') {
          e.preventDefault(); e.stopPropagation(); move(1); return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault(); e.stopPropagation(); move(-1); return;
        }
        if (e.key === 'Home') {
          e.preventDefault(); e.stopPropagation(); setActiveIndex(0); return;
        }
        if (e.key === 'End') {
          e.preventDefault(); e.stopPropagation(); setActiveIndex(Math.max(0, actions.length - 1)); return;
        }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault(); e.stopPropagation(); choose(activeIndex); return;
        }
        if (e.key === 'Escape') {
          e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation?.(); onCloseRef.current(true); return;
        }
        if (e.key === 'Tab') {
          e.preventDefault(); e.stopPropagation();
        }
      }}
    >
      {actions.map((action, index) => (
        <button
          key={action.id}
          ref={el => { itemRefs.current[index] = el; }}
          type="button"
          role="menuitem"
          data-cell-action-option={action.id}
          tabIndex={index === activeIndex ? 0 : -1}
          onMouseEnter={() => setActiveIndex(index)}
          onClick={() => choose(index)}
          className={`flex w-full items-center px-2.5 py-1.5 text-left text-xs text-[color:var(--ui-text-strong)] ${index === activeIndex ? 'bg-[var(--ui-item-hover-bg)]' : ''}`}
        >
          {action.label}
        </button>
      ))}
    </div>,
    portalTarget ?? currentDocument?.body ?? document.body,
  );
}

export default CellActionChooser;
