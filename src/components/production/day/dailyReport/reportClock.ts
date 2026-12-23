import type { DailyReport } from '../../../../types';
import { callRefOptions, resolveCallDraft, serializeCallExpressionDisplay } from '../../../../lib/callTimes';
import { groupDailyReportCrew, resolveReportFinishAndMeal } from '../../../../lib/dailyReport';
import { isScheduleDurationMath, planDurationFieldEdit } from '../../../../lib/scheduleDurationEdit';

/** References are entry shortcuts. Only the resolved clock goes into actuals. */
export function reportClock(report: DailyReport, anchor: string, start?: string) {
  const { baseline, actuals } = report;
  const sources = new Map<string, string>();
  const wrap = actuals.day?.wrap || baseline.plannedWrap;
  if (wrap) sources.set('Day wrap', wrap);
  if (start) sources.set('Start', start);
  for (const { dept } of groupDailyReportCrew(baseline)) {
    const time = resolveReportFinishAndMeal(report, dept).wrapTime;
    if (time) sources.set(`${dept} wrap`, time);
  }
  const departments = [...sources.keys()];
  const expressionContext = {
    dayCall: actuals.day?.call || baseline.generalCall, departments, precalls: Object.fromEntries(sources),
  };
  const callRefs = callRefOptions(departments).map(option => ({
    ...option, label: option.ref.kind === 'day' ? option.label : option.ref.dept,
  }));
  const resolveExpression = (raw: string) => resolveCallDraft(raw, { anchor, context: expressionContext });
  return {
    callRefs, expressionContext, resolveExpression,
    commit(raw: string) {
      if (!raw.trim()) return null;
      const parsed = serializeCallExpressionDisplay(raw, callRefs);
      if (!parsed.ok) return;
      const result = resolveExpression(parsed.raw);
      return result.status === 'clock' ? result.time : undefined;
    },
  };
}

export function reportBreakMinutes(input: string, base?: number | null) {
  if (base == null && isScheduleDurationMath(input)) return;
  const plan = planDurationFieldEdit(base ?? 0, input);
  const minutes = plan.targets[0]?.value;
  return plan.ok && minutes != null && minutes > 0 ? minutes : undefined;
}
