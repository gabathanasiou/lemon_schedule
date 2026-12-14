import React from 'react';
import { Loader2, Printer, TriangleAlert } from 'lucide-react';
import Button from '../Button';
import type { ReportPdfBusyStage, ReportPdfErrorKind, ReportPdfExportFeedback } from './useReportPdfExport';

export function pdfExportBusyLabel(stage: ReportPdfBusyStage): string {
  switch (stage) {
    case 'engine': return 'Loading PDF engine…';
    case 'fonts': return 'Loading PDF fonts…';
    case 'serialize':
    case 'preparing': return 'Preparing report…';
    case 'save': return 'Saving PDF…';
    case 'render':
    default: return 'Building PDF…';
  }
}

export function pdfExportErrorLabel(kind: ReportPdfErrorKind): string {
  switch (kind) {
    case 'timeout': return 'PDF export took too long — try one day or use Print.';
    case 'unsupported': return 'This report cannot be exported as PDF — use Print.';
    case 'empty': return 'No pages match your selection.';
    case 'overflow': return '';
    case 'failed':
    default: return 'PDF export failed — try again or use Print.';
  }
}

function sanitizedFeedbackDetail(detail: string): string {
  return detail.replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** The standard unsupported label/action already says "use Print"; strip a
 *  duplicate trailing phrase from the engine's own reason. */
function unsupportedReason(detail: string): string {
  return sanitizedFeedbackDetail(detail)
    .replace(/\s*(?:—|–|-)?\s*Use Print(?: instead)?\.?\s*$/i, '')
    .trim();
}

interface ReportOutputFeedbackProps {
  feedback: ReportPdfExportFeedback | null;
  printIssue: string | null;
  onRetry: () => void;
  onPrintFallback: () => void;
  onDismissExport: () => void;
  onDismissPrintIssue: () => void;
}

const FLOATING_PANEL = 'fixed bottom-6 right-6 z-[60] print:hidden rounded-lg bg-zinc-900 px-4 py-3 text-xs text-white shadow-2xl';

/** Export busy/error status panel + native-print zero-page notice. */
const ReportOutputFeedback: React.FC<ReportOutputFeedbackProps> = ({
  feedback,
  printIssue,
  onRetry,
  onPrintFallback,
  onDismissExport,
  onDismissPrintIssue,
}) => {
  const errorDetail = feedback?.phase === 'error'
    ? (feedback.kind === 'unsupported'
      ? unsupportedReason(feedback.detail || '')
      : sanitizedFeedbackDetail(feedback.detail || ''))
    : '';
  const showDetail = feedback?.phase === 'error'
    && (feedback.kind === 'failed' || feedback.kind === 'unsupported' || feedback.kind === 'overflow')
    && !!errorDetail;

  if (feedback) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-pdf-export-feedback={feedback.phase}
        title={feedback.filename}
        className={`${FLOATING_PANEL} ${feedback.phase === 'error' ? 'max-w-sm' : 'flex items-center gap-2.5'}`}
      >
        {feedback.phase === 'busy' ? (
          <>
            <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
            <div className="min-w-0">
              <span className="block">{pdfExportBusyLabel(feedback.stage)}</span>
              <span className="mt-0.5 block text-[10px] text-white/65 break-words">
                {feedback.designName} · {feedback.scopeLabel}
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-start gap-2.5">
              <TriangleAlert className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
              <span className="min-w-0">
                {pdfExportErrorLabel(feedback.kind)}
                <span className="mt-1 block text-[10px] text-white/65 break-words">
                  {feedback.designName} · {feedback.scopeLabel}
                </span>
                {showDetail && (
                  <span className={`mt-1 block ${feedback.kind === 'overflow' ? 'text-[11px] text-white' : 'text-[10px] text-white/65'} break-words`}>
                    {errorDetail}
                  </span>
                )}
              </span>
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
              {feedback.kind !== 'empty' && feedback.kind !== 'unsupported' && feedback.kind !== 'overflow' && (
                <Button theme="dark" variant="outline" size="minimal" onClick={onRetry}>
                  Retry
                </Button>
              )}
              {feedback.kind !== 'empty' && feedback.kind !== 'overflow' && (
                <Button theme="dark" variant="outline" size="minimal" onClick={onPrintFallback}>
                  <Printer className="mr-1 w-3 h-3" aria-hidden="true" />
                  Print…
                </Button>
              )}
              <Button theme="dark" variant="outline" size="minimal" onClick={onDismissExport}>
                Dismiss
              </Button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (!printIssue) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-report-print-feedback="error"
      className={`${FLOATING_PANEL} max-w-sm`}
    >
      <div className="flex items-start gap-2.5">
        <TriangleAlert className="w-4 h-4 shrink-0 text-rose-400" aria-hidden="true" />
        <span className="min-w-0">{printIssue}</span>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
        <Button theme="dark" variant="outline" size="minimal" onClick={onDismissPrintIssue}>
          Dismiss
        </Button>
      </div>
    </div>
  );
};

export default ReportOutputFeedback;
export type { ReportOutputFeedbackProps };
