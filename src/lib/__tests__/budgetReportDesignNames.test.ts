import { describe, it, expect } from 'vitest';
import { makeBlankProject, reducer } from '../../store/reducer';
import type { ReportBlock, ReportDesign } from '../../types';
import {
  findReportDesignByName,
  normalizeReportDesignName,
  reportDesignMenuLabel,
  uniqueReportDesignName,
} from '../budget/reportDesignNames';
import { reportDesignReplaceContent } from '../budget/reportTemplates';

describe('budget report design names (roadmap 406)', () => {
  it('normalizes whitespace in names', () => {
    expect(normalizeReportDesignName('  Budget   —  Top Sheet  ')).toBe('Budget — Top Sheet');
    expect(normalizeReportDesignName('   ')).toBe('');
  });

  it('offers a deterministic unique name on repeated saves', () => {
    expect(uniqueReportDesignName('Budget — Top Sheet', [])).toBe('Budget — Top Sheet');
    expect(uniqueReportDesignName('Budget — Top Sheet', ['Budget — Top Sheet'])).toBe('Budget — Top Sheet (2)');
    expect(uniqueReportDesignName('Budget — Top Sheet', [
      'Budget — Top Sheet', 'Budget — Top Sheet (2)',
    ])).toBe('Budget — Top Sheet (3)');
    // Gaps are preserved deterministically (never reused by position).
    expect(uniqueReportDesignName('Cost Report — Budget vs Actual', [
      'Cost Report — Budget vs Actual', 'Cost Report — Budget vs Actual (3)',
    ])).toBe('Cost Report — Budget vs Actual (2)');
  });

  it('compares existing names case-insensitively and trims them', () => {
    expect(uniqueReportDesignName('Top Sheet', ['  top sheet '])).toBe('Top Sheet (2)');
    expect(uniqueReportDesignName('  ', ['Report'])).toBe('Report (2)');
  });

  it('finds an existing target by normalized name for the explicit replace flow', () => {
    const designs = [{ id: 'a', name: 'Budget — Top Sheet' }, { id: 'b', name: 'My Report' }];
    expect(findReportDesignByName(designs, ' budget — top sheet ')?.id).toBe('a');
    expect(findReportDesignByName(designs, 'MY REPORT')?.id).toBe('b');
    expect(findReportDesignByName(designs, 'Missing')).toBeUndefined();
    expect(findReportDesignByName(designs, '   ')).toBeUndefined();
  });

  it('shortens built-in template labels for the Reports menu', () => {
    expect(reportDesignMenuLabel('Budget — Top Sheet')).toBe('Top Sheet');
    expect(reportDesignMenuLabel('Budget — Account Detail')).toBe('Account Detail');
    expect(reportDesignMenuLabel('Budget Health')).toBe('Budget Health');
    expect(reportDesignMenuLabel('Cost Report — Budget vs Actual')).toBe('Cost Report');
    expect(reportDesignMenuLabel('Budget — Version Comparison')).toBe('Version Comparison');
  });
});

describe('report design replace payload (roadmap 406)', () => {
  const textBlock = (id: string, text: string): ReportBlock => ({ id, type: 'text', text });

  it('writes omitted header/footer skip flags explicitly as false', () => {
    const content = reportDesignReplaceContent({
      id: 't1', name: 'Template', createdAt: 0, page: 'portrait', blocks: [textBlock('b1', 'Body')],
    });
    expect(content.header).toEqual([]);
    expect(content.footer).toEqual([]);
    expect(content.headerSkipFirst).toBe(false);
    expect(content.footerSkipFirst).toBe(false);
  });

  it('preserves explicit skip flags from the template', () => {
    const content = reportDesignReplaceContent({
      id: 't2', name: 'Template', createdAt: 0, page: 'portrait',
      blocks: [textBlock('b1', 'Body')],
      header: [textBlock('h1', 'Header')],
      footer: [textBlock('f1', 'Footer')],
      headerSkipFirst: true,
      footerSkipFirst: true,
    });
    expect(content.header).toHaveLength(1);
    expect(content.footer).toHaveLength(1);
    expect(content.headerSkipFirst).toBe(true);
    expect(content.footerSkipFirst).toBe(true);
  });

  it('clears stale skip flags when replacing an existing design', () => {
    const p = makeBlankProject('Design replace');
    p.reportDesigns = [{
      id: 'd1', name: 'Budget — Top Sheet', createdAt: 0, page: 'portrait',
      blocks: [textBlock('old', 'Old')],
      header: [textBlock('oldh', 'Old header')],
      footer: [textBlock('oldf', 'Old footer')],
      headerSkipFirst: true,
      footerSkipFirst: true,
    }];
    let state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
    const template: ReportDesign = {
      id: 'tpl', name: 'Budget — Top Sheet', createdAt: 0, page: 'portrait',
      blocks: [textBlock('new', 'New')], footer: [textBlock('newf', 'New footer')],
    };
    state = reducer(state, {
      type: 'UPDATE_REPORT_DESIGN',
      payload: { id: 'd1', ...reportDesignReplaceContent(template) },
    });
    const replaced = state.present.reportDesigns![0];
    expect(replaced.blocks).toEqual([textBlock('new', 'New')]);
    expect(replaced.header).toEqual([]);
    expect(replaced.footer).toEqual([textBlock('newf', 'New footer')]);
    expect(replaced.headerSkipFirst).toBe(false);
    expect(replaced.footerSkipFirst).toBe(false);
  });

  it('keeps skip flags on partial block updates and renames', () => {
    const p = makeBlankProject('Design partial');
    p.reportDesigns = [{
      id: 'd2', name: 'Report', createdAt: 0, page: 'portrait',
      blocks: [textBlock('b1', 'One')], headerSkipFirst: true, footerSkipFirst: true,
    }];
    let state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
    state = reducer(state, {
      type: 'UPDATE_REPORT_DESIGN',
      payload: { id: 'd2', blocks: [textBlock('b2', 'Two')] },
    });
    state = reducer(state, { type: 'RENAME_REPORT_DESIGN', payload: { id: 'd2', name: 'Renamed' } });
    const design = state.present.reportDesigns![0];
    expect(design.name).toBe('Renamed');
    expect(design.blocks).toEqual([textBlock('b2', 'Two')]);
    expect(design.headerSkipFirst).toBe(true);
    expect(design.footerSkipFirst).toBe(true);
  });

  it('persists reportedScope on add/update/replace and clears it for ordinary designs', () => {
    const p = makeBlankProject('Design scope');
    let state = { past: [], present: p, future: [], _batchDepth: 0 } as Parameters<typeof reducer>[0];
    const scope = { reportId: 'r1', revision: 2 };
    state = reducer(state, {
      type: 'ADD_REPORT_DESIGN',
      payload: { id: 'd1', name: 'Payroll', reportedScope: scope },
    });
    const added = () => state.present.reportDesigns!.find(d => d.id === 'd1')!;
    expect(added().reportedScope).toEqual(scope);

    state = reducer(state, {
      type: 'UPDATE_REPORT_DESIGN',
      payload: { id: 'd1', blocks: [textBlock('b1', 'One')] },
    });
    expect(added().reportedScope).toEqual(scope);

    state = reducer(state, {
      type: 'UPDATE_REPORT_DESIGN',
      payload: { id: 'd1', ...reportDesignReplaceContent({ id: 'tpl', name: 'Payroll', createdAt: 0, page: 'portrait', blocks: [textBlock('b2', 'Two')] }) },
    });
    expect(added().reportedScope).toBeUndefined();

    const updatedScope = { from: '2026-12-01', to: '2026-12-31', includeDrafts: true };
    state = reducer(state, {
      type: 'UPDATE_REPORT_DESIGN',
      payload: { id: 'd1', reportedScope: updatedScope },
    });
    expect(added().reportedScope).toEqual(updatedScope);
  });
});
