import { captureReportPay } from '../../lib/dailyReportCapturePay';
import { isPayAssignment, isPaySettings } from '../../lib/payProfiles';
import { projectsEqual } from '../../lib/rooms/projectCompare';
import type { Action, State } from '../reducer';
import type { ApplyChange } from './budget';
import { matchSnapshotToLiveProject } from './dailyReport';

export function caseReportPay(state: State, action: Action, applyChange: ApplyChange): State {
  const project = state.present;
  if (action.type === 'SET_PAY_SETTINGS') {
    const settings = action.payload;
    if (!isPaySettings(settings) || projectsEqual(project.productionInfo?.paySettings, settings)) return state;
    return applyChange({ ...project, productionInfo: { ...project.productionInfo, paySettings: settings } });
  }
  if (action.type !== 'CAPTURE_REPORT_PAY' && action.type !== 'SET_REPORT_PAY_OVERRIDE') return state;
  const reports = project.dailyReports ?? [];
  const index = reports.findIndex(r => r.id === action.payload?.reportId);
  const report = reports[index];
  if (!report || report.status !== 'draft' || report.revision !== action.payload.expectedRevision) return state;
  const next = { ...report };
  if (action.type === 'CAPTURE_REPORT_PAY') {
    if (report.pay) return state;
    const { ok, liveDay } = matchSnapshotToLiveProject(project, report);
    if (!ok || !liveDay) return state;
    next.pay = captureReportPay(project, report, liveDay);
  } else {
    const { assignment, key } = action.payload;
    const terms = report.pay;
    if (!terms || typeof key !== 'string' || !Object.hasOwn(terms.sources, key)) return state;
    if (assignment !== null) {
      if (!isPayAssignment(assignment)) return state;
      if (assignment.profileId && !terms.settings.profiles.some(p => p.id === assignment.profileId && !p.retired)) return state;
      if (assignment.rate && (assignment.rate.currency !== terms.currency || assignment.rate.fx !== 1 || assignment.rate.lineId || assignment.rate.versionId)) return state;
    }
    const overrides = { ...report.payOverrides };
    if (assignment === null) delete overrides[key];
    else overrides[key] = assignment;
    if (projectsEqual(overrides, report.payOverrides ?? {})) return state;
    if (Object.keys(overrides).length) next.payOverrides = overrides;
    else delete next.payOverrides;
  }
  const dailyReports = reports.slice();
  dailyReports[index] = next;
  return applyChange({ ...project, dailyReports });
}
