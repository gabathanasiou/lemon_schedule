import type {
  BudgetCurrency, BudgetSettings, DailyReport, Project,
} from '../../types';
import type { PayRate } from '../payTypes';
import { latestConfirmedReport, reportedPayRows } from '../dailyReportRevisions';
import { COVERED_WITHOUT_PAYER_ISSUE, type ReportPayRow } from '../dailyReportPay';
import { roundHalfUp } from './fringes';
import type { CostReportModel } from './costReport';

/**
 * RM-361 Wave 4 — separate overtime memo for the Cost Report (plan §7).
 *
 * Confirmed section: only each report's latest confirmed revision, using its
 * frozen `confirmation.review.rows` via `reportedPayRows` — never recomputed
 * from current edits, terms or a later draft correction. Draft section: current
 * draft estimates kept separate behind their own disclosure, never added to
 * confirmed figures. Only current saved records are read (flat history is used
 * solely to discover the latest confirmed revision).
 *
 * The memo is read-only and informational: nothing here feeds Actual,
 * Committed, ETC, EFC, variance, prints or Expenses. Covered duplicate
 * assignments are never counted. Missing amounts and foreign currencies without
 * a usable conversion stay unknown — never zero.
 */

export type ReportPayMemoGroupKind = 'line' | 'day';
export type ReportPayMemoSectionKind = 'confirmed' | 'draft';
export type ReportPayMemoUnknownReason = 'unavailable' | 'fx-missing';

export interface ReportPayMemoRow {
  /** Stable unique key within the section. */
  key: string;
  section: ReportPayMemoSectionKind;
  reportId: string;
  reportRevision: number;
  date: string;
  dayLabel: string;
  sourceKey: string;
  name: string;
  groupKey: string;
  groupKind: ReportPayMemoGroupKind;
  lineId?: string;
  rate?: PayRate;
  /** Reported amounts in the captured local currency. */
  localOtCents?: number;
  localTotalCents?: number;
  /** Converted base-currency amounts; omitted when not calculable/covered. */
  otCents?: number;
  totalCents?: number;
  issues: string[];
  covered: boolean;
  incomplete: boolean;
  /** Set for a non-covered row excluded from base totals (never shown as 0). */
  unknownReason?: ReportPayMemoUnknownReason;
  /** Attribution context when a linked line falls back to day level. */
  attributionNote?: string;
}

export interface ReportPayMemoGroup {
  key: string;
  section: ReportPayMemoSectionKind;
  kind: ReportPayMemoGroupKind;
  label: string;
  /** Account/line context or the day's date. */
  detail?: string;
  lineId?: string;
  reportId?: string;
  date?: string;
  rows: ReportPayMemoRow[];
  /** Known base-currency sums only; `incomplete` marks missing contributor rows. */
  otCents: number;
  totalCents: number;
  countedCount: number;
  coveredCount: number;
  unknownCount: number;
  incomplete: boolean;
}

export interface ReportPayMemoTotals {
  otCents: number;
  totalCents: number;
  rowCount: number;
  countedCount: number;
  coveredCount: number;
  unknownCount: number;
  issueCount: number;
  reportCount: number;
}

export interface ReportPayMemoOmitted {
  missingPayReports: number;
  missingFrozenReports: number;
}

export interface ReportPayMemoSection {
  groups: ReportPayMemoGroup[];
  totals: ReportPayMemoTotals;
  incomplete: boolean;
  notes: string[];
  omitted: ReportPayMemoOmitted;
  /** Drafts that also have a prior confirmed revision shown in `confirmed`. */
  correctionDraftReports: number;
}

export interface ReportPayMemoModel {
  asOf: string;
  from?: string;
  to?: string;
  versionId: string;
  baseCurrency: string;
  settings: BudgetSettings;
  /** Latest confirmed per report — frozen rows only. */
  confirmed: ReportPayMemoSection;
  /** Current draft revisions — shown separately, never added to confirmed. */
  drafts: ReportPayMemoSection;
  incomplete: boolean;
}

interface LineInfo {
  lineId: string;
  label: string;
  detail?: string;
  order: number;
}

type CanonicalPayRow = ReturnType<typeof reportedPayRows>[number];

interface SectionEntry {
  report: DailyReport;
  rows: CanonicalPayRow[];
  correctionDraft?: boolean;
  missingFrozen?: boolean;
}

interface SectionContext {
  costReport: CostReportModel;
  baseCurrency: string;
  currencies: readonly BudgetCurrency[];
  lines: Map<string, LineInfo>;
}

function isSafeAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function cleanIssues(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const text = typeof item === 'string' ? item.trim() : '';
    if (text && !out.includes(text)) out.push(text);
  }
  return out;
}

function addIssue(issues: string[], message: string): void {
  if (!issues.includes(message)) issues.push(message);
}

function inScope(date: string, costReport: CostReportModel): boolean {
  const asOf = costReport.asOf || '';
  if ((asOf || costReport.from || costReport.to) && !date) return false;
  if (date && asOf && date > asOf) return false;
  if (costReport.from && date < costReport.from) return false;
  if (costReport.to && date > costReport.to) return false;
  return true;
}

function lineInfoMap(costReport: CostReportModel): Map<string, LineInfo> {
  const map = new Map<string, LineInfo>();
  let order = 0;
  for (const category of costReport.categories) {
    for (const account of category.accounts) {
      for (const line of account.lines) {
        if (!line.lineId || map.has(line.lineId)) continue;
        const accountLabel = [account.number, account.name].filter(Boolean).join(' ').trim();
        map.set(line.lineId, {
          lineId: line.lineId,
          label: line.name || line.line?.description || 'Budget line',
          ...(accountLabel ? { detail: accountLabel } : {}),
          order: order++,
        });
      }
    }
  }
  return map;
}

/**
 * Base-currency factor for a captured PayRate. `rate.fx` is relative to the
 * report's captured base currency, not the current Cost Report base — after a
 * base-currency switch convert through the live currency table instead of
 * reusing the old fx as 1:1. `null` means unknown conversion.
 */
function conversionFactor(
  rate: PayRate,
  baseCurrency: string,
  capturedBaseCurrency: string,
  currencies: readonly BudgetCurrency[],
): number | null {
  const keyOf = (code: unknown) => String(code || '').trim().toUpperCase();
  const rateKey = keyOf(rate.currency);
  const baseKey = keyOf(baseCurrency) || 'USD';
  if (!rateKey || rateKey === baseKey) return 1;
  const capturedKey = keyOf(capturedBaseCurrency) || baseKey;
  const tableRate = (code: string): number | undefined => {
    const info = currencies.find(c => keyOf(c.code) === code);
    return info?.rateToBase != null && Number.isFinite(info.rateToBase) && info.rateToBase > 0
      ? info.rateToBase
      : undefined;
  };
  let toCaptured: number | null = null;
  if (rateKey === capturedKey) {
    toCaptured = 1;
  } else if (typeof rate.fx === 'number' && Number.isFinite(rate.fx) && rate.fx > 0) {
    toCaptured = rate.fx;
  } else {
    const rateTable = tableRate(rateKey);
    const capturedTable = tableRate(capturedKey);
    if (capturedKey === baseKey && rateTable) toCaptured = rateTable;
    else if (rateTable && capturedTable) toCaptured = rateTable / capturedTable;
  }
  if (toCaptured === null) return null;
  if (capturedKey === baseKey) return toCaptured;
  const capturedToBase = tableRate(capturedKey);
  return capturedToBase !== undefined ? toCaptured * capturedToBase : null;
}

function reportDateOf(dayReport: DailyReport): string {
  return dayReport.baseline?.date || dayReport.source?.date || '';
}

function groupLabelOf(dayReport: DailyReport, date: string): string {
  return dayReport.baseline?.dayLabel || dayReport.source?.dayLabel || date || 'Report day';
}

function revisionNumber(report: DailyReport): number {
  return typeof report.revision === 'number' && Number.isFinite(report.revision)
    ? report.revision
    : 0;
}

function hasFrozenRows(report: DailyReport): boolean {
  const confirmation = (report as DailyReport & {
    confirmation?: { review?: { rows?: unknown } };
  }).confirmation;
  return Array.isArray(confirmation?.review?.rows);
}

function buildSection(
  section: ReportPayMemoSectionKind,
  entries: SectionEntry[],
  omissions: { missingPayReports: number; missingFrozenReports: number },
  correctionDraftReports: number,
  ctx: SectionContext,
): ReportPayMemoSection {
  const { costReport, baseCurrency, currencies, lines } = ctx;
  const lineGroups = new Map<string, ReportPayMemoGroup>();
  const dayGroups = new Map<string, ReportPayMemoGroup>();
  const lineOrder = new Map<string, number>();
  const allRows: ReportPayMemoRow[] = [];
  let reportCount = 0;

  for (const entry of entries) {
    if (!entry.missingFrozen) reportCount += 1;
    const dayReport = entry.report;
    const date = reportDateOf(dayReport);
    const dayLabel = groupLabelOf(dayReport, date);
    const resolved = entry.rows;
    for (let index = 0; index < resolved.length; index++) {
      const payRow = resolved[index];
      if (!payRow || typeof payRow !== 'object') continue;
      const rate = payRow.rate;
      const sourceKey = String(payRow.key ?? '');
      const name = String(payRow.name ?? '').trim() || sourceKey || 'Unassigned';
      const issues = cleanIssues(payRow.issues);
      const rawCovered = payRow.covered === true;
      // A Valid Covered row needs another non-covered assignment for the same
      // person in this report; legacy frozen all-covered/sole-covered rows are
      // treated as unresolved so they cannot silently disappear from totals.
      const hasCoveredPayer = rawCovered && resolved.some((other, otherIndex) =>
        otherIndex !== index
        && other && typeof other === 'object'
        && (other as ReportPayRow).personKey === payRow.personKey
        && (other as ReportPayRow).covered !== true);
      const covered = rawCovered && hasCoveredPayer;
      if (rawCovered && !covered) addIssue(issues, COVERED_WITHOUT_PAYER_ISSUE);

      let groupKind: ReportPayMemoGroupKind = 'day';
      let lineInfo: LineInfo | undefined;
      let attributionNote: string | undefined;
      if (rate?.lineId) {
        const hit = lines.get(rate.lineId);
        if (rate.versionId && rate.versionId === costReport.versionId && hit) {
          groupKind = 'line';
          lineInfo = hit;
        } else if (rate.versionId && rate.versionId !== costReport.versionId) {
          attributionNote = 'Linked Budget line is in another version — counted at day level';
        } else if (!rate.versionId) {
          attributionNote = 'Linked Budget line has no budget version — counted at day level';
        } else {
          attributionNote = 'Linked Budget line is not in this cost report version — counted at day level';
        }
      }

      const localOtCents = isSafeAmount(payRow.otCents) ? payRow.otCents : undefined;
      const localTotalCents = isSafeAmount(payRow.totalCents) ? payRow.totalCents : undefined;
      let otCents: number | undefined;
      let totalCents: number | undefined;
      let unknownReason: ReportPayMemoUnknownReason | undefined;

      if (!covered) {
        if (localOtCents === undefined || localTotalCents === undefined) {
          unknownReason = 'unavailable';
          if (issues.length === 0) addIssue(issues, 'Pay amount unavailable');
        } else if (!rate) {
          unknownReason = 'fx-missing';
          addIssue(issues, 'Missing rate — cannot convert to base currency');
        } else {
          const capturedBase = String(dayReport.pay?.currency || '').trim() || baseCurrency;
          const fx = conversionFactor(rate, baseCurrency, capturedBase, currencies);
          if (fx === null) {
            unknownReason = 'fx-missing';
            addIssue(issues, `Missing FX rate for ${(rate.currency || '').trim() || 'foreign currency'}`);
          } else {
            const nextOt = roundHalfUp(localOtCents * fx);
            const nextTotal = roundHalfUp(localTotalCents * fx);
            if (!Number.isSafeInteger(nextOt) || !Number.isSafeInteger(nextTotal)) {
              unknownReason = 'unavailable';
              addIssue(issues, 'Converted pay amount is out of range');
            } else {
              otCents = nextOt;
              totalCents = nextTotal;
            }
          }
        }
      }

      const groupKey = groupKind === 'line' && lineInfo
        ? `line:${lineInfo.lineId}`
        : `day:${dayReport.id || date || index}`;
      let group: ReportPayMemoGroup | undefined;
      if (groupKind === 'line' && lineInfo) {
        group = lineGroups.get(groupKey);
        if (!group) {
          group = {
            key: groupKey,
            section,
            kind: 'line',
            label: lineInfo.label,
            ...(lineInfo.detail ? { detail: lineInfo.detail } : {}),
            lineId: lineInfo.lineId,
            rows: [],
            otCents: 0,
            totalCents: 0,
            countedCount: 0,
            coveredCount: 0,
            unknownCount: 0,
            incomplete: false,
          };
          lineGroups.set(groupKey, group);
          lineOrder.set(groupKey, lineInfo.order);
        }
      } else {
        group = dayGroups.get(groupKey);
        if (!group) {
          group = {
            key: groupKey,
            section,
            kind: 'day',
            label: dayLabel,
            ...(date ? { detail: date } : {}),
            reportId: dayReport.id,
            ...(date ? { date } : {}),
            rows: [],
            otCents: 0,
            totalCents: 0,
            countedCount: 0,
            coveredCount: 0,
            unknownCount: 0,
            incomplete: false,
          };
          dayGroups.set(groupKey, group);
        }
      }

      const incomplete = covered ? issues.length > 0 : (issues.length > 0 || unknownReason !== undefined);
      const baseKey = `${dayReport.id || 'report'}:${sourceKey || index}`;
      const row: ReportPayMemoRow = {
        key: allRows.some(r => r.key === baseKey) ? `${baseKey}:${index}` : baseKey,
        section,
        reportId: dayReport.id || '',
        reportRevision: revisionNumber(dayReport),
        date,
        dayLabel,
        sourceKey,
        name,
        groupKey,
        groupKind,
        ...(lineInfo ? { lineId: lineInfo.lineId } : {}),
        ...(rate ? { rate } : {}),
        ...(localOtCents !== undefined ? { localOtCents } : {}),
        ...(localTotalCents !== undefined ? { localTotalCents } : {}),
        ...(otCents !== undefined ? { otCents } : {}),
        ...(totalCents !== undefined ? { totalCents } : {}),
        issues,
        covered,
        incomplete,
        ...(unknownReason ? { unknownReason } : {}),
        ...(attributionNote ? { attributionNote } : {}),
      };
      group.rows.push(row);
      allRows.push(row);
      if (covered) {
        group.coveredCount += 1;
      } else if (otCents === undefined || totalCents === undefined) {
        group.unknownCount += 1;
        group.incomplete = true;
      } else {
        group.otCents += otCents;
        group.totalCents += totalCents;
        group.countedCount += 1;
      }
      if (incomplete) group.incomplete = true;
    }
  }

  // Line groups follow the cost report's row order; day groups follow date.
  const groups: ReportPayMemoGroup[] = [
    ...[...lineGroups.values()].sort((a, b) => (lineOrder.get(a.key) ?? 0) - (lineOrder.get(b.key) ?? 0)),
    ...[...dayGroups.values()].sort((a, b) =>
      (a.date || '').localeCompare(b.date || '') || a.label.localeCompare(b.label) || a.key.localeCompare(b.key)),
  ];
  for (const group of groups) {
    group.rows.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  }

  let otCents = 0;
  let totalCents = 0;
  let countedCount = 0;
  let coveredCount = 0;
  let unknownCount = 0;
  let issueCount = 0;
  let fxMissingCount = 0;
  let unavailableCount = 0;
  let unresolvedCoverageCount = 0;
  for (const row of allRows) {
    if (row.covered) {
      coveredCount += 1;
    } else if (row.otCents !== undefined && row.totalCents !== undefined) {
      otCents += row.otCents;
      totalCents += row.totalCents;
      countedCount += 1;
    } else {
      unknownCount += 1;
      if (row.unknownReason === 'fx-missing') fxMissingCount += 1;
      else unavailableCount += 1;
    }
    if (row.issues.includes(COVERED_WITHOUT_PAYER_ISSUE)) unresolvedCoverageCount += 1;
    if (row.issues.length > 0) issueCount += 1;
  }

  const notes: string[] = [];
  if (section === 'confirmed' && omissions.missingFrozenReports > 0) {
    const n = omissions.missingFrozenReports;
    notes.push(`${n} confirmed report${n === 1 ? '' : 's'} have no frozen pay rows — omitted`);
  }
  if (section === 'draft' && omissions.missingPayReports > 0) {
    const n = omissions.missingPayReports;
    notes.push(`${n} draft report${n === 1 ? '' : 's'} in scope ${n === 1 ? 'has' : 'have'} no captured pay — omitted`);
  }
  if (section === 'draft' && correctionDraftReports > 0) {
    const n = correctionDraftReports;
    notes.push(`${n} correction draft${n === 1 ? '' : 's'} shown separately from confirmed — never added to confirmed totals`);
  }
  if (fxMissingCount > 0) {
    notes.push(`${fxMissingCount} row${fxMissingCount === 1 ? '' : 's'} excluded from base totals — currency conversion unavailable`);
  }
  if (unavailableCount > 0) {
    notes.push(`${unavailableCount} row${unavailableCount === 1 ? '' : 's'} excluded from base totals — pay amount unavailable`);
  }
  if (coveredCount > 0) {
    notes.push(`${coveredCount} covered assignment${coveredCount === 1 ? '' : 's'} not counted separately`);
  }
  if (unresolvedCoverageCount > 0) {
    notes.push(`${unresolvedCoverageCount} covered assignment${unresolvedCoverageCount === 1 ? '' : 's'} unresolved — no separately paid assignment; counted as incomplete`);
  }

  const incomplete = issueCount > 0
    || unknownCount > 0
    || (section === 'confirmed' ? omissions.missingFrozenReports > 0 : omissions.missingPayReports > 0);

  return {
    groups,
    totals: {
      otCents,
      totalCents,
      rowCount: allRows.length,
      countedCount,
      coveredCount,
      unknownCount,
      issueCount,
      reportCount,
    },
    incomplete,
    notes,
    omitted: omissions,
    correctionDraftReports,
  };
}

/** Pure read model for the opt-in overtime memo. Never mutates inputs. */
export function buildReportPayMemo(project: Project, costReport: CostReportModel): ReportPayMemoModel {
  const settings = costReport.settings;
  const baseCurrency = settings.currency || 'USD';
  const currencies = costReport.currencies?.length
    ? costReport.currencies
    : (project.budget?.currencies || []);
  const ctx: SectionContext = {
    costReport,
    baseCurrency,
    currencies,
    lines: lineInfoMap(costReport),
  };

  const dayReports = (project.dailyReports || [])
    .filter((report): report is DailyReport => !!report && typeof report === 'object')
    .slice()
    .sort((a, b) => {
      const da = reportDateOf(a);
      const db = reportDateOf(b);
      return da.localeCompare(db) || (a.id || '').localeCompare(b.id || '');
    });

  const confirmedEntries: SectionEntry[] = [];
  const draftEntries: SectionEntry[] = [];
  const confirmedSeen = new Set<string>();
  const latestConfirmedById = new Map<string, DailyReport>();
  for (const dayReport of dayReports) {
    const confirmed = latestConfirmedReport(dayReport);
    if (!confirmed) continue;
    const key = confirmed.id || `revision:${revisionNumber(confirmed)}`;
    const previous = latestConfirmedById.get(key);
    if (!previous || revisionNumber(confirmed) > revisionNumber(previous)) {
      latestConfirmedById.set(key, confirmed);
    }
  }
  const confirmedOmitted = { missingPayReports: 0, missingFrozenReports: 0 };
  const draftOmitted = { missingPayReports: 0, missingFrozenReports: 0 };
  let correctionDraftReports = 0;

  for (const dayReport of dayReports) {
    const rawStatus = (dayReport as DailyReport & { status?: string }).status;

    // Latest confirmed revision wins even while a correction draft is open,
    // and duplicate top-level records with the same report id count once.
    const confirmed = latestConfirmedReport(dayReport);
    if (confirmed) {
      const confirmedKey = confirmed.id || `revision:${revisionNumber(confirmed)}`;
      if (latestConfirmedById.get(confirmedKey) === confirmed && !confirmedSeen.has(confirmedKey)) {
        confirmedSeen.add(confirmedKey);
        const confirmedDate = reportDateOf(confirmed);
        if (inScope(confirmedDate, costReport)) {
          const frozenAvailable = hasFrozenRows(confirmed);
          if (!frozenAvailable) confirmedOmitted.missingFrozenReports += 1;
          confirmedEntries.push({
            report: confirmed,
            // Confirmed rows come only from reportedPayRows (frozen snapshot).
            rows: reportedPayRows(confirmed),
            ...(frozenAvailable ? {} : { missingFrozen: true }),
          });
        }
      }
    }

    // Current drafts are kept in their own section; confirmed top-level
    // reports never also appear as drafts.
    const isDraftCurrent = rawStatus === 'draft' || rawStatus === undefined;
    if (!isDraftCurrent) continue;
    const draftDate = reportDateOf(dayReport);
    if (!inScope(draftDate, costReport)) continue;
    // No captured pay snapshot = unsaved pay terms; omit rather than show $0.
    if (!dayReport.pay) {
      draftOmitted.missingPayReports += 1;
      continue;
    }
    const isCorrection = !!confirmed;
    if (isCorrection) correctionDraftReports += 1;
    draftEntries.push({
      report: dayReport,
      rows: reportedPayRows(dayReport),
      ...(isCorrection ? { correctionDraft: true } : {}),
    });
  }

  confirmedEntries.sort((a, b) =>
    reportDateOf(a.report).localeCompare(reportDateOf(b.report))
    || (a.report.id || '').localeCompare(b.report.id || '')
    || revisionNumber(a.report) - revisionNumber(b.report));
  draftEntries.sort((a, b) =>
    reportDateOf(a.report).localeCompare(reportDateOf(b.report))
    || (a.report.id || '').localeCompare(b.report.id || ''));

  const confirmed = buildSection('confirmed', confirmedEntries, confirmedOmitted, 0, ctx);
  const drafts = buildSection('draft', draftEntries, draftOmitted, correctionDraftReports, ctx);

  return {
    asOf: costReport.asOf,
    ...(costReport.from ? { from: costReport.from } : {}),
    ...(costReport.to ? { to: costReport.to } : {}),
    versionId: costReport.versionId,
    baseCurrency,
    settings,
    confirmed,
    drafts,
    incomplete: confirmed.incomplete || drafts.incomplete,
  };
}
