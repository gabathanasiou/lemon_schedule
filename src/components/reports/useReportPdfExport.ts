import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CalendarVersion,
  Project,
  ReportBlock,
  ReportDesign,
  ReportPageSetup,
  ScheduleVersion,
} from '../../types';
import type { ReportDaybreakData, ReportPrintOptions, ReportScopeFilter } from '../../lib/reportData';
import { reportOutputSetup } from '../../lib/reportPage';
import { prepareSunWeatherForDesign } from '../../lib/reportWeather';
import { exportReportPdf, UnsupportedReportContentError } from '../../lib/pdf/exportReport';
import { pdfDebug } from '../../lib/pdf/debug';
import { ELEMENT_CATEGORIES, getLabel } from '../../lib/categories';
import { COLLECTION_LABELS } from '../../lib/reportBlocks';
import { reportPdfFilename } from '../../lib/reportOutputName';
import { findReportPageOverflow, ReportPageOverflowError } from '../../lib/reportOverflow';

export type ReportPdfBusyStage = 'preparing' | 'engine' | 'fonts' | 'serialize' | 'render' | 'save';
export type ReportPdfErrorKind = 'timeout' | 'unsupported' | 'empty' | 'overflow' | 'failed';

export interface ReportPdfExportJob {
  design: ReportDesign;
  scopeFilter?: ReportScopeFilter;
  printOptions?: ReportPrintOptions;
  callSheetBlocks?: ReportBlock[];
  /** Job originated from the print dialog (empty output may restore it). */
  dialogOrigin?: boolean;
  setup: ReportPageSetup;
  filename: string;
  /** Snapshot at submission: retries/handoff never read a switched project. */
  project: Project;
  version: ScheduleVersion;
  calendarVersion: CalendarVersion;
  daybreak: ReportDaybreakData;
}

export interface ReportPdfExportRenderJob extends ReportPdfExportJob {
  runId: number;
}

export type ReportPdfExportFeedback =
  | {
    phase: 'busy';
    stage: ReportPdfBusyStage;
    designName: string;
    scopeLabel: string;
    filename: string;
  }
  | {
    phase: 'error';
    kind: ReportPdfErrorKind;
    detail: string;
    designName: string;
    scopeLabel: string;
    filename: string;
    job: ReportPdfExportJob;
  };

export interface ReportPdfExportConfig {
  project: Project;
  version?: ScheduleVersion;
  calendarVersion?: CalendarVersion;
  daybreak: ReportDaybreakData;
}

export const REPORT_EXPORT_READY_TIMEOUT_MS = 15_000;

export function classifyReportPdfError(error: unknown): { kind: ReportPdfErrorKind; detail: string } {
  const detail = error instanceof Error ? error.message : String(error);
  if (error instanceof UnsupportedReportContentError) return { kind: 'unsupported', detail };
  if (error instanceof ReportPageOverflowError) return { kind: 'overflow', detail };
  if (/No report pages to export|No pages match/i.test(detail)) return { kind: 'empty', detail };
  if ((error instanceof Error && /^TimeoutError$/i.test(error.name)) || /timed out|timeout/i.test(detail)) {
    return { kind: 'timeout', detail };
  }
  return { kind: 'failed', detail };
}

function categoryKeyLabel(project: Project | undefined, key: string | number): string {
  const k = String(key);
  const custom = project?.customCategories?.find((c) => c.key === k);
  const builtin = ELEMENT_CATEGORIES.find((c) => c.key === k);
  return getLabel(k, custom?.label || builtin?.label || k, project?.categoryLabels);
}

/** Human summary of the submitted scope for the status panel. */
export function reportScopeSummary(
  scopeFilter: ReportScopeFilter | undefined,
  daybreak: ReportDaybreakData,
  project?: Project,
): string {
  const scopes = scopeFilter?.scopes || [];
  if (scopes.length === 0) return 'All items';
  const totalDays = daybreak.sections.filter((s) => !s.isPinned).length;
  const parts = scopes.map((scope) => {
    const include = scope.include || [];
    if (scope.collection === 'days') {
      if (include.length === 0) return 'No days';
      if (include.length === 1) {
        const target = String(include[0]);
        const section = daybreak.sections.find((s) => String(s.index) === target);
        if (section && !section.isPinned && section.chronoDay > 0 && section.date) {
          return `Day ${section.chronoDay} (${section.date})`;
        }
      }
      if (totalDays > 0 && include.length >= totalDays) return 'All days';
      return totalDays > 0 ? `${include.length} of ${totalDays} days` : `${include.length} days`;
    }
    const base = COLLECTION_LABELS[scope.collection] || scope.collection;
    const label = scope.category ? `${base} (${scope.category})` : base;
    if (include.length === 0) return `${label}: none`;
    if (scope.collection === 'categories') {
      const names = include.map((k) => categoryKeyLabel(project, k));
      return `${label}: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''}`;
    }
    return `${label}: ${include.length} selected`;
  });
  return parts.join(' · ');
}

function buildReportPdfJob(
  input: Pick<ReportPdfExportJob, 'design' | 'scopeFilter' | 'printOptions' | 'callSheetBlocks' | 'dialogOrigin'>,
  snapshot: Pick<ReportPdfExportJob, 'project' | 'version' | 'calendarVersion' | 'daybreak'>,
): ReportPdfExportJob {
  // One shared setup helper drives print, preview and PDF (item 386).
  const setup = reportOutputSetup(input.design, input.printOptions);
  const filename = reportPdfFilename({
    projectTitle: snapshot.project.title,
    designName: input.design.name,
    scopeFilter: input.scopeFilter,
    daybreak: snapshot.daybreak,
  });
  return { ...snapshot, ...input, setup, filename };
}

/**
 * One report PDF export in flight from before weather preparation through the
 * final cleanup. The synchronous ref guard blocks a second submission even
 * before React renders the busy state; the busy/error feedback carries the
 * snapshot job so Retry and Print… keep the same project/scope/orientation.
 */
export function useReportPdfExport({ project, version, calendarVersion, daybreak }: ReportPdfExportConfig) {
  const [feedback, setFeedback] = useState<ReportPdfExportFeedback | null>(null);
  const [renderJob, setRenderJob] = useState<ReportPdfExportRenderJob | null>(null);
  const inFlightRef = useRef(false);
  const runIdRef = useRef(0);
  const mountedRef = useRef(true);
  const hostNodeRef = useRef<HTMLDivElement | null>(null);
  const pendingReadyRef = useRef<{
    runId: number;
    timer: ReturnType<typeof setTimeout>;
    resolve: () => void;
    reject: (error: Error) => void;
  } | null>(null);
  const configRef = useRef<ReportPdfExportConfig>({ project, version, calendarVersion, daybreak });
  configRef.current = { project, version, calendarVersion, daybreak };

  /** Scoped ref to the off-screen export host — never a global DOM query. */
  const exportHostRef = useCallback((node: HTMLDivElement | null) => {
    hostNodeRef.current = node;
    if (!node) {
      const pending = pendingReadyRef.current;
      if (pending) {
        // StrictMode detaches/reattaches refs in dev; only fail if the host is
        // still gone after the current commit settles.
        queueMicrotask(() => {
          if (hostNodeRef.current !== null || pendingReadyRef.current !== pending) return;
          pendingReadyRef.current = null;
          clearTimeout(pending.timer);
          pending.reject(new Error('Report view closed before it was ready'));
        });
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runIdRef.current += 1;
      inFlightRef.current = false;
      const pending = pendingReadyRef.current;
      pendingReadyRef.current = null;
      if (pending) {
        clearTimeout(pending.timer);
        pending.resolve();
      }
      hostNodeRef.current = null;
    };
  }, []);

  const waitForHostReady = (runId: number): Promise<void> => new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (pendingReadyRef.current?.runId === runId) pendingReadyRef.current = null;
      reject(new Error('Report view took too long to become ready'));
    }, REPORT_EXPORT_READY_TIMEOUT_MS);
    pendingReadyRef.current = { runId, timer, resolve, reject };
  });

  const runJob = async (job: ReportPdfExportJob): Promise<boolean> => {
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    const runId = ++runIdRef.current;
    const designName = job.design.name || 'Report';
    const scopeLabel = reportScopeSummary(job.scopeFilter, job.daybreak, job.project);
    const setBusy = (stage: ReportPdfBusyStage) => {
      if (!mountedRef.current || runIdRef.current !== runId) return;
      setFeedback({ phase: 'busy', stage, designName, scopeLabel, filename: job.filename });
    };
    setBusy('preparing');
    try {
      try {
        await prepareSunWeatherForDesign(job.project, job.version, job.calendarVersion, job.daybreak, job.design);
      } catch {
        /* best-effort, as before */
      }
      if (!mountedRef.current || runIdRef.current !== runId) return false;
      const ready = waitForHostReady(runId);
      setRenderJob({ ...job, runId });
      await ready;
      if (!mountedRef.current || runIdRef.current !== runId) return false;
      const root = hostNodeRef.current?.querySelector<HTMLElement>('.report-root') ?? null;
      if (!root) throw new Error('Report view is not ready');
      if (root.querySelectorAll('.report-page').length === 0) throw new Error('No report pages to export');
      const overflow = findReportPageOverflow(root);
      if (overflow) throw new ReportPageOverflowError(overflow.page);
      await exportReportPdf(root, job.design, job.filename, job.setup, (stage) => setBusy(stage));
      if (mountedRef.current && runIdRef.current === runId) setFeedback(null);
      return true;
    } catch (error) {
      if (mountedRef.current && runIdRef.current === runId) {
        const { kind, detail } = classifyReportPdfError(error);
        setFeedback({ phase: 'error', kind, detail, designName, scopeLabel, filename: job.filename, job });
      }
      return true;
    } finally {
      if (runIdRef.current === runId) {
        const pending = pendingReadyRef.current;
        if (pending && pending.runId === runId) {
          pendingReadyRef.current = null;
          clearTimeout(pending.timer);
        }
        inFlightRef.current = false;
        if (mountedRef.current) setRenderJob(null);
      }
    }
  };

  const startReportExport = (
    design: ReportDesign,
    scopeFilter?: ReportScopeFilter,
    printOptions?: ReportPrintOptions,
    callSheetBlocks?: ReportBlock[],
    dialogOrigin?: boolean,
  ): boolean => {
    if (inFlightRef.current) return false;
    const cfg = configRef.current;
    if (!cfg.version || !cfg.calendarVersion) return false;
    const snapshot = {
      project: cfg.project,
      version: cfg.version,
      calendarVersion: cfg.calendarVersion,
      daybreak: { sections: cfg.daybreak.sections, computedRows: cfg.daybreak.computedRows },
    };
    const job = buildReportPdfJob({ design, scopeFilter, printOptions, callSheetBlocks, dialogOrigin }, snapshot);
    pdfDebug('export:queued', { filename: job.filename, paper: job.setup.size, orientation: job.setup.orientation, scale: job.setup.scale });
    void runJob(job);
    return true;
  };

  const markRenderReady = (runId?: number) => {
    pdfDebug('export:ready');
    const pending = pendingReadyRef.current;
    if (!pending || (runId !== undefined && pending.runId !== runId)) return;
    pendingReadyRef.current = null;
    clearTimeout(pending.timer);
    pending.resolve();
  };

  const retryReportExport = (): boolean => {
    if (inFlightRef.current || !feedback || feedback.phase !== 'error') return false;
    if (feedback.kind === 'empty' || feedback.kind === 'unsupported' || feedback.kind === 'overflow') return false;
    void runJob(feedback.job);
    return true;
  };

  const dismissReportExportError = () => {
    if (inFlightRef.current) return;
    setFeedback((current) => (current && current.phase === 'error' ? null : current));
  };

  return {
    feedback,
    busy: feedback?.phase === 'busy',
    renderJob,
    exportHostRef,
    startReportExport,
    markRenderReady,
    retryReportExport,
    dismissReportExportError,
  };
}
