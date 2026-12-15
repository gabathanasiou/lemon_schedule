import React, { useMemo } from 'react';
import { History } from 'lucide-react';
import { SearchMenu, useKitTheme } from '@gabriel/ui-kit';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import type { DailyReport } from '../../../../types';
import { formatDailyReportCapturedAt } from '../../../../lib/dailyReport';
import { formatDateShort } from '../../../../lib/utils';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';

type ReportSnapshot = Omit<DailyReport, 'history'>;

export interface ReportHistoryModalProps {
  reports: DailyReport[];
  onClose: () => void;
  /** Receives the clicked snapshot — the current report or an earlier revision. */
  onSelect: (report: DailyReport) => void;
}

interface HistoryEntry {
  key: string;
  snapshot: ReportSnapshot;
  isCurrent: boolean;
  /** Earlier revisions preceding this snapshot (earlier entries only). */
  preceding?: ReportSnapshot[];
}

/** Flat snapshot copy — stored history entries must never carry nested history. */
function flatSnapshot(snapshot: ReportSnapshot): ReportSnapshot {
  const { history: _dropped, ...rest } = snapshot as ReportSnapshot & { history?: ReportSnapshot[] };
  return rest;
}

const BADGE = 'inline-flex shrink-0 items-center rounded-full border border-[color:var(--ui-border)] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider';

function reportDate(snapshot: ReportSnapshot): string {
  return snapshot.source?.date || snapshot.baseline?.date || '';
}

function reportDayLabel(snapshot: ReportSnapshot): string {
  return snapshot.baseline?.dayLabel || snapshot.source?.dayLabel || 'Untitled day';
}

function sourceVersions(snapshot: ReportSnapshot): string[] {
  const schedule = snapshot.source?.scheduleVersionName || snapshot.source?.scheduleVersionId;
  const calendar = snapshot.source?.calendarVersionName || snapshot.source?.calendarVersionId;
  return [schedule, calendar].filter((v): v is string => Boolean(v));
}

function buildHistoryEntries(reports: DailyReport[]): HistoryEntry[] {
  const sorted = [...reports].sort((a, b) => {
    const date = reportDate(b).localeCompare(reportDate(a));
    if (date !== 0) return date;
    const label = reportDayLabel(a).localeCompare(reportDayLabel(b));
    if (label !== 0) return label;
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  });
  const entries: HistoryEntry[] = [];
  for (const report of sorted) {
    entries.push({
      key: `${report.id}::current::${report.revision}`,
      snapshot: report,
      isCurrent: true,
    });
    const earlier = (report.history ?? [])
      .filter(s => !(s.revision === report.revision && s.createdAt === report.createdAt))
      .sort((a, b) => (b.revision - a.revision) || (b.createdAt || '').localeCompare(a.createdAt || ''));
    earlier.forEach((snapshot, index) => {
      const preceding = (report.history ?? [])
        .filter(s => s.revision < snapshot.revision)
        .map(s => flatSnapshot(s))
        .sort((a, b) => a.revision - b.revision);
      entries.push({
        key: `${report.id}::earlier::${index}::${snapshot.revision}`,
        snapshot,
        isCurrent: false,
        preceding,
      });
    });
  }
  return entries;
}

/**
 * RM-361 Wave 1 — searchable report history. Lists every saved report
 * (including days later removed from the schedule) plus each report's flat
 * revision snapshots. Picking a row hands that captured snapshot to the
 * parent, which renders it read-only and closes this dialog.
 */
const ReportHistoryModal: React.FC<ReportHistoryModalProps> = ({ reports, onClose, onSelect }) => {
  const ambient = useKitTheme();

  const { items, entryByKey } = useMemo(() => {
    const entries = buildHistoryEntries(reports);
    const byKey = new Map(entries.map(entry => [entry.key, entry]));
    const menuItems: SearchMenuItem[] = entries.map(({ key, snapshot, isCurrent }) => {
      const date = reportDate(snapshot);
      const label = reportDayLabel(snapshot);
      const versions = sourceVersions(snapshot);
      const captured = formatDailyReportCapturedAt(snapshot.createdAt);
      const schedule = snapshot.source?.scheduleVersionName || snapshot.source?.scheduleVersionId || '';
      const calendar = snapshot.source?.calendarVersionName || snapshot.source?.calendarVersionId || '';
      return {
        id: key,
        label: `${label} · ${formatDateShort(date)} · ${isCurrent ? 'Current' : 'Earlier'} revision ${snapshot.revision}`,
        fields: [
          { label: 'Day', value: label },
          { label: 'Original date', value: `${date} ${formatDateShort(date)}` },
          { label: 'Schedule version', value: schedule },
          { label: 'Calendar version', value: calendar },
          { label: 'Captured', value: `${captured} ${snapshot.createdAt || ''}` },
          { label: 'Revision', value: `revision ${snapshot.revision} ${isCurrent ? 'current' : 'earlier'}` },
          { label: 'Status', value: snapshot.status },
          { label: 'Source versions', value: versions.join(' ') },
        ],
        keywords: `report history ${isCurrent ? 'current' : 'earlier revision'} ${snapshot.status} rev ${snapshot.revision} ${date} ${label} ${versions.join(' ')}`,
      };
    });
    return { items: menuItems, entryByKey: byKey };
  }, [reports]);

  const totalSnapshots = items.length;

  return (
    <Modal
      open
      onClose={onClose}
      title="Report history"
      icon={<History className="w-4 h-4" />}
      width="max-w-2xl"
      footer={
        <ModalFooter>
          <ModalFooterButton onClick={onClose}>Close</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="p-6 space-y-4" data-report-history-modal>
        <p className="text-xs leading-relaxed text-[color:var(--ui-text-muted)]">
          Every saved daily report, including days later removed from the schedule, with its earlier revisions.
          Pick one to open the captured report read-only.
        </p>
        {totalSnapshots === 0 ? (
          <div className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-4 py-8 text-center text-xs text-[color:var(--ui-text-muted)]" data-report-history-empty>
            No saved daily reports yet.
          </div>
        ) : (
          <SearchMenu
            mode="inline"
            theme={ambient?.mode ?? 'light'}
            items={items}
            browseAll
            maxMenuHeight={380}
            placeholder="Search report history…"
            emptyTitle="No matching reports"
            emptyHint="Try a day label, date, schedule or calendar version, revision or capture time."
            onSelect={item => {
              const entry = entryByKey.get(item.id);
              if (!entry) return;
              if (entry.isCurrent) {
                onSelect(entry.snapshot);
                return;
              }
              onSelect({ ...flatSnapshot(entry.snapshot), history: entry.preceding ?? [] });
            }}
            renderItem={(item, { checked }) => {
              const entry = entryByKey.get(item.id);
              if (!entry) return item.label;
              const { snapshot, isCurrent } = entry;
              const date = reportDate(snapshot);
              const label = reportDayLabel(snapshot);
              const versions = sourceVersions(snapshot);
              const captured = formatDailyReportCapturedAt(snapshot.createdAt);
              return (
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="min-w-0 truncate font-semibold text-[color:var(--ui-text-strong)]">{label}</span>
                    <span className="shrink-0 text-[11px] text-[color:var(--ui-text-muted)]" title={date || undefined}>
                      {formatDateShort(date) || 'No date'}
                    </span>
                    <span
                      className={`${BADGE} ${isCurrent
                        ? 'bg-[var(--ui-card-hover)] text-[color:var(--ui-text-strong)]'
                        : 'bg-[var(--ui-card-bg)] text-[color:var(--ui-text-muted)]'}`}
                      data-report-history-kind={isCurrent ? 'current' : 'earlier'}
                    >
                      {isCurrent ? 'Current' : 'Earlier'}
                    </span>
                    <span className="shrink-0 text-[10px] tabular-nums text-[color:var(--ui-text-faint)]" data-report-history-revision>
                      Rev {snapshot.revision}
                    </span>
                    {checked && <span className="text-[10px] text-[color:var(--ui-text-muted)]">Open</span>}
                  </span>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-[10px] text-[color:var(--ui-text-faint)]">
                    <span className="truncate" data-report-history-versions>
                      Plan: {versions.length ? versions.join(' · ') : 'No source versions'}
                    </span>
                    <span className="shrink-0" data-report-history-time>
                      Captured {captured || 'unknown time'}
                    </span>
                  </span>
                </span>
              );
            }}
          />
        )}
        {totalSnapshots > 0 && (
          <p className="text-[11px] text-[color:var(--ui-text-faint)]" data-report-history-summary>
            {reports.length} saved report{reports.length !== 1 ? 's' : ''} · {totalSnapshots} snapshot{totalSnapshots !== 1 ? 's' : ''}
            {' '}— selecting one opens that revision read-only.
          </p>
        )}
      </div>
    </Modal>
  );
};

export default ReportHistoryModal;
