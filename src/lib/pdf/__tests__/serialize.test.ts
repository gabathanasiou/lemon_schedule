import { describe, it, expect } from 'vitest';
import { serializeReportHtml } from '../serialize';
import { designPageSetup } from '../../reportPage';

const page = { outerHTML: '<div class="report-page">Page one</div>' };
const root = { querySelectorAll: () => [page] } as unknown as HTMLElement;
const doc = {
  querySelectorAll: () => [],
  styleSheets: [],
  body: { className: 'app-shell' },
} as unknown as Document;

describe('serializeReportHtml', () => {
  it('wraps the paginated pages in a self-contained document', () => {
    const html = serializeReportHtml(root, designPageSetup(), doc);
    expect(html).toContain('<!doctype html>');
    expect(html).toContain('<div class="report-page">Page one</div>');
    expect(html).toContain('<div class="report-root" data-paginated="true">');
  });

  it('injects the design page geometry and the bundled font override', () => {
    const html = serializeReportHtml(root, designPageSetup(), doc);
    expect(html).toContain('@page { size: 210mm 297mm; margin: 14mm 12mm 14mm 12mm; }');
    expect(html).toContain('font-family: "Liberation Sans", Arial, sans-serif !important;');
  });

  it('refuses to export an empty report', () => {
    const empty = { querySelectorAll: () => [] } as unknown as HTMLElement;
    expect(() => serializeReportHtml(empty, designPageSetup(), doc)).toThrow(/No report pages/);
  });
});
