import React, { useMemo } from 'react';
import { Scene, ScheduleRow, CastMember, CustomCategoryDef, NonShootDate } from '../../types';
import { DEFAULT_CATEGORY_LABELS } from '../../store';
import { BASE_PRINT_RESET } from './shared/basePrintCss';
import { buildNonShootSet, computeRowData } from '../../lib/daybreakUtils';
import { buildElementBreakdownRows } from '../../lib/elementBreakdown';
import { naturalSortSceneStrings } from '../../lib/utils';

const CSS = `
${BASE_PRINT_RESET}
@page { size: portrait; margin: 10mm 12mm; }
.eb-root {
  font-family: Helvetica, sans-serif;
  font-size: 8pt; line-height: 1.3; color: #000; width: 100%; background: #fff;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.eb-title { display: flex; justify-content: space-between; border-bottom: 1pt solid #999; padding-bottom: 4pt; margin-bottom: 8pt; }
.eb-title-left { font-weight: 700; font-size: 10pt; }
.eb-title-center { text-align: center; text-transform: uppercase; font-weight: 700; font-size: 10pt; }
.eb-title-right { text-align: right; font-weight: 700; font-size: 10pt; }
.eb-cat-header { font-weight: 700; font-size: 9pt; margin-top: 10pt; margin-bottom: 3pt; }
.eb-table { width: 100%; border-collapse: collapse; margin-bottom: 2pt; }
.eb-table th, .eb-table td { border: 1px solid #999; padding: 1.5pt 3pt; vertical-align: middle; text-align: left; font-size: 8pt; }
.eb-table th { background: #f5f5f5; text-align: center; font-size: 7pt; font-weight: 700; }
.eb-name { font-weight: 600; }
.eb-pages { width: 36pt; text-align: center; }
.eb-total { font-size: 7.5pt; border-top: 1px solid #999; padding: 2pt 0; margin-bottom: 8pt; text-align: right; }
.eb-footer { font-size: 7pt; color: #666; margin-top: 6pt; }
`;

interface ElementBreakdownProps {
  title: string;
  scenes: Scene[];
  rows: ScheduleRow[];
  productionStart?: string;
  nonShootDates?: NonShootDate[];
  castMembers: CastMember[];
  /** Element registry per category — only the Board ID lookup (roadmap 305). */
  breakdownElements?: Record<string, { id: string; name: string; boardId?: string }[]>;
  customCategories: CustomCategoryDef[];
  category: string;
}

function getCategoryLabel(key: string, customCategories: CustomCategoryDef[]): string {
  const builtin = DEFAULT_CATEGORY_LABELS[key];
  if (builtin) return builtin;
  const custom = customCategories.find(c => c.key === key);
  return custom?.label || key;
}

const ElementBreakdown: React.FC<ElementBreakdownProps> = ({ title, scenes, rows, productionStart, nonShootDates, castMembers, breakdownElements, customCategories, category }) => {
  const now = new Date();
  const genStr = now.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' });
  const catLabel = getCategoryLabel(category, customCategories);

  const { elements, sectionMeta } = useMemo(() => {
    const containerRows = rows
      .filter(r => r.containerId != null && r.containerId !== -1)
      .sort((a, b) => {
        if ((a.containerId || 0) !== (b.containerId || 0)) return (a.containerId || 0) - (b.containerId || 0);
        return a.order - b.order;
      });
    const startDate = productionStart || new Date().toISOString().slice(0, 10);
    const nonShootSet = buildNonShootSet(nonShootDates);
    const firstDaybreak = containerRows.find(r => r.type === 'DAYBREAK');
    const callTimeBase = firstDaybreak?.daybreakCallTime || '08:00';
    const { sections, sectionDateMap, sectionLabelMap } = computeRowData(
      containerRows, scenes, startDate, nonShootSet, callTimeBase,
    );
    const sceneToSection = new Map<string, number>();
    for (const section of sections) {
      for (const row of section.rows) {
        if (row.type === 'SCENE' && row.sceneId) sceneToSection.set(row.sceneId, section.index);
      }
    }
    const formatSectionDate = (sectionIndex: number): string => {
      const d = sectionDateMap.get(sectionIndex);
      const label = sectionLabelMap.get(sectionIndex) || `Section ${sectionIndex + 1}`;
      if (!d) return `${label} (no date)`;
      const dt = new Date(d + 'T00:00:00');
      if (isNaN(dt.getTime())) return `${label} (no date)`;
      return `${label} (${dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`;
    };
    const builtRows = buildElementBreakdownRows({
      scenes,
      category,
      project: { castMembers, breakdownElements, customCategories },
      placement: {
        sceneToSection,
        hasSectionDate: (index) => !!sectionDateMap.get(index),
        formatSectionDate,
      },
    });
    const meta = new Map<number, { chronoDay: number; date: string }>();
    for (const section of sections) meta.set(section.index, { chronoDay: section.chronoDay, date: section.date });
    return { elements: builtRows, sectionMeta: meta };
  }, [scenes, rows, productionStart, nonShootDates, castMembers, breakdownElements, customCategories, category]);

  const formatDateCell = (iso: string): string => {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
  };

  return (
    <div className="eb-root">
      <style>{CSS}</style>
      <div className="eb-title">
        <div className="eb-title-left">{title}</div>
        <div className="eb-title-center">{catLabel} Breakdown</div>
        <div className="eb-title-right">{genStr}</div>
      </div>

      {elements.map((el, ei) => {
        const detailScenes = [...el.scenes].sort((a, b) => {
          if (a.placed !== b.placed) return a.placed ? -1 : 1;
          const sa = a.sectionIndex ?? Number.MAX_SAFE_INTEGER;
          const sb = b.sectionIndex ?? Number.MAX_SAFE_INTEGER;
          if (sa !== sb) return sa - sb;
          return naturalSortSceneStrings(a.sceneNumber, b.sceneNumber);
        });

        return (
          <div key={el.key}>
            <div className="eb-cat-header">{el.name}</div>
            <table className="eb-table">
              <caption className="sr-only">Element breakdown</caption>
              <thead>
                <tr>
                  <th scope="col" style={{width:'24pt'}}>Scene</th>
                  <th scope="col" style={{width:'100pt'}}>Set</th>
                  <th scope="col" style={{width:'24pt'}}>I/E</th>
                  <th scope="col" style={{width:'30pt'}}>D/N</th>
                  <th scope="col" className="eb-pages">Pages</th>
                  <th scope="col" style={{width:'48pt'}}>Shoot Day</th>
                  <th scope="col">Date</th>
                </tr>
              </thead>
              <tbody>
                {detailScenes.map(s => {
                  const meta = s.sectionIndex != null ? sectionMeta.get(s.sectionIndex) : undefined;
                  return (
                    <tr key={s.id}>
                      <td style={{textAlign:'center'}}>{s.sceneNumber}</td>
                      <td>{s.set}</td>
                      <td style={{textAlign:'center'}}>{s.intExt}</td>
                      <td style={{textAlign:'center'}}>{s.dayNight}</td>
                      <td className="eb-pages">{s.pageCount ? `${s.pageCount} pgs` : ''}</td>
                      <td style={{textAlign:'center'}}>{s.placed ? (meta?.chronoDay !== undefined ? meta.chronoDay : '—') : 'Unscheduled'}</td>
                      <td>{s.placed ? formatDateCell(meta?.date || '') : 'Not on the schedule'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div className="eb-total">
              Scenes: {el.sceneCount} | Pages: {el.pagesLabel} pgs | Shoot Days: {el.shootDayCount} | Scheduled: {el.scheduledCount} | Unscheduled: {el.unscheduledCount}
              {el.scheduledCount === 0 ? ' | Not on the schedule' : ''}
            </div>
            {ei < elements.length - 1 && <hr style={{border:'none', borderTop:'1px solid #999', margin:'8pt 0'}} />}
          </div>
        );
      })}

      <div className="eb-footer">{title} - {catLabel} Breakdown - {genStr}</div>
    </div>
  );
};

export default ElementBreakdown;
