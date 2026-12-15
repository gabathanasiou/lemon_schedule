import type { Project, ReportBlock, ReportDesign, ReportTableColumn } from '../types';
import { cid } from './ribbonUtils';

/**
 * RM-361 Wave 0 — transient starter Daily Production Report design.
 * Uses only existing report blocks/fields plus the Daily Report fields added to
 * the days/crewOfDay registries. Never seeded into the project: Save as design
 * clones it into `project.reportDesigns` through the existing save flow.
 *
 * Wave 5 seam: replace the live `days` collection binding with a historical
 * `reportedDays` collection so a printed report resolves even after live day
 * rotation/deletion; for now the report's captured day summary/actuals come
 * from the saved DailyReport fields while crewOfDay remains live-scoped.
 */

function textBlock(text: string, extra: Partial<ReportBlock> = {}): ReportBlock {
  return { id: cid(), type: 'text', text, ...extra };
}

function tableBlock(collection: ReportBlock['collection'], fields: { field: string; width: number; align?: 'left' | 'center' | 'right' }[]): ReportBlock {
  const columns: ReportTableColumn[] = fields.map(f => ({ id: cid(), field: f.field, width: f.width, align: f.align }));
  return { id: cid(), type: 'table', collection, columns, showHeader: true, paddingV: 1, paddingH: 3 };
}

export function dailyProductionReportDesign(): ReportDesign {
  return {
    id: cid(),
    name: 'Daily Production Report',
    createdAt: Date.now(),
    page: 'landscape',
    blocks: [
      textBlock('{{title}} — Daily Production Report', { fontSize: 16, bold: true, align: 'center' }),
      {
        id: cid(),
        type: 'repeat',
        collection: 'days',
        gap: 10,
        children: [
          textBlock('{{dailyReportDayLabel}} · {{dailyReportDayDate}}', { fontSize: 13, bold: true, paddingV: 2 }),
          textBlock('{{dailyReportStatus}} · {{dailyReportPlanSource}}', { fontSize: 9, paddingV: 2 }),
          textBlock('Planned — call {{dailyReportGeneralCall}} · wrap {{dailyReportPlannedWrap}} · lunch {{dailyReportPlannedLunch}}', { fontSize: 10, paddingV: 2 }),
          textBlock('Actual — call {{dailyReportActualCall}} · wrap {{dailyReportActualWrap}} · lunch {{dailyReportActualLunch}} · on duty {{dailyReportActualSpan}}', { fontSize: 10, paddingV: 2 }),
          textBlock('Crew', { fontSize: 11, bold: true, paddingV: 6 }),
          tableBlock('crewOfDay', [
            { field: 'role', width: 16 },
            { field: 'crewName', width: 19 },
            { field: 'crewDepartment', width: 11 },
            { field: 'crewCallTime', width: 10, align: 'center' },
            { field: 'dailyReportCrewCall', width: 10, align: 'center' },
            { field: 'dailyReportCrewWrap', width: 10, align: 'center' },
            { field: 'dailyReportCrewBreak', width: 12, align: 'center' },
            { field: 'dailyReportCrewSpan', width: 12, align: 'center' },
          ]),
          textBlock('Notes: {{dailyReportNotes}}', { fontSize: 10, paddingV: 6 }),
        ],
      },
    ],
    footer: [
      textBlock('Page {{pageNumber}} of {{pageCount}}', { fontSize: 8, align: 'right', paddingV: 0, paddingH: 4 }),
    ],
  };
}

/** Starter template plus saved daily-report project designs. */
export function dailyReportDesigns(project: Project): ReportDesign[] {
  const saved = (project.reportDesigns || []).filter(d => /daily\s+(production\s+)?report/i.test(d.name || ''));
  if (saved.some(d => (d.name || '').trim().toLowerCase() === 'daily production report')) return saved;
  return [dailyProductionReportDesign(), ...saved];
}
