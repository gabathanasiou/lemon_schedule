import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PanelLeftClose, PanelLeftOpen, PanelTopOpen } from 'lucide-react';
import { TB_BTN_ICON } from '@gabriel/ui-kit';
import { usePersistState } from '../../lib/persist';
import { usePaneResize } from '../../lib/usePaneResize';
import { InspectorAction } from '../inspector';

const MODE_KEY = 'lemon_schedule_report_editor_mode';
const MIN = 240, MAX = 480;

export function DockInspectorButton({ onClick }: { onClick: () => void }) {
  return (
    <InspectorAction title="Dock inspector" onClick={onClick} className={TB_BTN_ICON}>
      <PanelLeftOpen className="size-3.5" />
    </InspectorAction>
  );
}

export function useInspectorMode() {
  const [floating, setFloating] = useState(() => {
    try { return localStorage.getItem(MODE_KEY) === 'floating'; } catch { return false; }
  });
  const [rail, setRail] = usePersistState('lemon_schedule_report_rail', { open: true, width: 300 });
  const actions = useRef<HTMLDivElement>(null);
  const restore = useRef(false);

  useEffect(() => {
    try {
      if (localStorage.getItem('lemon_schedule_report_rail_v2')) return;
      localStorage.setItem('lemon_schedule_report_rail_v2', '1');
    } catch { return; }
    // Migrate the old default without overriding a subsequent manual resize.
    setRail(prev => prev.width === 360 ? { ...prev, width: 300 } : prev);
  }, [setRail]);

  useLayoutEffect(() => {
    if (!restore.current) return;
    restore.current = false;
    actions.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [floating, rail.open]);

  const toggle = () => {
    restore.current = true;
    setFloating(!floating);
    try { localStorage.setItem(MODE_KEY, floating ? 'toolbar' : 'floating'); } catch { /* session only */ }
  };
  const toggleRail = () => {
    restore.current = true;
    setRail(prev => ({ ...prev, open: !prev.open }));
  };
  const controls = (
    <div ref={actions} className="flex shrink-0 items-center gap-1">
      {floating ? <DockInspectorButton onClick={toggle} /> : rail.open ? (
        <>
          <InspectorAction title="Float inspector" onClick={toggle} className={TB_BTN_ICON}>
            <PanelTopOpen className="size-3.5" />
          </InspectorAction>
          <InspectorAction title="Hide inspector" onClick={toggleRail} className={TB_BTN_ICON}>
            <PanelLeftClose className="size-3.5" />
          </InspectorAction>
        </>
      ) : (
        <InspectorAction title="Show inspector" onClick={toggleRail} className={TB_BTN_ICON}>
          <PanelLeftOpen className="size-4" />
        </InspectorAction>
      )}
    </div>
  );
  return { floating, toggle, controls, rail, setRail };
}

export function InspectorRail({ inspector, children, palette }: {
  inspector: ReturnType<typeof useInspectorMode>;
  children: React.ReactNode;
  palette: React.ReactNode;
}) {
  const { floating, controls, rail, setRail } = inspector;
  const width = Math.max(MIN, Math.min(MAX, rail.width));
  const resize = (w: number) => setRail(p => ({ ...p, width: Math.max(MIN, Math.min(MAX, w)) }));
  const drag = usePaneResize({ width, min: MIN, max: MAX, edge: 'right', onChange: resize });
  const hidden = !floating && !rail.open;
  return (
    <div className="relative flex shrink-0 flex-col border-r border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)]"
      style={{ width: hidden ? 44 : floating ? 188 : width, maxWidth: '70%' }}>
      {hidden ? <div className="flex justify-center pt-2">{controls}</div> :
        !floating && children ? <aside className="flex min-h-0 flex-1 flex-col">{children}</aside> : (
          <>
            <div className="flex items-center justify-between border-b border-[color:var(--ui-border)] px-3 py-2">
              <span className="text-xs font-semibold">Palette</span>
              {controls}
            </div>
            {palette}
          </>
        )}
      {!hidden && !floating && (
        <div role="separator" aria-orientation="vertical" aria-label="Resize inspector" tabIndex={0}
          aria-valuenow={width} aria-valuemin={MIN} aria-valuemax={MAX} aria-valuetext={`${width} pixels`}
          onPointerDown={drag}
          onKeyDown={e => {
            if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
            e.preventDefault();
            e.stopPropagation();
            resize(width + (e.key === 'ArrowLeft' ? -16 : 16));
          }}
          className="absolute inset-y-0 right-0 z-10 w-1.5 translate-x-1/2 cursor-col-resize touch-none hover:bg-blue-400/40 focus-visible:bg-blue-400/60"
        />
      )}
    </div>
  );
}
