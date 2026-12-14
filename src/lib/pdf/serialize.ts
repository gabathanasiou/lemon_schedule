import type { ReportPageSetup } from '../../types';
import { pageCss } from '../reportPage';
import { prepareExportImages } from './reportImages';
import { pinRibbonGeometry } from './ribbonGeometry';

/**
 * Build the self-contained HTML the PDF engine renders.
 *
 * The print view has already paginated the design; we take its `.report-page`
 * elements plus the app's full stylesheet (the capture pipeline does the same
 * for the 218-page corpus). The only edit is the Liberation family override:
 * the serializer emits `font-family: Helvetica`, and the engine has no system
 * fonts.
 */
const LIBERATION_CSS = `
.report-root,
.report-root * {
  font-family: "Liberation Sans", Arial, sans-serif !important;
}
`.trim();

export function collectReportCss(doc: Document = document): string {
  const chunks: string[] = [];
  for (const style of Array.from(doc.querySelectorAll('style'))) {
    if (style.textContent) chunks.push(style.textContent);
  }
  for (const sheet of Array.from(doc.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (rules) chunks.push(Array.from(rules).map((rule) => rule.cssText).join('\n'));
    } catch {
      // Cross-origin stylesheet — the report/app CSS is same-origin.
    }
  }
  return chunks.join('\n\n');
}

function buildReportDocument(pages: Array<{ outerHTML: string }>, setup: ReportPageSetup, doc: Document): string {
  const bodyClass = doc.body?.className ? ` class="${doc.body.className}"` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Report</title>
<style>
${collectReportCss(doc)}
${pageCss(setup)}
${LIBERATION_CSS}
</style>
</head>
<body${bodyClass}>
<div class="report-root" data-paginated="true">
${pages.map((page) => page.outerHTML).join('\n')}
</div>
</body>
</html>`;
}

/** Synchronous serializer over already-rendered pages (legacy/tests). */
export function serializeReportHtml(
  root: HTMLElement,
  setup: ReportPageSetup,
  doc: Document = document,
): string {
  const pages = Array.from(root.querySelectorAll<HTMLElement>('.report-page'));
  if (pages.length === 0) throw new Error('No report pages to export');
  return buildReportDocument(pages, setup, doc);
}

/** Export path: clone pages once, pin ribbon/image geometry, serialize. */
export async function serializeReportHtmlForExport(
  root: HTMLElement,
  setup: ReportPageSetup,
  doc: Document = document,
): Promise<string> {
  const sourcePages = Array.from(root.querySelectorAll<HTMLElement>('.report-page'));
  if (sourcePages.length === 0) throw new Error('No report pages to export');
  const pages = sourcePages.map((source) => {
    const clone = source.cloneNode(true) as HTMLElement;
    pinRibbonGeometry(source, clone);
    return clone;
  });
  await prepareExportImages(sourcePages, pages, doc);
  return buildReportDocument(pages, setup, doc);
}
