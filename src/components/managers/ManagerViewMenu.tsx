import React, { useMemo } from 'react';
import {
  GlideViewMenu,
  type GlideColumnSpec,
  type GlideColumnViewModel,
} from '@gabriel/ui-kit';
import { Check, CheckSquare, Columns3, Eye, Monitor, RotateCcw, Square, ZoomIn, ZoomOut } from 'lucide-react';
import DropdownSubmenu from '../DropdownSubmenu';
import DropdownItem from '../DropdownItem';
import DropdownDivider from '../DropdownDivider';
import { glideViewPresetList, resolveGlideMenuActivePresetId, useGlideColumnView } from '../../lib/glideColumnView';
import { useGlideColumnWidths } from '../../lib/glideColumns';
import { SS_FONT_SIZE_DEFAULT, useGlideSmoothScroll, useSpreadsheetFontSize } from '../../lib/persist';
import { IS_COARSE } from '../../lib/device';
import type { GlideColumnDef } from '../../lib/glideShell';

export interface ManagerViewChrome {
  presenceScope: string;
  model: GlideColumnViewModel;
  fontSize: number;
  setFontSize: (n: number) => void;
  smoothScroll: boolean;
  setSmoothScroll: (v: boolean) => void;
}

/** View → Display submenu shared by the kit GlideViewMenu and the narrow
 *  overflow menu: zoom + smooth scroll (the same rows as the Glide shell). */
export function ManagerDisplayItems({
  id,
  fontSize,
  setFontSize,
  smoothScroll,
  setSmoothScroll,
}: {
  id: string;
  fontSize: number;
  setFontSize: (n: number) => void;
  smoothScroll: boolean;
  setSmoothScroll: (v: boolean) => void;
}) {
  return (
    <DropdownSubmenu id={id} label="Display" icon={<Monitor className="w-3.5 h-3.5 shrink-0" />} width="w-48">
      <DropdownItem onClick={() => setFontSize(fontSize + 1.5)} keepOpen icon={<ZoomIn className="w-3.5 h-3.5" />}>
        Bigger
      </DropdownItem>
      <DropdownItem onClick={() => setFontSize(fontSize - 1.5)} keepOpen icon={<ZoomOut className="w-3.5 h-3.5" />}>
        Smaller
      </DropdownItem>
      <DropdownItem onClick={() => setFontSize(IS_COARSE ? 12.5 : SS_FONT_SIZE_DEFAULT)} keepOpen icon={<RotateCcw className="w-3.5 h-3.5" />}>
        Reset
      </DropdownItem>
      <DropdownDivider />
      <DropdownItem
        onClick={() => setSmoothScroll(!smoothScroll)}
        keepOpen
        icon={smoothScroll ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
      >
        Smooth scroll
      </DropdownItem>
    </DropdownSubmenu>
  );
}

/** Wide-toolbar View menu: the shared kit GlideViewMenu (columns, presets,
 *  widths) plus the Display submenu. Copy lives once in the toolbar. */
export function ManagerViewMenu({ chrome, testId, label = 'View' }: { chrome: ManagerViewChrome; testId?: string; label?: string }) {
  return (
    <GlideViewMenu
      testId={testId}
      model={chrome.model}
      align="right"
      theme="light"
      label={label}
      presenceAnchor={`toolbar:${chrome.presenceScope}:view`}
      extraItems={(
        <ManagerDisplayItems
          id={`manager-view-display-${chrome.presenceScope}`}
          fontSize={chrome.fontSize}
          setFontSize={chrome.setFontSize}
          smoothScroll={chrome.smoothScroll}
          setSmoothScroll={chrome.setSmoothScroll}
        />
      )}
    />
  );
}

/** Narrow overflow View submenu: the same column-view actions inside More so
 *  the toolbar needs no horizontal scroll. Manage columns… opens the shared
 *  kit dialog (owned by the toolbar). */
export function ManagerViewOverflowSubmenu({
  id,
  chrome,
  onManageColumns,
  onClose,
}: {
  id: string;
  chrome: ManagerViewChrome;
  onManageColumns: () => void;
  onClose: () => void;
}) {
  const { model } = chrome;
  const activePresetId = resolveGlideMenuActivePresetId(model);
  const presets = useMemo(() => glideViewPresetList(model.presets), [model.presets]);
  const closeAfter = (fn: () => void) => () => { fn(); onClose(); };
  return (
    <DropdownSubmenu id={id} label="View" icon={<Eye className="w-3.5 h-3.5" />} width="w-64">
      <DropdownItem icon={<Columns3 className="w-3.5 h-3.5" />} onClick={() => { onClose(); onManageColumns(); }}>
        Manage columns…
      </DropdownItem>
      <DropdownItem
        icon={<Eye className="w-3.5 h-3.5" />}
        disabled={model.resolved.hiddenCount === 0 && model.resolved.layout.mode === 'all'}
        onClick={closeAfter(() => model.showAll())}
      >
        Show all columns
      </DropdownItem>
      <DropdownItem
        icon={<RotateCcw className="w-3.5 h-3.5" />}
        onClick={closeAfter(() => { model.resetOrder(); if (model.canResetWidths) model.resetWidths(); })}
      >
        {model.canResetWidths ? 'Reset order & widths' : 'Reset order'}
      </DropdownItem>
      <DropdownDivider />
      <DropdownSubmenu id={`${id}-column-views`} label="Column views" width="w-64">
        {presets.map(preset => {
          const active = activePresetId === preset.id;
          return (
            <DropdownItem
              key={preset.id}
              selected={active}
              onClick={closeAfter(() => model.applyPreset(preset.id))}
              trailing={active ? <Check className="w-3.5 h-3.5 shrink-0" /> : undefined}
            >
              {preset.name}
            </DropdownItem>
          );
        })}
      </DropdownSubmenu>
      <DropdownDivider />
      <ManagerDisplayItems
        id={`${id}-display`}
        fontSize={chrome.fontSize}
        setFontSize={chrome.setFontSize}
        smoothScroll={chrome.smoothScroll}
        setSmoothScroll={chrome.setSmoothScroll}
      />
    </DropdownSubmenu>
  );
}

/** Classic-view View chrome: reads/writes the SAME personal Glide column
 *  layout, widths and display prefs as the Glide shell, so the View menu is
 *  identical in both views and the next Glide mount picks the changes up. */
export function useManagerClassicViewChrome({
  columnDefs,
  widthStorageKey,
  presenceScope,
  projectId,
}: {
  columnDefs: GlideColumnDef[];
  widthStorageKey: string;
  presenceScope: string;
  projectId: string;
}): ManagerViewChrome {
  const [columnWidths, , resetColumnWidths, setAllColumnWidths] = useGlideColumnWidths(
    `lemon_schedule_glide_${widthStorageKey}_cols_${projectId}`,
  );
  const columnSpecs = useMemo<GlideColumnSpec[]>(() => {
    const managed = columnDefs.filter(c => c.key !== 'actions');
    const firstIdentity = managed.find(c => c.identity !== false)?.key;
    return managed.map(c => ({
      key: c.key,
      label: c.label || c.key,
      group: c.group ?? 'Columns',
      identity: c.identity ?? c.key === firstIdentity,
      locked: c.locked ?? false,
      defaultWidth: c.width,
      defaultVisible: c.defaultVisible,
      priority: c.priority,
      description: c.description,
    }));
  }, [columnDefs]);
  const model = useGlideColumnView({
    gridKey: presenceScope,
    projectId,
    specs: columnSpecs,
    widths: columnWidths,
    setWidths: setAllColumnWidths,
    resetWidths: resetColumnWidths,
  });
  const [fontSize, setFontSize] = useSpreadsheetFontSize(IS_COARSE ? 12.5 : undefined);
  const [smoothScroll, setSmoothScroll] = useGlideSmoothScroll();
  return { presenceScope, model, fontSize, setFontSize, smoothScroll, setSmoothScroll };
}
