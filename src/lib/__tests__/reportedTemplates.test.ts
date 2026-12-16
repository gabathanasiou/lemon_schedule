import { describe, expect, it } from 'vitest';
import type { Project, ReportBlock, ReportDesign } from '../../types';
import { makeBlankProject } from '../../store/reducer';
import type { ReportedScope } from '../reportedDays';
import { payrollReviewDesign, reportedDayDesign } from '../reportedTemplates';
import { designUsesReportedDays } from '../reportReportedScope';
import { composeSummaryToken } from '../reportSummary';

type ScopedDesign = ReportDesign & { reportedScope?: ReportedScope };

function makeProject(): Project {
  return makeBlankProject('Reported Templates Test');
}

function walk(blocks: ReportBlock[] | undefined, visit: (block: ReportBlock) => void): void {
  for (const block of blocks || []) {
    visit(block);
    walk(block.children, visit);
    for (const col of block.cols || []) walk(col.blocks, visit);
  }
}

function collectDesign(design: ReportDesign): {
  ids: string[];
  text: string;
  tables: { collection: string; fields: string[] }[];
  repeats: string[];
} {
  const ids: string[] = [];
  const texts: string[] = [];
  const tables: { collection: string; fields: string[] }[] = [];
  const repeats: string[] = [];
  walk([...(design.header || []), ...design.blocks, ...(design.footer || [])], block => {
    ids.push(block.id);
    if (block.text) texts.push(block.text);
    if (block.field) texts.push(`{{${block.field}}}`);
    for (const col of block.columns || []) {
      ids.push(col.id);
      texts.push(`{{${col.field}}}`);
    }
    if (block.type === 'table' && block.collection) {
      tables.push({
        collection: block.collection,
        fields: (block.columns || []).map(col => col.field),
      });
    }
    if (block.type === 'repeat' && block.collection) repeats.push(block.collection);
  });
  return { ids, text: texts.join('\n'), tables, repeats };
}

const SCOPE: ReportedScope = {
  from: '2026-12-10',
  to: '2026-12-11',
  includeDrafts: true,
};

describe('reportedTemplates', () => {
  it('binds the ordinary design to reportedDays and its scope without live collections', () => {
    const design = reportedDayDesign(makeProject(), SCOPE);
    const scoped = design as ScopedDesign;
    const collected = collectDesign(design);

    expect(scoped.reportedScope).toEqual(SCOPE);
    expect(scoped.reportedScope).not.toBe(SCOPE);
    expect(collected.repeats).toEqual(['reportedDays']);
    expect(collected.text).not.toContain('crewOfDay');
    expect(collected.text).not.toContain('daysOfDay');
    expect(new Set(collected.ids).size).toBe(collected.ids.length);

    for (const key of [
      'reportedDayLabel', 'reportedDate', 'reportedStatus', 'reportedRevision',
      'reportedCall', 'reportedWrap', 'reportedPlannedCall', 'reportedPlannedWrap', 'reportedMeal',
    ]) {
      expect(collected.text).toContain(`{{${key}}}`);
    }
    for (const collection of [
      'reportedCrew', 'reportedCast', 'reportedResources', 'reportedDepartments',
      'reportedBreaks', 'reportedExceptions',
    ]) {
      expect(collected.tables.map(table => table.collection)).toContain(collection);
    }
    expect(collected.tables.find(t => t.collection === 'reportedCrew')?.fields).toEqual([
      'reportedCrewName', 'reportedCrewRole', 'reportedCrewStart', 'reportedCrewFinish',
      'reportedCrewWorked', 'reportedCrewDeducted', 'reportedCrewIssues',
    ]);
    expect(collected.tables.find(t => t.collection === 'reportedDepartments')?.fields).toEqual([
      'reportedDepartmentName', 'reportedDepartmentCount',
    ]);
    expect(collected.tables.find(t => t.collection === 'reportedBreaks')?.fields).toEqual([
      'reportedBreakLabel', 'reportedBreakDuration',
    ]);
    expect(collected.tables.find(t => t.collection === 'reportedExceptions')?.fields).toEqual([
      'reportedExceptionText',
    ]);
  });

  it('keeps money and pay-profile attributes out of the ordinary production design', () => {
    const collected = collectDesign(reportedDayDesign(makeProject(), {}));
    expect(collected.text).not.toMatch(
      /reportedCrew(Rate|OtCost|Total|Profile|OtHours)|reportedCast(Rate|OtCost|Total|Profile|OtHours)|reportedTotalOtCost|reportedMissingRates|reportedDepartmentOtHours/,
    );
  });

  it('includes the explicit payroll attributes only in the payroll review design', () => {
    const scope: ReportedScope = { reportId: 'report-1', revision: 2 };
    const design = payrollReviewDesign(makeProject(), scope);
    const scoped = design as ScopedDesign;
    const collected = collectDesign(design);

    expect(scoped.reportedScope).toEqual(scope);
    expect(collected.repeats).toEqual(['reportedDays']);
    for (const key of [
      'reportedTotalOtHours', 'reportedTotalOtCost', 'reportedMissingRates',
    ]) {
      expect(collected.text).toContain(`{{${key}}}`);
    }
    expect(collected.tables.find(t => t.collection === 'reportedCrew')?.fields).toEqual([
      'reportedCrewName', 'reportedCrewRole', 'reportedCrewStart', 'reportedCrewFinish',
      'reportedCrewWorked', 'reportedCrewDeducted', 'reportedCrewOtHours', 'reportedCrewRate',
      'reportedCrewOtCost', 'reportedCrewTotal', 'reportedCrewIssues', 'reportedCrewProfile',
    ]);
    expect(collected.tables.find(t => t.collection === 'reportedCast')?.fields).toEqual([
      'reportedCastName', 'reportedCastRole', 'reportedCastStart', 'reportedCastFinish',
      'reportedCastWorked', 'reportedCastDeducted', 'reportedCastOtHours', 'reportedCastRate',
      'reportedCastOtCost', 'reportedCastTotal', 'reportedCastIssues', 'reportedCastProfile',
    ]);
    expect(collected.tables.find(t => t.collection === 'reportedDepartments')?.fields).toEqual([
      'reportedDepartmentName', 'reportedDepartmentCount', 'reportedDepartmentOtHours',
    ]);
  });

  it('produces valid table widths, unique ids and page footers in both templates', () => {
    for (const design of [reportedDayDesign(makeProject(), {}), payrollReviewDesign(makeProject(), {})]) {
      const collected = collectDesign(design);
      expect(new Set(collected.ids).size).toBe(collected.ids.length);
      expect(design.footer?.map(block => block.text).join(' ')).toContain('{{pageNumber}}');
      for (const block of design.blocks) {
        if (block.type === 'repeat') {
          walk(block.children, child => {
            if (child.type !== 'table') return;
            const total = (child.columns || []).reduce((sum, col) => sum + col.width, 0);
            expect(total).toBe(100);
          });
        }
      }
    }
  });

  it('detects reported usage through fields, summary tokens and footer specs', () => {
    const base = { id: 'd', name: 'Design', createdAt: 0, page: 'portrait' as const, blocks: [] as ReportBlock[] };
    expect(designUsesReportedDays({ ...base, blocks: [{ id: 't', type: 'text', text: '{{sceneNumber}}' }] })).toBe(false);
    expect(designUsesReportedDays({ ...base, blocks: [{ id: 'f', type: 'field', field: 'reportedDayLabel' }] })).toBe(true);
    const summaryToken = composeSummaryToken({
      op: 'sum', field: 'reportedDayOtCost', scope: { kind: 'collection', collection: 'reportedDays' },
    });
    expect(designUsesReportedDays({ ...base, blocks: [{ id: 't', type: 'text', text: `Total {{ ${summaryToken} }}` }] })).toBe(true);
    expect(designUsesReportedDays({
      ...base,
      blocks: [{
        id: 'tbl', type: 'table', collection: 'days',
        columns: [{ id: 'c1', field: 'date', width: 100 }],
        summaryFooter: { cells: [{ op: 'count', scope: { kind: 'collection', collection: 'reportedDays' } }] },
      }],
    })).toBe(true);
    expect(designUsesReportedDays({
      ...base,
      blocks: [{
        id: 'tbl', type: 'table', collection: 'days',
        columns: [{ id: 'c1', field: 'reportedDayLabel', width: 100 }],
      }],
    })).toBe(true);
    expect(designUsesReportedDays({
      ...base,
      blocks: [{
        id: 'tbl', type: 'table', custom: true, collection: 'days',
        columns: [{ id: 'c1', field: '', width: 100 }],
        customRows: [{ id: 'r1', cells: [`{{${composeSummaryToken({ op: 'count', scope: { kind: 'collection', collection: 'reportedCrew' } })}}}`] }],
      }],
    })).toBe(true);
  });
});
