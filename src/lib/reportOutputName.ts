import type { ReportDaybreakData, ReportScopeFilter } from './reportData';

export interface ReportOutputNameInput {
  projectTitle?: string;
  designName?: string;
  scopeFilter?: ReportScopeFilter;
  daybreak?: ReportDaybreakData;
}

const RESERVED_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001F\u007F]/g;

/** Filesystem-safe segment that keeps Unicode letters/symbols intact. */
export function sanitizeReportOutputSegment(value: string | null | undefined, fallback = 'Report'): string {
  const cleaned = (value || '')
    .normalize('NFC')
    .replace(RESERVED_FILENAME_CHARS, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  return cleaned || fallback;
}

/** Only a single explicitly scoped production day earns a day/date suffix. */
export function selectedSingleDayLabel(scopeFilter?: ReportScopeFilter, daybreak?: ReportDaybreakData): string | null {
  const dayScopes = (scopeFilter?.scopes || []).filter((scope) => scope.collection === 'days');
  if (dayScopes.length !== 1) return null;
  const include = dayScopes[0].include || [];
  if (include.length !== 1) return null;
  const target = String(include[0]);
  const section = daybreak?.sections.find((s) => String(s.index) === target);
  if (!section || section.isPinned || !(section.chronoDay > 0) || !section.date) return null;
  const date = sanitizeReportOutputSegment(section.date, '');
  if (!date) return null;
  return `Day ${section.chronoDay} (${date})`;
}

/** Shared base name for the native print title and the exported PDF file. */
export function reportOutputBaseName({ projectTitle, designName, scopeFilter, daybreak }: ReportOutputNameInput): string {
  const parts = [
    sanitizeReportOutputSegment(projectTitle, 'Report'),
    sanitizeReportOutputSegment(designName, 'Report'),
  ];
  const dayLabel = selectedSingleDayLabel(scopeFilter, daybreak);
  if (dayLabel) parts.push(dayLabel);
  return parts.join('_');
}

export function reportPdfFilename(input: ReportOutputNameInput): string {
  return `${reportOutputBaseName(input)}.pdf`;
}
