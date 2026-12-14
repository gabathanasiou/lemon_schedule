import { describe, it, expect } from 'vitest';
import {
  findReportDesignByName,
  normalizeReportDesignName,
  reportDesignMenuLabel,
  uniqueReportDesignName,
} from '../budget/reportDesignNames';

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
