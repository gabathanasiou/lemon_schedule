import type { ModalSurfaceMeta } from '../types';

/** Production-tab surfaces (Day Manager). */
export const meta = [
  {
    id: 'production-details',
    title: 'Production details',
    group: 'Production',
    note: 'Project/production info: title, timezone, key contacts, dates.',
    kind: 'modal',
    sources: ['src/components/production/day/ProductionDetailsModal.tsx'],
  },
  {
    id: 'copy-day',
    title: 'Copy from another day',
    group: 'Production',
    note: 'Pick a source day and copy its scene/element lists into this day.',
    kind: 'modal',
    sources: ['src/components/production/day/CopyDayModal.tsx'],
  },
  {
    id: 'call-times',
    title: 'Call Times',
    group: 'Production',
    note: 'Stages, per-category stage sets and department precalls.',
    kind: 'modal',
    sources: ['src/components/production/day/CallTimesSettingsModal.tsx'],
  },
  {
    id: 'crew-add',
    title: 'Add crew member',
    group: 'Production',
    note: 'Add a person to a crew position (name, contact, role).',
    kind: 'modal',
    sources: ['src/components/crew/AddCrewMemberModal.tsx'],
  },
  {
    id: 'daily-report-start',
    title: 'Start daily report',
    group: 'Production',
    note: 'RM-361 Start confirmation — freezes today’s plan and creates a Draft Daily Report (Wave 0 prototype).',
    kind: 'modal',
    sources: ['src/components/production/day/dailyReport/DailyReportStartModal.tsx'],
  },
  {
    id: 'daily-report-regenerate',
    title: 'Regenerate daily report',
    group: 'Production',
    note: 'RM-361 Wave 1 — compare the saved plan with the current day, verify a moved day, review grouped changes, keep recorded values or explicitly start fresh.',
    kind: 'modal',
    sources: ['src/components/production/day/dailyReport/RegenerateReportModal.tsx'],
  },
  {
    id: 'daily-report-history',
    title: 'Daily report history',
    group: 'Production',
    note: 'RM-361 Wave 1 — look up saved Daily Reports even when the original production day no longer exists.',
    kind: 'modal',
    sources: ['src/components/production/day/dailyReport/ReportHistoryModal.tsx'],
  },
  {
    id: 'daily-report-break-facts',
    title: 'Break facts',
    group: 'Production',
    note: 'RM-361 Wave 2a — view/edit factual break details (actual start/end, interruption, additional breaks, reason, note) with inherited reset.',
    kind: 'modal',
    sources: ['src/components/production/day/dailyReport/BreakFactsModal.tsx'],
  },
] as const satisfies readonly ModalSurfaceMeta[];
