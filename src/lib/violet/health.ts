/** Production health checklists for Violet (RM-502). Pure, read-only,
 * evidence-explicit: checks report pass/issue/missing/skipped and never claim
 * ready on partial evidence. */
import type { Project } from '../../types';
import type { DayView } from '../dayViewModel';
import { crewCallRows, precallRows } from './calls';
import { sceneInfos, brokenLinks } from './queries';
import { dayHeading, type ScheduleSnapshot } from './project';
import { budgetFormulaIssues, staleQuantityReport } from './budgetExplain';
import { formatDateKey } from './dates';

export type HealthStatus = 'pass' | 'issue' | 'missing' | 'skipped';

export interface HealthCheck {
  id: string;
  label: string;
  status: HealthStatus;
  detail: string;
}

export interface HealthReport {
  date?: string;
  day?: DayView;
  checks: HealthCheck[];
  passed: number;
  issues: number;
  missing: number;
  skipped: number;
  ready: boolean;
}

function summarize(names: string[], limit = 5): string {
  const shown = names.slice(0, limit);
  return shown.join('; ') + (names.length > limit ? `; …and ${names.length - limit} more` : '');
}

function breakdownCheck(project: Project, snapshot: ScheduleSnapshot, day?: DayView): HealthCheck {
  const infos = sceneInfos(project, snapshot);
  const scoped = day ? infos.filter(info => info.day?.date === day.date) : infos;
  if (!scoped.length) {
    return { id: 'breakdown', label: 'Breakdown completeness', status: 'issue', detail: day ? 'No scenes are scheduled for this day.' : 'No scenes exist in this project.' };
  }
  const missing = { intExt: 0, dayNight: 0, set: 0, location: 0, cast: 0 };
  const labels: string[] = [];
  for (const info of scoped) {
    const scene = info.scene;
    const gap: string[] = [];
    if (!String(scene.intExt || '').trim()) { missing.intExt++; gap.push('I/E'); }
    if (!String(scene.dayNight || '').trim()) { missing.dayNight++; gap.push('D/N'); }
    if (!String(scene.set || '').trim()) { missing.set++; gap.push('set'); }
    if (!String(scene.location || '').trim()) { missing.location++; gap.push('location'); }
    if (!String(scene.cast || '').trim()) { missing.cast++; gap.push('cast'); }
    if (gap.length && labels.length < 5) labels.push(`Scene ${scene.sceneNumber || '?'} (${gap.join(', ')})`);
  }
  const unplaced = day ? 0 : scoped.filter(info => !info.scheduled).length;
  const total = scoped.length;
  const complete = missing.intExt + missing.dayNight + missing.set + missing.location + missing.cast + unplaced;
  if (complete === 0) {
    return { id: 'breakdown', label: 'Breakdown completeness', status: 'pass', detail: `${total} scene${total === 1 ? '' : 's'} have I/E, D/N, set, location and cast; all scheduled.` };
  }
  const counts = [
    missing.intExt ? `${missing.intExt} missing I/E` : '',
    missing.dayNight ? `${missing.dayNight} missing D/N` : '',
    missing.set ? `${missing.set} missing set` : '',
    missing.location ? `${missing.location} missing location` : '',
    missing.cast ? `${missing.cast} missing cast` : '',
    unplaced ? `${unplaced} unplaced on the stripboard` : '',
  ].filter(Boolean).join(', ');
  return {
    id: 'breakdown',
    label: 'Breakdown completeness',
    status: 'issue',
    detail: `${counts}. ${summarize(labels)}`.trim(),
  };
}

function linksCheck(project: Project): HealthCheck {
  const broken = brokenLinks(project);
  if (!broken.length) {
    return { id: 'links', label: 'Broken links', status: 'pass', detail: `${(project.links || []).length} link${(project.links || []).length === 1 ? '' : 's'} resolve.` };
  }
  return {
    id: 'links',
    label: 'Broken links',
    status: 'issue',
    detail: `${broken.length} dangling link side${broken.length === 1 ? '' : 's'}: ${summarize(broken.map(row => `${row.target} (${row.kind})`))}.`,
  };
}

function crewCallsCheck(project: Project, snapshot: ScheduleSnapshot, day?: DayView): HealthCheck {
  if (day) {
    const rows = crewCallRows(project, day);
    if (!rows.length) {
      return { id: 'crewCalls', label: 'Crew calls', status: 'issue', detail: 'No crew calls are assigned to this day.' };
    }
    const missing = rows.filter(row => !row.noCall && !row.resolvedCall);
    const precallIssues = precallRows(project, day).filter(row => row.issue);
    if (missing.length || precallIssues.length) {
      const details = [
        ...missing.map(row => `${row.name} (${row.role})`),
        ...precallIssues.map(row => `${row.dept} pre-call: ${row.issue}`),
      ];
      return { id: 'crewCalls', label: 'Crew calls', status: 'issue', detail: `${details.length} unresolved: ${summarize(details)}.` };
    }
    const noCall = rows.filter(row => row.noCall).length;
    return {
      id: 'crewCalls',
      label: 'Crew calls',
      status: 'pass',
      detail: `${rows.length - noCall} call${rows.length - noCall === 1 ? '' : 's'} resolved${noCall ? `; ${noCall} deliberate no-call` : ''}.`,
    };
  }
  if (!snapshot.days.length) {
    return { id: 'crewCalls', label: 'Crew calls', status: 'skipped', detail: 'No shoot days to check.' };
  }
  const missingByDay: string[] = [];
  for (const candidate of snapshot.days) {
    const rows = crewCallRows(project, candidate);
    const missing = rows.filter(row => !row.noCall && !row.resolvedCall);
    const precallIssues = precallRows(project, candidate).filter(row => row.issue);
    if (!rows.length) missingByDay.push(`${dayHeading(candidate)}: no crew calls`);
    else if (missing.length || precallIssues.length) missingByDay.push(`${dayHeading(candidate)}: ${missing.length + precallIssues.length} unresolved`);
  }
  if (missingByDay.length) {
    return { id: 'crewCalls', label: 'Crew calls', status: 'issue', detail: summarize(missingByDay) };
  }
  return { id: 'crewCalls', label: 'Crew calls', status: 'pass', detail: `All ${snapshot.days.length} shoot day${snapshot.days.length === 1 ? '' : 's'} have resolved crew calls.` };
}

function conflictsCheck(project: Project, snapshot: ScheduleSnapshot, day?: DayView): HealthCheck {
  const rules = project.rules?.length || 0;
  if (day) {
    const violations = day.violations || [];
    if (violations.length) {
      return {
        id: 'conflicts', label: 'Rule conflicts', status: 'issue',
        detail: `${violations.length} conflict${violations.length === 1 ? '' : 's'}: ${summarize(violations.map(v => v.message || v.ruleType || 'Rule violation'))}.`,
      };
    }
    return { id: 'conflicts', label: 'Rule conflicts', status: 'pass', detail: rules ? `No conflicts under ${rules} rule${rules === 1 ? '' : 's'}.` : 'No rules are configured; nothing to conflict.' };
  }
  if (!snapshot.days.length) {
    return { id: 'conflicts', label: 'Rule conflicts', status: 'skipped', detail: 'No shoot days to check.' };
  }
  const conflicts: string[] = [];
  for (const candidate of snapshot.days) {
    for (const violation of candidate.violations || []) {
      conflicts.push(`${dayHeading(candidate)}: ${violation.message || violation.ruleType || 'Rule violation'}`);
    }
  }
  if (conflicts.length) {
    return { id: 'conflicts', label: 'Rule conflicts', status: 'issue', detail: `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'}: ${summarize(conflicts)}.` };
  }
  return { id: 'conflicts', label: 'Rule conflicts', status: 'pass', detail: rules ? `No conflicts across ${snapshot.days.length} shoot days under ${rules} rule${rules === 1 ? '' : 's'}.` : 'No rules are configured; nothing to conflict.' };
}

function budgetCheck(project: Project): HealthCheck {
  if (!project.budget) {
    return { id: 'budget', label: 'Budget issues', status: 'skipped', detail: 'No budget in this project; budget was not checked.' };
  }
  const issues = budgetFormulaIssues(project);
  if ('message' in issues) {
    return { id: 'budget', label: 'Budget issues', status: 'missing', detail: issues.message };
  }
  const stale = staleQuantityReport(project);
  const details: string[] = [];
  if (issues.rows.length) {
    details.push(`${issues.rows.length} issue${issues.rows.length === 1 ? '' : 's'}: ${summarize(issues.rows.map(row => `${row.label} (${row.detail})`))}`);
  }
  if (!('message' in stale) && stale.rows.length) {
    details.push(`${stale.existingCount} existing linked line${stale.existingCount === 1 ? '' : 's'} need review${stale.potentialCount ? `; ${stale.potentialCount} potential new schedule line${stale.potentialCount === 1 ? '' : 's'} not in the budget` : ''}.`);
  }
  if (details.length) {
    return { id: 'budget', label: 'Budget issues', status: 'issue', detail: details.join(' ') };
  }
  const pricing = issues.notes.length ? ` ${issues.notes.join(' ')}` : '';
  return { id: 'budget', label: 'Budget issues', status: 'pass', detail: `${issues.versionName}: no formula errors${pricing}` };
}

export function productionHealthCheck(
  project: Project,
  snapshot: ScheduleSnapshot,
  day?: DayView,
  requestedDate?: string,
): HealthReport {
  const checks: HealthCheck[] = [];
  if (requestedDate && !day) {
    checks.push({
      id: 'day', label: 'Shoot day', status: 'missing',
      detail: `No shoot day on ${formatDateKey(requestedDate)} in schedule version ${snapshot.versionName}.`,
    });
    checks.push({ id: 'breakdown', label: 'Breakdown completeness', status: 'skipped', detail: 'No shoot day to scope breakdown checks.' });
    checks.push({ id: 'crewCalls', label: 'Crew calls', status: 'skipped', detail: 'No shoot day to check.' });
    checks.push({ id: 'conflicts', label: 'Rule conflicts', status: 'skipped', detail: 'No shoot day to check.' });
  } else if (day) {
    checks.push({
      id: 'day', label: 'Shoot day', status: 'pass',
      detail: `${dayHeading(day)} exists in ${snapshot.versionName} · ${snapshot.calendarVersionName}.`,
    });
    checks.push(breakdownCheck(project, snapshot, day));
    checks.push(crewCallsCheck(project, snapshot, day));
    checks.push(conflictsCheck(project, snapshot, day));
  } else {
    checks.push(snapshot.days.length
      ? {
          id: 'schedule', label: 'Schedule', status: 'pass',
          detail: `${snapshot.days.length} shoot day${snapshot.days.length === 1 ? '' : 's'} in ${snapshot.versionName} · ${snapshot.calendarVersionName}.`,
        }
      : { id: 'schedule', label: 'Schedule', status: 'missing', detail: 'No dated shoot days in the active schedule version.' });
    checks.push(breakdownCheck(project, snapshot));
    checks.push(crewCallsCheck(project, snapshot));
    checks.push(conflictsCheck(project, snapshot));
  }
  checks.push(linksCheck(project));
  checks.push(budgetCheck(project));
  const passed = checks.filter(check => check.status === 'pass').length;
  const issues = checks.filter(check => check.status === 'issue').length;
  const missing = checks.filter(check => check.status === 'missing').length;
  const skipped = checks.filter(check => check.status === 'skipped').length;
  return {
    ...(requestedDate ? { date: requestedDate } : {}),
    ...(day ? { day } : {}),
    checks,
    passed,
    issues,
    missing,
    skipped,
    ready: checks.length > 0 && passed === checks.length,
  };
}
