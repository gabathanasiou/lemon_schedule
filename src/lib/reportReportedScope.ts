import type { DailyReport, Project, ReportBlock, ReportDesign } from '../types';
import type { ReportPrintOptions, ReportScopeFilter } from './reportData';
import { buildReportedDays, type ReportedDay, type ReportedScope } from './reportedDays';
import { parseSummaryToken } from './reportSummary';

/**
 * RM-361 Wave 5 — one seam for carrying a report design's historical
 * `reportedScope` into the report context and print/PDF output.
 *
 * The existing print/PDF callbacks pass `ReportScopeFilter` / `ReportPrintOptions`
 * through the app untouched, so a dialog's date-range override rides along as an
 * additive `reportedScope` property on those objects. It never alters the live
 * schedule scopes (`scopes`) beside it: `filterItemsByScope` matches by
 * collection, so a live `days` scope cannot suppress `reportedDays`.
 */

export type ReportScopeFilterWithReportedScope = ReportScopeFilter & {
  reportedScope?: ReportedScope;
};
export type ReportPrintOptionsWithReportedScope = ReportPrintOptions & {
  reportedScope?: ReportedScope;
};

function tokenUsesReported(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.startsWith('summary.')) {
    const spec = parseSummaryToken(trimmed);
    return !!spec && spec.scope.kind === 'collection' && spec.scope.collection.startsWith('reported');
  }
  const field = trimmed.split('|')[0]?.trim() || '';
  return field.startsWith('reported');
}

function textUsesReported(text: string | undefined): boolean {
  if (!text || !text.includes('{{')) return false;
  const re = /\{\{([^}]+)\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    if (tokenUsesReported(match[1])) return true;
  }
  return false;
}

function summaryUsesReported(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const scope = (raw as { scope?: unknown }).scope;
  if (!scope || typeof scope !== 'object') return false;
  const collection = (scope as { collection?: unknown }).collection;
  return typeof collection === 'string' && collection.startsWith('reported');
}

function blocksUseReportedCollection(blocks: readonly ReportBlock[] | undefined): boolean {
  for (const block of blocks || []) {
    if (
      (block.type === 'repeat' || block.type === 'table')
      && typeof block.collection === 'string'
      && block.collection.startsWith('reported')
    ) return true;
    if (typeof block.field === 'string' && block.field.startsWith('reported')) return true;
    if ((block.columns || []).some(col => typeof col.field === 'string' && col.field.startsWith('reported'))) return true;
    if (textUsesReported(block.text)) return true;
    if ((block.customRows || []).some(row => (row.cells || []).some(textUsesReported))) return true;
    if ((block.summaryFooter?.cells || []).some(cell =>
      typeof cell === 'string' ? textUsesReported(cell) : summaryUsesReported(cell))) return true;
    if (block.titleBlock && blocksUseReportedCollection([block.titleBlock])) return true;
    if (blocksUseReportedCollection(block.children)) return true;
    for (const col of block.cols || []) {
      if (blocksUseReportedCollection(col.blocks)) return true;
    }
  }
  return false;
}

/** True when a design reads reported collections or carries a reported scope. */
export function designUsesReportedDays(
  design: Pick<ReportDesign, 'blocks' | 'header' | 'footer' | 'reportedScope'> | null | undefined,
): boolean {
  if (!design) return false;
  if (design.reportedScope !== undefined) return true;
  return blocksUseReportedCollection(design.blocks)
    || blocksUseReportedCollection(design.header)
    || blocksUseReportedCollection(design.footer);
}

export function reportedScopeHasDateRange(scope: ReportedScope | undefined | null): boolean {
  return !!scope && !scope.reportId && (!!scope.from || !!scope.to);
}

/** Memo key for a reported scope (all selection fields, stable order). */
export function reportedScopeKeyOf(scope: ReportedScope | undefined | null): string {
  if (!scope) return '';
  return JSON.stringify([
    scope.reportId ?? '',
    scope.revision ?? '',
    scope.from ?? '',
    scope.to ?? '',
    scope.includeDrafts === true,
  ]);
}

/** Dialog date-range scope: inclusive ISO bounds, latest confirmed revisions only
 *  (never an explicit report/revision and never drafts). */
export function dateRangeReportedScope(from: string, to: string): ReportedScope {
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  };
}

/** The reported scope for a print/PDF context: an explicit dialog override wins,
 *  then the design's own stored scope. */
export function reportedScopeFromOutput(
  design: ReportDesign | null | undefined,
  scopeFilter?: ReportScopeFilter | null,
  printOptions?: ReportPrintOptions | null,
): ReportedScope | undefined {
  const fromFilter = (scopeFilter as ReportScopeFilterWithReportedScope | null | undefined)?.reportedScope;
  if (fromFilter !== undefined) return fromFilter;
  const fromOptions = (printOptions as ReportPrintOptionsWithReportedScope | null | undefined)?.reportedScope;
  if (fromOptions !== undefined) return fromOptions;
  return design?.reportedScope;
}

/** Add (or clear) the dialog's reported-scope override on a print-options object
 *  without mutating the caller's object. Existing ribbon/page options stay. */
export function withReportedScopeInPrintOptions(
  printOptions: ReportPrintOptions,
  reportedScope: ReportedScope | undefined,
): ReportPrintOptions {
  if (reportedScope === undefined) {
    if ((printOptions as ReportPrintOptionsWithReportedScope).reportedScope === undefined) return printOptions;
    const { reportedScope: _drop, ...rest } = printOptions as ReportPrintOptionsWithReportedScope;
    return rest;
  }
  return { ...printOptions, reportedScope } as ReportPrintOptionsWithReportedScope;
}

export function reportedDaysForScope(
  project: Project,
  scope: ReportedScope | undefined | null,
): ReportedDay[] | undefined {
  return scope !== undefined && scope !== null ? buildReportedDays(project, scope) : undefined;
}

export function reportedDaysForDesign(
  project: Project,
  design: ReportDesign | null | undefined,
  scopeFilter?: ReportScopeFilter | null,
  printOptions?: ReportPrintOptions | null,
): ReportedDay[] | undefined {
  return reportedDaysForScope(project, reportedScopeFromOutput(design, scopeFilter, printOptions));
}

function reportRevision(project: Project, reportId: string, revision?: number): DailyReport | undefined {
  let match: DailyReport | undefined;
  for (const report of project.dailyReports || []) {
    if (!report || typeof report !== 'object') continue;
    for (const candidate of [report, ...(Array.isArray(report.history) ? report.history : [])]) {
      if (!candidate || candidate.id !== reportId) continue;
      if (revision !== undefined && candidate.revision !== revision) continue;
      if (!match || (candidate.revision ?? 0) > (match.revision ?? 0)) match = candidate;
    }
  }
  return match;
}

/** Human summary of a reported scope for the print dialog card. */
export function reportedScopeLabel(project: Project | undefined, scope: ReportedScope | undefined): string {
  if (!scope) return 'All reported days · latest confirmed';
  if (scope.reportId) {
    const match = project ? reportRevision(project, scope.reportId, scope.revision) : undefined;
    const label = match?.baseline?.dayLabel || match?.source?.dayLabel || scope.reportId;
    const date = match?.baseline?.date || match?.source?.date || '';
    const rev = scope.revision ?? match?.revision;
    const status = match
      ? ((match as DailyReport & { status?: string }).status === 'confirmed' ? 'Confirmed' : 'Draft')
      : '';
    return [label, date, rev !== undefined ? `Rev ${rev}` : '', status].filter(Boolean).join(' · ');
  }
  if (scope.from || scope.to) {
    return `${scope.from || '…'} → ${scope.to || '…'}${scope.includeDrafts ? ' · drafts included' : ''}`;
  }
  return scope.includeDrafts ? 'All reported days · drafts included' : 'All reported days · latest confirmed';
}
