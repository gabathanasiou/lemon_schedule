import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import type { DailyReport } from '../../../../types';
import { compareDailyReport } from '../../../../lib/dailyReportRegeneration';
import { formatDateShort } from '../../../../lib/utils';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
import RadioList from '../../../RadioList';
import Checkbox from '../../../Checkbox';

/**
 * RM-361 Wave 1 — Regenerate daily report comparison.
 *
 * Compares the report's saved plan with the current day's live baseline.
 * Opening the modal makes NO changes: it writes nothing and never dispatches.
 * The coordinator verifies a moved/ambiguous day, reviews the grouped change
 * preview, then applies either Keep recorded values (default) or explicitly
 * confirms Start fresh. Cancel closes without writes. Any change to the
 * report or live snapshot invalidates prior confirmations and asks for a
 * fresh review of the updated preview.
 */

export type RegenerationApplyMode = 'keep' | 'fresh';

export interface RegenerateReportModalProps {
  report: DailyReport;
  /** Latest live actor snapshot (its baseline is compared with `report`). */
  current: DailyReport;
  locked: boolean;
  onClose: () => void;
  onApply: (mode: RegenerationApplyMode) => void;
}

type RegenerationChange = ReturnType<typeof compareDailyReport>['changes'][number];

const CHANGE_GROUPS: { kind: RegenerationChange['kind']; title: string; note: string }[] = [
  {
    kind: 'review',
    title: 'Needs review',
    note: 'Hours never transfer to a replacement.',
  },
  {
    kind: 'updated',
    title: 'Updated',
    note: 'Recorded times stay as entered.',
  },
  {
    kind: 'added',
    title: 'Added',
    note: 'New rows start unreported, even if the day was previously marked complete.',
  },
  {
    kind: 'removed',
    title: 'Removed',
    note: 'Removed rows with recorded work stay visible as “No longer scheduled” and count once.',
  },
];

const GROUP_PILL = 'inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--ui-text-muted)]';
const SOURCE_LABEL = 'text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]';
const STALE_MESSAGE = 'The plan or report changed while this comparison was open — the preview has been refreshed. Review it and confirm again.';

interface SourceFacts {
  dayLabel: string;
  date: string;
  schedule: string;
  calendar: string;
}

function sourceFacts(report: DailyReport): SourceFacts {
  return {
    dayLabel: report.baseline.dayLabel || report.source.dayLabel || '',
    date: report.baseline.date || report.source.date || '',
    schedule: report.source.scheduleVersionName || report.source.scheduleVersionId || '—',
    calendar: report.source.calendarVersionName || report.source.calendarVersionId || '—',
  };
}

function displayDate(date: string): string {
  return formatDateShort(date) || date || '—';
}

function revealInModal(el: HTMLElement | null): void {
  if (!el || !el.isConnected) return;
  const reduceMotion = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
}

function reviewSignature(report: DailyReport, current: DailyReport): string {
  return JSON.stringify({
    report: {
      id: report.id,
      revision: report.revision,
      baseline: report.baseline,
      actuals: report.actuals,
      source: report.source,
    },
    current: {
      id: current.id,
      revision: current.revision,
      baseline: current.baseline,
      actuals: current.actuals,
      source: current.source,
    },
  });
}

const SourceColumn: React.FC<{ title: string; facts: SourceFacts }> = ({ title, facts }) => (
  <div className="min-w-0 rounded border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-2.5 py-2 text-[11px]">
    <div className={`mb-1 ${SOURCE_LABEL}`}>{title}</div>
    <div className="space-y-0.5 text-[color:var(--ui-text-muted)]">
      <div className="flex gap-1.5">
        <span className="shrink-0 text-[color:var(--ui-text-faint)]">Day</span>
        <span className="min-w-0 truncate text-[color:var(--ui-text-strong)]">
          {facts.dayLabel || '—'} · {displayDate(facts.date)}
        </span>
      </div>
      <div className="flex gap-1.5">
        <span className="shrink-0 text-[color:var(--ui-text-faint)]">Schedule</span>
        <span className="min-w-0 truncate" title={facts.schedule}>{facts.schedule}</span>
      </div>
      <div className="flex gap-1.5">
        <span className="shrink-0 text-[color:var(--ui-text-faint)]">Calendar</span>
        <span className="min-w-0 truncate" title={facts.calendar}>{facts.calendar}</span>
      </div>
    </div>
  </div>
);

function ChangeList({ rows }: { rows: RegenerationChange[] }) {
  return (
    <ul className="space-y-1">
      {rows.map(({ label, before, after }, index) => (
        <li key={`${label}:${index}`} className="text-[color:var(--ui-text)]">
          {label.replace(/^Day · /, '')}{' '}
          <span className="ml-1 tabular-nums">
            {before && <span className="text-[color:var(--ui-text-muted)]">{before}</span>}
            {before && after && <span className="text-[color:var(--ui-text-faint)]"> → </span>}
            {after && <strong className="font-semibold text-[color:var(--ui-text-strong)]">{after}</strong>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ChangeGroup({ group }: { group: typeof CHANGE_GROUPS[number] & { rows: RegenerationChange[] } }) {
  const byOutcome = new Map<string, RegenerationChange[]>();
  const dayChanges: RegenerationChange[] = [];
  for (const change of group.rows) {
    if (change.kind === 'updated' && /^Day · (General call|Planned wrap|First call|Planned lunch)/.test(change.label)) {
      dayChanges.push(change);
      continue;
    }
    const rows = byOutcome.get(change.outcome);
    if (rows) rows.push(change);
    else byOutcome.set(change.outcome, [change]);
  }
  return (
    <div data-regeneration-group={group.kind} className="space-y-2 text-xs [overflow-wrap:anywhere]">
      <h5 className="font-semibold text-[color:var(--ui-text-strong)]">
        {group.title} ({group.rows.length}) <span className="ml-1 font-normal text-[color:var(--ui-text-muted)]">{group.note}</span>
      </h5>
      {dayChanges.length > 0 && <ChangeList rows={dayChanges} />}
      {Array.from(byOutcome, ([outcome, rows]) => {
        const content = <>
          <ChangeList rows={rows} />
          <p className="mt-1 text-[11px] text-[color:var(--ui-text-muted)]">{outcome}</p>
        </>;
        if (rows.length < 3 || group.kind === 'review') return <div key={outcome}>{content}</div>;
        const [first] = rows;
        const category = first.label.split(' · ')[0];
        const sameCategory = rows.every(row => row.label.startsWith(`${category} · `));
        const sameTimes = first.before && first.after && rows.every(row => row.before === first.before && row.after === first.after);
        const title = category === 'Call' ? 'Crew calls' : category.endsWith(' call') ? `${category}s` : category;
        return (
          <details key={outcome}>
            <summary className="cursor-pointer py-1 text-[color:var(--ui-text-strong)]">
              {sameCategory ? title : group.title} ({rows.length})
              {sameTimes && <span className="ml-2 tabular-nums">{first.before} → {first.after}</span>}
            </summary>
            <div className="pl-4">{content}</div>
          </details>
        );
      })}
    </div>
  );
}

const RegenerateReportModal: React.FC<RegenerateReportModalProps> = ({
  report, current, locked, onClose, onApply,
}) => {
  const comparison = useMemo(
    () => compareDailyReport(report, current.baseline),
    [report, current.baseline],
  );
  const changes = comparison.changes;
  const recordedCount = comparison.recordedCount;

  const grouped = useMemo(
    () => CHANGE_GROUPS
      .map(group => ({ ...group, rows: changes.filter(change => change.kind === group.kind) }))
      .filter(group => group.rows.length > 0),
    [changes],
  );

  const movedReasons = useMemo(() => {
    const reasons: string[] = [];
    const saved = report.baseline;
    const live = current.baseline;
    if ((saved.date || '') !== (live.date || '')) {
      reasons.push(`Date changed from ${displayDate(saved.date)} to ${displayDate(live.date)}.`);
    }
    if (saved.dayLabel !== live.dayLabel) {
      reasons.push(`Day label changed from ${saved.dayLabel || '—'} to ${live.dayLabel || '—'}.`);
    } else if (saved.chronoDay !== live.chronoDay) {
      reasons.push(`Production day position changed from ${saved.chronoDay} to ${live.chronoDay}.`);
    }
    const savedRow = report.source.governingRowId || '';
    const liveRow = current.source.governingRowId || '';
    if (savedRow !== liveRow) {
      reasons.push(savedRow && liveRow
        ? 'The governing day row changed — the day may have been moved, swapped or copied.'
        : 'The day match is ambiguous — a governing day row is missing on one side.');
    }
    const savedDayId = report.source.productionDayId || '';
    const liveDayId = current.source.productionDayId || '';
    if (savedDayId !== liveDayId) {
      reasons.push(savedDayId && liveDayId
        ? 'The production day identity changed — this comparison may belong to a different day.'
        : 'The day match is ambiguous — a production day identity is missing on one side.');
    }
    return reasons;
  }, [report, current]);
  const dayMoved = movedReasons.length > 0;

  const savedFacts = useMemo(() => sourceFacts(report), [report]);
  const liveFacts = useMemo(() => sourceFacts(current), [current]);
  const versionsChanged = savedFacts.schedule !== liveFacts.schedule || savedFacts.calendar !== liveFacts.calendar;

  const signature = useMemo(() => reviewSignature(report, current), [report, current]);
  const signatureRef = useRef(signature);

  const [mode, setMode] = useState<RegenerationApplyMode>('keep');
  const [freshConfirmed, setFreshConfirmed] = useState(false);
  const [sourceVerified, setSourceVerified] = useState(false);
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  const [staleEvent, setStaleEvent] = useState(0);
  const staleRef = useRef<HTMLDivElement>(null);
  const stalePromptRef = useRef<HTMLDivElement>(null);
  const freshRef = useRef<HTMLDivElement>(null);
  const handledStaleEventRef = useRef(0);

  // Peer edits / undo / a refreshed live snapshot change the comparison under
  // the open modal: block apply on that very render, then reset every
  // confirmation and require an explicit re-review of the updated preview.
  // `staleEvent` increments on EVERY invalidation, even consecutive ones with
  // the same message string, so the reveal/focus effect always runs again.
  const pendingChange = signatureRef.current !== signature;
  useEffect(() => {
    if (!pendingChange) return;
    signatureRef.current = signature;
    setMode('keep');
    setFreshConfirmed(false);
    setSourceVerified(false);
    setReviewConfirmed(false);
    setStaleNotice(STALE_MESSAGE);
    setStaleEvent(n => n + 1);
  }, [pendingChange, signature]);
  const staleMessage = pendingChange ? STALE_MESSAGE : staleNotice;

  // A peer change under a scrolled modal must not leave the re-review prompt
  // (and its unchecked box) offscreen. Reveal the prompt and move focus to it
  // for keyboard/screen-reader users; never focus while locked/read-only.
  useEffect(() => {
    if (staleEvent === 0 || !staleNotice || handledStaleEventRef.current === staleEvent) return;
    handledStaleEventRef.current = staleEvent;
    revealInModal(staleRef.current);
    const prompt = stalePromptRef.current;
    if (!locked && prompt && prompt.isConnected) prompt.focus({ preventScroll: true });
  }, [staleEvent, staleNotice, locked]);

  useEffect(() => {
    if (mode === 'fresh') revealInModal(freshRef.current);
  }, [mode]);

  const selectMode = useCallback((id: string | number) => {
    const next: RegenerationApplyMode = id === 'fresh' ? 'fresh' : 'keep';
    setMode(prev => (prev === next ? prev : next));
    setFreshConfirmed(false);
  }, []);

  const recordedLabel = recordedCount === 0
    ? 'No recorded entries'
    : `${recordedCount} recorded ${recordedCount === 1 ? 'entry' : 'entries'}`;

  const modeItems = useMemo(() => [
    {
      id: 'keep',
      label: (
        <span className="block min-w-0 whitespace-normal text-left">
          <span className="block text-xs font-medium text-[color:var(--ui-text-strong)]">Keep recorded values</span>
          <span className="mt-0.5 block text-[11px] leading-relaxed whitespace-normal text-[color:var(--ui-text-muted)]">
            Refresh the plan in a new draft revision. Actual times, attendance, exceptions, notes, progress and report-only additions carry over; a revised planned time never becomes an actual.
          </span>
        </span>
      ),
    },
    {
      id: 'fresh',
      label: (
        <span className="block min-w-0 whitespace-normal text-left">
          <span className="block text-xs font-medium text-[color:var(--ui-text-strong)]">Start fresh</span>
          <span className="mt-0.5 block text-[11px] leading-relaxed whitespace-normal text-[color:var(--ui-text-muted)]">
            Use the current plan with blank actuals and no report-only changes. {recordedLabel} will be set aside; the previous revision stays available for recovery.
          </span>
        </span>
      ),
    },
  ], [recordedLabel]);

  const freshConfirmLabel = recordedCount > 0
    ? `I understand — set aside ${recordedLabel} and start fresh.`
    : 'I understand — start fresh with blank actuals.';

  const canApply = !locked
    && !pendingChange
    && (!dayMoved || sourceVerified)
    && (mode === 'keep' || freshConfirmed)
    && (!staleNotice || reviewConfirmed);

  const apply = useCallback(() => {
    if (!canApply) return;
    onApply(mode);
  }, [canApply, onApply, mode]);

  return (
    <Modal
      open
      onClose={onClose}
      title="Regenerate daily report"
      icon={<RefreshCw className="w-4 h-4" />}
      width="max-w-4xl"
      footer={
        <ModalFooter>
          <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
          <ModalFooterButton
            data-modal-confirm
            onClick={apply}
            disabled={!canApply}
            title={locked ? 'View only — regenerating is locked' : undefined}
          >
            {mode === 'keep' ? 'Keep recorded values' : 'Start fresh'}
          </ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="space-y-5 p-6" data-daily-report-regenerate>
        {locked && (
          <p role="status" className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]" data-regeneration-locked>
            View only — regenerating is locked. You can still inspect this comparison.
          </p>
        )}

        {staleMessage && (
          <div ref={staleRef} className="space-y-2 [scroll-margin-top:8px]" data-regeneration-stale>
            <div
              ref={stalePromptRef}
              role="alert"
              tabIndex={-1}
              className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300 outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
              <span>{staleMessage}</span>
            </div>
            <Checkbox
              variant="plain"
              checked={reviewConfirmed}
              onChange={setReviewConfirmed}
              disabled={locked}
              label={<span className="text-xs text-[color:var(--ui-text-strong)]">I reviewed the updated comparison.</span>}
            />
          </div>
        )}

        <section className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] p-3 space-y-2" data-regeneration-source>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Source check</h4>
            <span className={GROUP_PILL} data-regeneration-source-state={dayMoved ? 'moved' : 'same'}>
              {dayMoved ? 'Day moved or match ambiguous — verify' : 'Same production day'}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <SourceColumn title="Saved report" facts={savedFacts} />
            <SourceColumn title="Current day" facts={liveFacts} />
          </div>
          {versionsChanged && (
            <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]" data-regeneration-version-change>
              Plan source changed from {savedFacts.schedule} / {savedFacts.calendar} to {liveFacts.schedule} / {liveFacts.calendar}.
            </p>
          )}
          {dayMoved && (
            <div className="space-y-2 pt-1">
              <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300" data-regeneration-moved>
                <div className="flex items-start gap-2">
                  <TriangleAlert className="w-3.5 h-3.5 shrink-0 mt-px" />
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold">Verify this is the same production day before regenerating.</p>
                    <ul className="list-disc space-y-0.5 pl-4">
                      {movedReasons.map(reason => <li key={reason}>{reason}</li>)}
                    </ul>
                  </div>
                </div>
              </div>
              <div data-regeneration-source-verify>
                <Checkbox
                  variant="plain"
                  checked={sourceVerified}
                  onChange={setSourceVerified}
                  disabled={locked}
                  label={<span className="text-xs text-[color:var(--ui-text-strong)]">I verified that the current day is the same production day as this report.</span>}
                />
              </div>
            </div>
          )}
        </section>

        <section className="space-y-3" data-regeneration-preview>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h4 className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Changes preview</h4>
            <span className="text-[11px] text-[color:var(--ui-text-faint)]">
              {changes.length} {changes.length === 1 ? 'change' : 'changes'}
            </span>
          </div>
          {grouped.length === 0 ? (
            <div className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-4 text-center text-xs text-[color:var(--ui-text-muted)]" data-regeneration-empty>
              No plan differences were found between this report&rsquo;s saved plan and the current day.
            </div>
          ) : grouped.map(group => (
            <ChangeGroup key={group.kind} group={group} />
          ))}
        </section>

        <section className="space-y-2" data-regeneration-mode>
          <h4 className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Regeneration choice</h4>
          <RadioList
            aria-label="Regeneration choice"
            value={mode}
            onChange={selectMode}
            items={modeItems}
            disabled={locked}
          />
          {mode === 'fresh' && (
            <div ref={freshRef} className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] p-3 [scroll-margin-bottom:8px]" data-regeneration-fresh>
              <Checkbox
                variant="plain"
                checked={freshConfirmed}
                onChange={setFreshConfirmed}
                disabled={locked}
                label={<span className="text-xs text-[color:var(--ui-text-strong)]">{freshConfirmLabel}</span>}
              />
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
};

export default RegenerateReportModal;
