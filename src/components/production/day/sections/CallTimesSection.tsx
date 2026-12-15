import React, { useMemo } from 'react';
import { Clock, X } from 'lucide-react';
import type { GridCell } from '@glideapps/glide-data-grid';
import type { DaySectionProps } from '../daySectionTypes';
import { getCallTimeSettings } from '../../../../lib/callTimes';
import { CAT_ICONS, getCustomIcon, getLabel } from '../../../../lib/categories';
import { setDayExtraElement } from '../../../../lib/dayMeta';
import type { DayElementEntry } from '../../../../lib/dayView';
import DayTimesGlide from '../DayTimesGlide';
import DayElementAddMenu from '../DayElementAddMenu';
import InlineGlideTable, { type InlineGlideColumn } from '../../../InlineGlideTable';
import { ContextMenuItem } from '../../../ContextMenu';
import { createDayTimesTheme } from '../../../../lib/glideTheme';
import { doodCellStyle, doodCellText } from '../../../../lib/doodCells';
import { textCell } from '../../../../lib/glideCells';

/**
 * Call Times (item 99/101/107): the single per-category element view on a day.
 * Categories WITH configured call stages render one Day Times Glide grid (ID |
 * Character | SWF | <stage columns>) — editable, the same stage chain the call
 * sheet prints. Categories WITHOUT stages still list their elements in the SAME
 * inline-Glide style, read-only (ID | Name | SWF | Scene | Call), so no
 * breakdown category disappears: the SWF cell carries the element's DOOD-style
 * start/work/finish letter for the day; Scene + Call are its first appearance.
 */
const FALLBACK_EDITABLE = new Set<string>();

/** The stage-less fallback — a read-only inline Glide grid (roadmap 107), so
 *  every category panel reads in the spreadsheet language, never the old HTML
 *  table. Item 164: a row added to the day (no scene) can be removed from its
 *  context menu. */
const FallbackElementGrid: React.FC<{ entries: DayElementEntry[]; presenceScope?: string; onEditCallTimesSettings?: () => void; onRemoveExtra?: (key: string) => void }> = ({ entries, presenceScope, onEditCallTimesSettings, onRemoveExtra }) => {
  const isCast = entries[0]?.category === 'cast';
  const rows = useMemo(() => entries.map(e => ({
    key: e.key,
    id: e.boardId || '',
    name: e.boardId ? `${e.boardId}. ${e.name}` : e.name,
    artiste: e.performer || '',
    swf: e.dood || '',
    scene: e.firstScene ? String(e.firstScene) : '',
    call: e.firstCallTime || '',
  })), [entries]);

  const columns: InlineGlideColumn[] = useMemo(() => [
    { key: 'id', label: 'ID', width: 56, align: 'center' },
    { key: 'name', label: 'Name', width: 220 },
    ...(isCast ? [{ key: 'artiste', label: 'Artiste', width: 180 } as InlineGlideColumn] : []),
    { key: 'swf', label: 'SWF', width: 56, align: 'center' },
    { key: 'scene', label: 'Scene', width: 70, align: 'center' },
    { key: 'call', label: 'Call', width: 96, align: 'center' },
  ], [isCast]);

  const getCellContent = (col: InlineGlideColumn, row: Record<string, string>): GridCell => {
    if (col.key === 'swf') {
      const letter = row.swf;
      return textCell(letter, {
        readonly: true,
        allowOverlay: false,
        align: 'center',
        cursor: 'default',
        displayData: doodCellText(letter),
        themeOverride: { textDark: doodCellStyle(letter).fg },
      });
    }
    if (col.key === 'call') {
      return textCell(row.call, { readonly: true, allowOverlay: false, align: 'center', cursor: 'default', themeOverride: { textDark: '#52525b' } });
    }
    if (col.key === 'scene' || col.key === 'id') {
      return textCell(row[col.key], { readonly: true, allowOverlay: false, align: 'center', cursor: 'default', themeOverride: { textDark: '#a1a1aa' } });
    }
    return textCell(row[col.key] || '', { readonly: true, allowOverlay: false, cursor: 'default', themeOverride: { textDark: '#52525b' } });
  };

  return (
    <InlineGlideTable
      columns={columns}
      rows={rows}
      getCellContent={getCellContent}
      onCommit={() => {}}
      editableKeys={FALLBACK_EDITABLE}
      readOnly
      presenceScope={presenceScope}
      viewKey={false}
      selectionKey={presenceScope ?? `elements:${entries[0]?.category ?? 'unknown'}`}
      createTheme={createDayTimesTheme}
      rowMenuItems={onRemoveExtra ? (rowIndex, close) => {
        const entry = entries[rowIndex];
        if (!entry?.added) return null;
        return (
          <ContextMenuItem
            onClick={() => { close(); onRemoveExtra(entry.key); }}
            icon={<X className="w-3.5 h-3.5" />}
          >
            Remove from day
          </ContextMenuItem>
        );
      } : undefined}
      headerMenuItems={onEditCallTimesSettings ? close => (
        <ContextMenuItem
          onClick={() => { close(); onEditCallTimesSettings(); }}
          icon={<Clock className="w-3.5 h-3.5" />}
        >
          Edit Call Time Stages…
        </ContextMenuItem>
      ) : undefined}
    />
  );
};

const CallTimesSection: React.FC<DaySectionProps> = ({ day, project, patchMeta, readOnly, actions }) => {
  const settings = useMemo(() => getCallTimeSettings(project), [project]);

  const presentCategories = useMemo(() => {
    const cats: string[] = [];
    if (day.cast.length) cats.push('cast');
    for (const k of Object.keys(day.elements)) if ((day.elements[k] || []).length) cats.push(k);
    // Categories WITH call stages (the editable grids) sort above the
    // stage-less DOOD fallback lists — the people with real call times are the
    // ones you need first.
    const staged = (c: string) => (settings.categoryStages[c] || []).length > 0;
    return [...cats.filter(staged), ...cats.filter(c => !staged(c))];
  }, [day, settings]);

  const categoryLabel = (key: string) => getLabel(key, key, project.categoryLabels);
  const iconFor = (key: string) => {
    const custom = (project.customCategories || []).find(c => c.key === key);
    if (custom?.icon) return getCustomIcon(custom.icon);
    return CAT_ICONS[key] || Clock;
  };

  const addElement = (category: string, key: string) =>
    patchMeta({ extraElements: setDayExtraElement(day.meta.extraElements, category, key, true) });
  const removeElement = (category: string, key: string) =>
    patchMeta({ extraElements: setDayExtraElement(day.meta.extraElements, category, key, false) });

  // Item 164: the add control stays available even on a day with nothing
  // scheduled — that is exactly the fitting / agency-day case.
  const addMenu = readOnly ? null : <DayElementAddMenu day={day} project={project} onAdd={addElement} />;

  if (presentCategories.length === 0) {
    return (
      <div className="space-y-2">
        {addMenu}
        <p className="text-xs text-[color:var(--ui-text-faint)]">No elements on this day.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {addMenu}
      {presentCategories.map(category => {
        const Icon = iconFor(category);
        const stageKeys = settings.categoryStages[category] || [];
        const stageDefs = settings.stages.filter(s => stageKeys.includes(s.key));
        const entries: DayElementEntry[] = category === 'cast' ? day.cast : (day.elements[category] || []);
        return (
          <div key={category} className="rounded-lg border border-[color:var(--ui-border)] overflow-hidden bg-[var(--ui-panel-bg)]">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[var(--ui-card-band)] border-b border-[color:var(--ui-border)]">
              <Icon className="w-3.5 h-3.5 text-[color:var(--ui-text-muted)]" />
              <span className="text-[11px] font-semibold text-[color:var(--ui-text)]">{categoryLabel(category)}</span>
              <span className="text-[10px] text-[color:var(--ui-text-faint)]">{entries.length}</span>
              {stageDefs.length > 0
                ? <span className="ml-auto text-[10px] text-[color:var(--ui-text-faint)]">Hint: 7:30 · 730 · -1h</span>
                : <span className="ml-auto text-[10px] text-[color:var(--ui-text-faint)]">no call stages — DOOD + first scene</span>}
            </div>
            {stageDefs.length > 0 ? (
              <DayTimesGlide
                day={day}
                category={category}
                patchMeta={patchMeta}
                project={project}
                readOnly={readOnly}
                onEditCallTimesSettings={actions.openCallTimesSettings}
                onRemoveExtra={removeElement ? key => removeElement(category, key) : undefined}
                presenceScope={`day:${day.sectionIndex}:times:${category}`}
              />
            ) : (
              <FallbackElementGrid
                entries={entries}
                presenceScope={`day:${day.sectionIndex}:elements:${category}`}
                onEditCallTimesSettings={actions.openCallTimesSettings}
                onRemoveExtra={removeElement ? key => removeElement(category, key) : undefined}
              />
            )}
          </div>
        );
      })}
      <p className="text-[11px] text-[color:var(--ui-text-faint)]">
        Categories with call stages show the editable chain (override a cell to pin it — amber). Categories without
        stages list each element with its DOOD start/work/finish letter and first scene + call time. Added elements
        (a fitting, an agency day) have no scene and anchor on the day's call time.
      </p>
    </div>
  );
};

export const CallTimesIcon = Clock;

export default CallTimesSection;
