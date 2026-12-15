import type { Project, ReportBlock, ReportCollection, ReportDesign, ReportTableColumn } from '../types';
import type { ReportedScope } from './reportedDays';
import { cid } from './ribbonUtils';

/**
 * RM-361 Wave 5 — transient starter print designs for the Daily Production
 * Report, bound to the historical `reportedDays` collection. They are never
 * seeded into a project and never read live schedule, crew or pay data: the
 * design stores its `reportedScope`, and every field/table resolves through the
 * reported-day fields registered by the field/data layer.
 *
 * Two templates only:
 * - Daily Production Report is time-only (no individual pay or money).
 * - Payroll & OT Review is the explicit financial template.
 */

type ScopedReportDesign = ReportDesign & { reportedScope: ReportedScope };

function textBlock(text: string, extra: Partial<ReportBlock> = {}): ReportBlock {
  return { id: cid(), type: 'text', text, ...extra };
}

function tableBlock(
  collection: string,
  fields: { field: string; width: number; align?: 'left' | 'center' | 'right' }[],
): ReportBlock {
  const columns: ReportTableColumn[] = fields.map(f => ({
    id: cid(),
    field: f.field,
    width: f.width,
    align: f.align,
  }));
  return {
    id: cid(),
    type: 'table',
    collection: collection as ReportCollection,
    columns,
    showHeader: true,
    paddingV: 1,
    paddingH: 3,
  };
}

function heading(text: string): ReportBlock {
  return textBlock(text, { fontSize: 10, bold: true, paddingV: 4 });
}

function pageFooter(): ReportBlock[] {
  return [textBlock('Page {{pageNumber}} of {{pageCount}}', { fontSize: 8, align: 'right', paddingV: 0, paddingH: 4 })];
}

function reportedDayHeader(): ReportBlock[] {
  return [
    textBlock('{{reportedDayLabel}} · {{reportedDate}} · {{reportedStatus}} · Rev {{reportedRevision}}', {
      fontSize: 13,
      bold: true,
      paddingV: 2,
    }),
    textBlock('Planned — call {{reportedPlannedCall}} · wrap {{reportedPlannedWrap}}', {
      fontSize: 10,
      paddingV: 2,
    }),
    textBlock('Actual — call {{reportedCall}} · wrap {{reportedWrap}} · meal {{reportedMeal}}', {
      fontSize: 10,
      paddingV: 2,
    }),
  ];
}

const TIME_COLUMNS = [
  { field: 'reportedCrewName', width: 20 },
  { field: 'reportedCrewRole', width: 16 },
  { field: 'reportedCrewStart', width: 10, align: 'center' as const },
  { field: 'reportedCrewFinish', width: 10, align: 'center' as const },
  { field: 'reportedCrewWorked', width: 12, align: 'center' as const },
  { field: 'reportedCrewDeducted', width: 12, align: 'center' as const },
  { field: 'reportedCrewIssues', width: 20 },
];

const CAST_TIME_COLUMNS = TIME_COLUMNS.map(column => ({
  ...column,
  field: column.field.replace('reportedCrew', 'reportedCast'),
}));

const PAYROLL_COLUMNS = [
  { field: 'reportedCrewName', width: 12 },
  { field: 'reportedCrewRole', width: 10 },
  { field: 'reportedCrewStart', width: 7, align: 'center' as const },
  { field: 'reportedCrewFinish', width: 7, align: 'center' as const },
  { field: 'reportedCrewWorked', width: 7, align: 'center' as const },
  { field: 'reportedCrewDeducted', width: 8, align: 'center' as const },
  { field: 'reportedCrewOtHours', width: 7, align: 'center' as const },
  { field: 'reportedCrewRate', width: 8, align: 'right' as const },
  { field: 'reportedCrewOtCost', width: 8, align: 'right' as const },
  { field: 'reportedCrewTotal', width: 8, align: 'right' as const },
  { field: 'reportedCrewIssues', width: 10 },
  { field: 'reportedCrewProfile', width: 8 },
];

const CAST_PAYROLL_COLUMNS = PAYROLL_COLUMNS.map(column => ({
  ...column,
  field: column.field.replace('reportedCrew', 'reportedCast'),
}));

const RESOURCE_COLUMNS = [
  { field: 'reportedResourceName', width: 70 },
  { field: 'reportedResourceStatus', width: 30 },
];

const DEPARTMENT_COLUMNS = [
  { field: 'reportedDepartmentName', width: 60 },
  { field: 'reportedDepartmentCount', width: 40, align: 'center' as const },
];

const PAYROLL_DEPARTMENT_COLUMNS = [
  { field: 'reportedDepartmentName', width: 56 },
  { field: 'reportedDepartmentCount', width: 14, align: 'center' as const },
  { field: 'reportedDepartmentOtHours', width: 30, align: 'center' as const },
];

const BREAK_COLUMNS = [
  { field: 'reportedBreakLabel', width: 60 },
  { field: 'reportedBreakDuration', width: 40, align: 'center' as const },
];

const EXCEPTION_COLUMNS = [
  { field: 'reportedExceptionText', width: 100 },
];

function resourcesAndFactsBlocks(departmentColumns: typeof DEPARTMENT_COLUMNS | typeof PAYROLL_DEPARTMENT_COLUMNS): ReportBlock[] {
  return [
    heading('Resources'),
    tableBlock('reportedResources', RESOURCE_COLUMNS),
    heading('Departments'),
    tableBlock('reportedDepartments', departmentColumns),
    heading('Breaks'),
    tableBlock('reportedBreaks', BREAK_COLUMNS),
    heading('Exceptions'),
    tableBlock('reportedExceptions', EXCEPTION_COLUMNS),
  ];
}

function withScope(
  design: Omit<ScopedReportDesign, 'reportedScope'>,
  scope: ReportedScope,
): ReportDesign {
  return { ...design, reportedScope: { ...scope } } as ReportDesign;
}

/** Time-only ordinary production report, bound to the historical reported days. */
export function reportedDayDesign(project: Project, scope: ReportedScope): ReportDesign {
  void project; // design is data-independent; scope travels with the saved design
  return withScope({
    id: cid(),
    name: 'Daily Production Report',
    createdAt: Date.now(),
    page: 'landscape',
    blocks: [
      textBlock('{{title}} — Daily Production Report', { fontSize: 16, bold: true, align: 'center' }),
      {
        id: cid(),
        type: 'repeat',
        collection: 'reportedDays' as ReportCollection,
        gap: 10,
        children: [
          ...reportedDayHeader(),
          heading('Crew'),
          tableBlock('reportedCrew', TIME_COLUMNS),
          heading('Cast'),
          tableBlock('reportedCast', CAST_TIME_COLUMNS),
          ...resourcesAndFactsBlocks(DEPARTMENT_COLUMNS),
        ],
      },
    ],
    footer: pageFooter(),
  }, scope);
}

/** Financial Payroll & OT review, bound to the historical reported days. */
export function payrollReviewDesign(project: Project, scope: ReportedScope): ReportDesign {
  void project; // design is data-independent; scope travels with the saved design
  return withScope({
    id: cid(),
    name: 'Payroll & OT Review',
    createdAt: Date.now(),
    page: 'landscape',
    blocks: [
      textBlock('{{title}} — Payroll & OT Review', { fontSize: 16, bold: true, align: 'center' }),
      {
        id: cid(),
        type: 'repeat',
        collection: 'reportedDays' as ReportCollection,
        gap: 10,
        children: [
          ...reportedDayHeader(),
          textBlock('Total OT — {{reportedTotalOtHours}} · Total OT cost {{reportedTotalOtCost}} · Missing rates {{reportedMissingRates}}', {
            fontSize: 11,
            bold: true,
            paddingV: 4,
          }),
          heading('Crew'),
          tableBlock('reportedCrew', PAYROLL_COLUMNS),
          heading('Cast'),
          tableBlock('reportedCast', CAST_PAYROLL_COLUMNS),
          ...resourcesAndFactsBlocks(PAYROLL_DEPARTMENT_COLUMNS),
        ],
      },
    ],
    footer: pageFooter(),
  }, scope);
}
