import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Plus, X } from 'lucide-react';
import { inputCls } from '@gabriel/ui-kit';
import type { Action } from '../../../../store/reducer';
import type {
  DailyReport, DailyReportActualFields, DailyReportBaseline,
  DailyReportExtraBreak, DailyReportMealActual,
} from '../../../../types';
import {
  hasDailyReportBreakDetails, normalizeDailyReportFieldValue, resolveMealValue,
  type DailyReportActualScope,
} from '../../../../lib/dailyReport';
import { removedReportCrew } from '../../../../lib/dailyReportRegeneration';
import { parseTimeExpression, resolveCallExpression } from '../../../../lib/callTimes';
import { formatDuration, generateUUID } from '../../../../lib/utils';
import { notifyGlideLocalChange } from '../../../../lib/glideFlash';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
import Button from '../../../Button';
import Checkbox from '../../../Checkbox';
import TimeField from '../../../TimeField';
import DurationField from '../../../DurationField';

/**
 * RM-361 Wave 2a — Break facts.
 *
 * Factual break details attached to one row's meal actual (day summary,
 * department or assignment). The inline meal picker stays the fast path for
 * the base outcome; this modal expands the same `DailyReportMealActual` for
 * actual start/end, interruption, additional breaks, reason and note.
 *
 * No worked hours, unpaid deductions, pay, penalties or thresholds are
 * computed or displayed here. Saving dispatches ONE
 * `SET_DAILY_REPORT_ACTUAL` (`field: 'lunch'`) with `expectedRevision`; Cancel
 * and Escape write nothing. Read-only / locked / captured reports open the
 * same modal with every control read-only and no writes.
 */

export interface BreakFactsModalProps {
  report: DailyReport;
  baseline: DailyReportBaseline;
  scope: DailyReportActualScope;
  targetId?: string;
  /** Row label shown in the summary card (e.g. "Camera · Anna"). */
  subject: string;
  readOnly?: boolean;
  dispatch: React.Dispatch<Action>;
  onClose: () => void;
}

/** Resolve a stored/displayed clock to 24h `HH:MM`; relative/invalid → ''. */
export function resolveAbsoluteClock(raw?: string | null): string {
  const parsed = parseTimeExpression(raw);
  return parsed.kind === 'absolute' ? parsed.time : '';
}

/**
 * Resolve a live time-entry expression (absolute or relative) to the
 * historical absolute `HH:MM` stored in the report.
 *  - `null` = blank (clear the field)
 *  - `undefined` = invalid (ignored — never stored)
 *
 * Same parser as Day Manager / TimeField (`parseTimeExpression` +
 * `resolveCallExpression`); relative expressions resolve against the row's
 * planned/inherited anchor supplied by the caller.
 */
export function resolveReportClockInput(raw: string, anchor: string): string | null | undefined {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const parsed = parseTimeExpression(trimmed);
  if (parsed.kind === 'absolute') return parsed.time;
  if (parsed.kind === 'relative') {
    const base = resolveAbsoluteClock(anchor);
    if (!base) return undefined;
    return resolveAbsoluteClock(resolveCallExpression(trimmed, base)) || undefined;
  }
  return undefined;
}

/** The sparse actual fields stored at one report scope. */
export function reportActualFieldsFor(
  report: DailyReport,
  scope: DailyReportActualScope,
  targetId?: string,
): DailyReportActualFields | undefined {
  if (scope === 'day') return report.actuals?.day;
  if (scope === 'department') return report.actuals?.departments?.[targetId || ''];
  if (scope === 'cast') return report.actuals?.cast?.[targetId || ''];
  return report.actuals?.assignments?.[targetId || ''];
}

/** Crew metadata for a baseline assignment incl. removed crew retained in history. */
export function findReportAssignment(report: DailyReport, baseline: DailyReportBaseline, slotId: string) {
  const active = (baseline.crew || []).find(c => c.slotId === slotId);
  if (active) return active;
  return removedReportCrew(report).find(c => c.slotId === slotId);
}

export function departmentForAssignment(report: DailyReport, baseline: DailyReportBaseline, slotId: string): string {
  return findReportAssignment(report, baseline, slotId)?.dept || '';
}

interface ExtraBreakDraft {
  id: string;
  label: string;
  minutes?: number;
  start: string;
  end: string;
  note: string;
}

interface FactsDraft {
  start: string;
  end: string;
  interrupted: boolean;
  interruptionMinutes?: number;
  additionalBreaks: ExtraBreakDraft[];
  reason: string;
  note: string;
}

function draftFromMeal(meal?: DailyReportMealActual): FactsDraft {
  return {
    start: meal?.start || '',
    end: meal?.end || '',
    interrupted: meal?.interrupted === true,
    interruptionMinutes: typeof meal?.interruptionMinutes === 'number' ? meal.interruptionMinutes : undefined,
    additionalBreaks: (meal?.additionalBreaks || []).map(entry => ({
      id: entry.id || generateUUID(),
      label: entry.label || '',
      minutes: typeof entry.minutes === 'number' ? entry.minutes : undefined,
      start: entry.start || '',
      end: entry.end || '',
      note: entry.note || '',
    })),
    reason: meal?.reason || '',
    note: meal?.note || '',
  };
}

interface InheritedMeal {
  meal: DailyReportMealActual;
  source: 'day' | 'department';
}

/** Parent meal resolved by the canonical per-field inheritance chain. */
function resolveInheritedMeal(
  report: DailyReport,
  baseline: DailyReportBaseline,
  scope: DailyReportActualScope,
  targetId?: string,
): InheritedMeal | undefined {
  if (scope === 'day') return undefined;
  if (scope === 'department' || scope === 'cast') {
    const dayLunch = report.actuals?.day?.lunch;
    return dayLunch ? { meal: dayLunch, source: 'day' } : undefined;
  }
  const dept = departmentForAssignment(report, baseline, targetId || '');
  if (dept) {
    const deptLunch = report.actuals?.departments?.[dept]?.lunch;
    if (deptLunch) return { meal: deptLunch, source: 'department' };
  }
  const dayLunch = report.actuals?.day?.lunch;
  return dayLunch ? { meal: dayLunch, source: 'day' } : undefined;
}

function inheritedSourceLabel(source: 'day' | 'department'): string {
  return source === 'day' ? 'Day' : 'Department';
}

/** Stable signature of the underlying own/inherited meal facts while the
 *  modal is open — any peer/undo/meal change invalidates a stale draft. */
function mealSeedSignature(own: DailyReportMealActual | undefined, inherited: InheritedMeal | undefined): string {
  const canonical = (meal?: DailyReportMealActual) => {
    if (!meal) return null;
    return normalizeDailyReportFieldValue('lunch', meal) ?? meal;
  };
  // A shadowed inherited meal cannot affect the effective meal: only sign the
  // source that currently wins.
  if (own) return JSON.stringify({ own: canonical(own) });
  return JSON.stringify({
    own: null,
    inherited: inherited ? { source: inherited.source, meal: canonical(inherited.meal) } : null,
  });
}

function buildMeal(
  base: DailyReportMealActual,
  draft: FactsDraft,
  clockAnchor: string,
): { meal?: DailyReportMealActual; errors: string[] } {
  const errors: string[] = [];
  const resolveClock = (raw: string, label: string): string | undefined => {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const resolved = resolveReportClockInput(trimmed, clockAnchor);
    if (resolved === undefined) {
      errors.push(`${label}: enter a valid time like 12:00 or +15m.`);
      return undefined;
    }
    return resolved || undefined;
  };

  if (base.kind === 'minutes' && (typeof base.minutes !== 'number' || !Number.isFinite(base.minutes))) {
    errors.push('The recorded break outcome has no total minutes — edit the Break column first.');
  }
  const start = resolveClock(draft.start, 'Start');
  const end = resolveClock(draft.end, 'End');
  const interruptionMinutes = draft.interrupted ? draft.interruptionMinutes : undefined;
  if (interruptionMinutes != null && (!Number.isInteger(interruptionMinutes) || interruptionMinutes < 0 || interruptionMinutes > 1440)) {
    errors.push('Interruption minutes must be between 0 and 1440.');
  }
  if (draft.additionalBreaks.length > 20) errors.push('Up to 20 additional breaks can be recorded.');

  const additionalBreaks: DailyReportExtraBreak[] = [];
  draft.additionalBreaks.forEach((entry, index) => {
    const label = entry.label.trim();
    const note = entry.note.trim();
    if (entry.minutes != null && (!Number.isInteger(entry.minutes) || entry.minutes < 0 || entry.minutes > 1440)) {
      errors.push(`Additional break ${index + 1}: minutes must be between 0 and 1440.`);
    }
    const extraStart = resolveClock(entry.start, `Additional break ${index + 1} start`);
    const extraEnd = resolveClock(entry.end, `Additional break ${index + 1} end`);
    if (!label && !note && entry.minutes == null && !entry.start.trim() && !entry.end.trim()) return;
    const out: DailyReportExtraBreak = { id: entry.id };
    if (label) out.label = label;
    if (entry.minutes != null) out.minutes = entry.minutes;
    if (extraStart) out.start = extraStart;
    if (extraEnd) out.end = extraEnd;
    if (note) out.note = note;
    additionalBreaks.push(out);
  });
  if (errors.length > 0) return { errors };

  // Preserve the base outcome (kind / total minutes) and note exactly; this
  // modal only edits the factual detail fields + optional note.
  const meal: DailyReportMealActual = { kind: base.kind };
  if (base.kind === 'minutes') meal.minutes = base.minutes;
  const note = draft.note.trim();
  if (note) meal.note = note;
  if (start) meal.start = start;
  if (end) meal.end = end;
  if (draft.interrupted) {
    meal.interrupted = true;
    if (interruptionMinutes != null) meal.interruptionMinutes = interruptionMinutes;
  }
  if (additionalBreaks.length > 0) meal.additionalBreaks = additionalBreaks;
  const reason = draft.reason.trim();
  if (reason) meal.reason = reason;

  const normalized = normalizeDailyReportFieldValue('lunch', meal);
  if (!normalized || typeof normalized !== 'object') {
    return { errors: ['These break facts could not be saved.'] };
  }
  return { meal: normalized as DailyReportMealActual, errors: [] };
}

const GROUP_PILL = 'inline-flex items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--ui-text-muted)]';
const FIELD_LABEL = 'block text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]';
const FIELD_HINT = 'text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]';

const MinutesField: React.FC<{
  label: string;
  value?: number;
  onChange: (minutes: number | undefined) => void;
  readOnly: boolean;
}> = ({ label, value, onChange, readOnly }) => (
  <div
    role="group"
    aria-label={label}
    className={`flex items-center gap-1 rounded border border-[color:var(--ui-input-border)] bg-[var(--ui-input-bg)] px-2 py-1 focus-within:border-[color:var(--ui-input-focus-border)] ${readOnly ? 'opacity-70' : ''}`}
  >
    <DurationField
      value={value ?? 0}
      display={value == null ? '' : formatDuration(value)}
      onChange={minutes => onChange(minutes > 0 ? minutes : undefined)}
      readOnly={readOnly}
      notifyGlide={false}
      placeholder="0m"
      className="w-full min-w-0 text-center text-xs tabular-nums"
    />
    {!readOnly && value != null && (
      <button
        type="button"
        onClick={() => onChange(undefined)}
        aria-label={`Clear ${label.toLowerCase()}`}
        title="Clear"
        className="shrink-0 rounded p-0.5 text-[color:var(--ui-text-faint)] transition-colors hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)]"
      >
        <X className="w-3 h-3" />
      </button>
    )}
  </div>
);

const ClockField: React.FC<{
  label: string;
  value: string;
  onChange: (raw: string) => void;
  readOnly: boolean;
  ariaLabel: string;
  anchor: string;
}> = ({ label, value, onChange, readOnly, ariaLabel, anchor }) => {
  const resolved = resolveReportClockInput(value, anchor);
  const preview = typeof resolved === 'string' ? resolved : '';
  return (
    <div className="min-w-0 space-y-1">
      <span className={FIELD_LABEL}>{label}</span>
      <TimeField
        value={value}
        onChange={onChange}
        resolvedTime={preview}
        readOnly={readOnly}
        notifyGlide={false}
        placeholder="e.g. 12:00"
        ariaLabel={ariaLabel}
        boxed
        align="left"
        className="w-full"
        onReset={!readOnly ? () => onChange('') : undefined}
        hideOverrideDot
      />
    </div>
  );
};

const TextField: React.FC<{
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  readOnly: boolean;
  placeholder?: string;
  multiline?: boolean;
}> = ({ id, label, value, onChange, readOnly, placeholder, multiline }) => (
  <div className="min-w-0 space-y-1">
    <label htmlFor={id} className={FIELD_LABEL}>{label}</label>
    {multiline ? (
      <textarea
        id={id}
        rows={2}
        value={value}
        onChange={event => onChange(event.target.value)}
        readOnly={readOnly}
        placeholder={placeholder}
        className={`${inputCls()} w-full resize-y`}
      />
    ) : (
      <input
        id={id}
        type="text"
        value={value}
        onChange={event => onChange(event.target.value)}
        readOnly={readOnly}
        placeholder={placeholder}
        className={`${inputCls()} w-full`}
      />
    )}
  </div>
);

const BreakFactsModal: React.FC<BreakFactsModalProps> = ({
  report, baseline, scope, targetId, subject, readOnly = false, dispatch, onClose,
}) => {
  const ownMeal = reportActualFieldsFor(report, scope, targetId)?.lunch;
  const inherited = useMemo(
    () => resolveInheritedMeal(report, baseline, scope, targetId),
    [report, baseline, scope, targetId],
  );
  const effectiveMeal = ownMeal ?? inherited?.meal;
  const seedSignature = useMemo(() => mealSeedSignature(ownMeal, inherited), [ownMeal, inherited]);
  const [seedAtOpen, setSeedAtOpen] = useState(seedSignature);
  const [draft, setDraft] = useState<FactsDraft>(() => draftFromMeal(effectiveMeal));
  const [touched, setTouched] = useState(false);
  const [stale, setStale] = useState(false);
  const touchedRef = useRef(false);
  const seedMismatch = seedAtOpen !== seedSignature;
  const draftStale = stale || seedMismatch;
  const fieldsDisabled = readOnly || !effectiveMeal;

  // Refresh an untouched draft when the underlying meal changes (undo / peer /
  // inline picker), or freeze edits behind a stale notice when the coordinator
  // has already typed into the older draft.
  useEffect(() => {
    if (!seedMismatch) return;
    if (!touchedRef.current) {
      setDraft(draftFromMeal(effectiveMeal));
      setSeedAtOpen(seedSignature);
      setStale(false);
    } else {
      setSeedAtOpen(seedSignature);
      setStale(true);
    }
  }, [seedMismatch, seedSignature, effectiveMeal]);

  /**
   * Modal break clocks accept relative expressions anchored to the planned
   * lunch break time (`baseline.plannedLunchTime`) when present, else the
   * row's planned call / day general call fallback. Resolved values are
   * stored as absolute historical clocks.
   */
  const clockAnchor = useMemo(() => {
    const plannedLunch = resolveAbsoluteClock(baseline.plannedLunchTime);
    if (plannedLunch) return plannedLunch;
    if (scope === 'assignment') {
      const assignment = findReportAssignment(report, baseline, targetId || '');
      const planned = resolveAbsoluteClock(assignment?.plannedCall);
      if (planned) return planned;
    }
    if (scope === 'cast') {
      const cast = (baseline.cast || []).find(entry => entry.key === (targetId || ''));
      const planned = resolveAbsoluteClock(cast?.plannedCall);
      if (planned) return planned;
    }
    return resolveAbsoluteClock(baseline.generalCall) || resolveAbsoluteClock(baseline.plannedWrap);
  }, [baseline, report, scope, targetId]);

  const effectiveNormalized = useMemo(
    () => (effectiveMeal ? normalizeDailyReportFieldValue('lunch', effectiveMeal) : undefined),
    [effectiveMeal],
  );
  const built = useMemo<{ meal?: DailyReportMealActual; errors: string[] }>(
    () => (effectiveMeal ? buildMeal(effectiveMeal, draft, clockAnchor) : { meal: undefined, errors: [] }),
    [effectiveMeal, draft, clockAnchor],
  );
  const changed = !!built.meal && JSON.stringify(built.meal) !== JSON.stringify(effectiveNormalized);
  const canSave = !readOnly && !draftStale && !!effectiveMeal && built.errors.length === 0 && changed;
  const showStaleNotice = stale || (seedMismatch && touched);

  const markTouched = () => {
    touchedRef.current = true;
    setTouched(true);
  };
  const update = (patch: Partial<FactsDraft>) => {
    if (readOnly) return;
    markTouched();
    setDraft(prev => ({ ...prev, ...patch }));
  };
  const addExtraBreak = () => {
    if (readOnly || !effectiveMeal) return;
    markTouched();
    setDraft(prev => prev.additionalBreaks.length >= 20
      ? prev
      : {
        ...prev,
        additionalBreaks: [
          ...prev.additionalBreaks,
          { id: generateUUID(), label: '', start: '', end: '', note: '' },
        ],
      });
  };
  const updateExtraBreak = (id: string, patch: Partial<ExtraBreakDraft>) => {
    if (readOnly) return;
    markTouched();
    setDraft(prev => ({
      ...prev,
      additionalBreaks: prev.additionalBreaks.map(entry => (entry.id === id ? { ...entry, ...patch } : entry)),
    }));
  };
  const removeExtraBreak = (id: string) => {
    if (readOnly) return;
    markTouched();
    setDraft(prev => ({
      ...prev,
      additionalBreaks: prev.additionalBreaks.filter(entry => entry.id !== id),
    }));
  };
  const reloadLatest = () => {
    setDraft(draftFromMeal(effectiveMeal));
    setSeedAtOpen(seedSignature);
    setTouched(false);
    touchedRef.current = false;
    setStale(false);
  };

  const save = () => {
    if (!canSave || draftStale || !built.meal || readOnly) return;
    dispatch({
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: {
        reportId: report.id,
        expectedRevision: report.revision,
        scope,
        targetId,
        field: 'lunch',
        value: built.meal,
      },
    });
    notifyGlideLocalChange();
    onClose();
  };

  const clearOwn = () => {
    if (readOnly || draftStale || !ownMeal) return;
    dispatch({
      type: 'SET_DAILY_REPORT_ACTUAL',
      payload: {
        reportId: report.id,
        expectedRevision: report.revision,
        scope,
        targetId,
        field: 'lunch',
        value: null,
      },
    });
    notifyGlideLocalChange();
    onClose();
  };

  const outcomeLabel = effectiveMeal ? resolveMealValue(effectiveMeal, baseline.plannedLunchMin).label : 'Not reported';
  const inheritedLabel = inherited
    ? resolveMealValue(inherited.meal, baseline.plannedLunchMin).label
    : '';
  const baseStatus = ownMeal
    ? inherited ? `Overrides ${inheritedSourceLabel(inherited.source)}` : 'Recorded on this row'
    : inherited ? `Inherited from ${inheritedSourceLabel(inherited.source)}` : 'Not reported';
  const baseSource = ownMeal ? 'own' : inherited ? inherited.source : 'none';
  const plannedText = baseline.plannedLunchMin != null
    ? `${baseline.plannedLunchLabel ? `${baseline.plannedLunchLabel} · ` : ''}${formatDuration(baseline.plannedLunchMin)}${baseline.plannedLunchTime ? ` @ ${baseline.plannedLunchTime}` : ''}`
    : 'No lunch planned';
  const hasDetails = !!effectiveMeal && hasDailyReportBreakDetails(effectiveMeal);

  return (
    <Modal
      open
      onClose={onClose}
      title="Break facts"
      icon={<Clock className="w-4 h-4" />}
      width="max-w-2xl"
      footer={readOnly ? (
        <ModalFooter>
          <ModalFooterButton onClick={onClose}>Close</ModalFooterButton>
        </ModalFooter>
      ) : (
        <ModalFooter>
          {ownMeal && (
            <ModalFooterButton variant="danger" className="mr-auto" onClick={clearOwn} disabled={draftStale}>
              {inherited ? 'Restore inherited' : 'Clear break'}
            </ModalFooterButton>
          )}
          <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
          <ModalFooterButton
            data-modal-confirm
            onClick={save}
            disabled={!canSave}
            title={!effectiveMeal
              ? 'Pick a break outcome in the Break column first'
              : draftStale
                ? 'Reload latest before saving'
                : built.errors.length > 0
                  ? 'Fix the highlighted fields'
                  : !changed
                    ? 'No changes to save'
                    : undefined}
          >
            Save
          </ModalFooterButton>
        </ModalFooter>
      )}
    >
      <div className="space-y-5 p-6" data-break-facts-modal data-break-facts-scope={scope}>
        {readOnly && (
          <p
            role="status"
            className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]"
            data-break-facts-readonly
          >
            View only — break facts can&rsquo;t be edited.
          </p>
        )}

        {showStaleNotice && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-muted)]"
            data-break-facts-stale
          >
            <span>Break facts changed elsewhere.</span>
            <Button variant="subtle" onClick={reloadLatest}>Reload latest</Button>
          </div>
        )}

        <section
          className="space-y-2 rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] p-3"
          data-break-facts-summary
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="min-w-0 truncate text-xs font-semibold text-[color:var(--ui-text-strong)]">{subject || 'Break facts'}</h4>
            <span className={GROUP_PILL} data-break-facts-source={baseSource}>{baseStatus}</span>
          </div>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Break outcome</span>
            <span className="text-sm font-semibold text-[color:var(--ui-text-strong)]" data-break-facts-outcome>{outcomeLabel}</span>
            {hasDetails && <span className={GROUP_PILL}>Details recorded</span>}
          </div>
          <p className={FIELD_HINT}>Planned lunch: {plannedText}</p>
          {!ownMeal && inherited && (
            <p className={FIELD_HINT} data-break-facts-inherited>
              Shown from {inheritedSourceLabel(inherited.source)}&rsquo;s break.
              {!readOnly && ' Saving changes creates an exception on this row; clearing it restores the inherited value.'}
            </p>
          )}
          {ownMeal && inherited && (
            <p className={FIELD_HINT}>
              This row has its own break exception. {inheritedSourceLabel(inherited.source)} break: {inheritedLabel}.
              {!readOnly && ' Restore inherited clears this row’s break.'}
            </p>
          )}
          {ownMeal && !inherited && scope !== 'day' && (
            <p className={FIELD_HINT}>
              This row has its own break exception.
              {!readOnly && ' Clear break returns it to not reported.'}
            </p>
          )}
          {!effectiveMeal && (
            <p className={FIELD_HINT} data-break-facts-empty>
              No break outcome recorded yet. Pick As planned, minutes or Missed in the Break column, then add break facts.
            </p>
          )}
        </section>

        {effectiveMeal && (
          <>
            <section className="space-y-3" data-break-facts-details>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h4 className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Break details</h4>
                <span className="text-[11px] text-[color:var(--ui-text-faint)]">
                  Times accept 12:00 or ±15m{clockAnchor ? ` (anchor ${clockAnchor})` : ''}.
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <ClockField
                  label="Actual start"
                  value={draft.start}
                  onChange={raw => update({ start: raw })}
                  readOnly={fieldsDisabled}
                  ariaLabel="Actual break start"
                  anchor={clockAnchor}
                />
                <ClockField
                  label="Actual end"
                  value={draft.end}
                  onChange={raw => update({ end: raw })}
                  readOnly={fieldsDisabled}
                  ariaLabel="Actual break end"
                  anchor={clockAnchor}
                />
              </div>

              <div className="flex flex-wrap items-end gap-x-4 gap-y-3 rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] p-3">
                <Checkbox
                  variant="plain"
                  checked={draft.interrupted}
                  onChange={checked => update({
                    interrupted: checked,
                    ...(checked ? {} : { interruptionMinutes: undefined }),
                  })}
                  disabled={fieldsDisabled}
                  label={<span className="text-xs text-[color:var(--ui-text-strong)]">Break was interrupted</span>}
                />
                {draft.interrupted && (
                  <div className="min-w-[9rem] max-w-[12rem] flex-1 space-y-1">
                    <span className={FIELD_LABEL}>Interruption minutes</span>
                    <MinutesField
                      label="Interruption minutes"
                      value={draft.interruptionMinutes}
                      onChange={minutes => update({ interruptionMinutes: minutes })}
                      readOnly={fieldsDisabled}
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <TextField
                  id="break-facts-reason"
                  label="Reason"
                  value={draft.reason}
                  onChange={value => update({ reason: value })}
                  readOnly={fieldsDisabled}
                  placeholder="Why the break changed"
                />
                <TextField
                  id="break-facts-note"
                  label="Note"
                  value={draft.note}
                  onChange={value => update({ note: value })}
                  readOnly={fieldsDisabled}
                  placeholder="Optional note"
                />
              </div>
            </section>

            <section className="space-y-2" data-break-facts-additional>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Additional breaks</h4>
                {!readOnly && (
                  <Button
                    variant="subtle"
                    icon={<Plus className="w-3.5 h-3.5" />}
                    onClick={addExtraBreak}
                    disabled={fieldsDisabled || draft.additionalBreaks.length >= 20}
                    title={draft.additionalBreaks.length >= 20 ? 'Up to 20 additional breaks' : undefined}
                  >
                    Add break
                  </Button>
                )}
              </div>
              {draft.additionalBreaks.length === 0 ? (
                <p className={FIELD_HINT}>No additional breaks recorded.</p>
              ) : draft.additionalBreaks.map((entry, index) => (
                <div
                  key={entry.id}
                  className="space-y-3 rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] p-3"
                  data-break-facts-extra={entry.id}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[color:var(--ui-text-strong)]">Break {index + 1}</span>
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => removeExtraBreak(entry.id)}
                        aria-label={`Remove additional break ${index + 1}`}
                        title="Remove break"
                        className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-[color:var(--ui-text-muted)] transition-colors hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-danger-text)]"
                      >
                        <X className="w-3.5 h-3.5" /> Remove
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <TextField
                      id={`break-facts-extra-label-${entry.id}`}
                      label="Label"
                      value={entry.label}
                      onChange={value => updateExtraBreak(entry.id, { label: value })}
                      readOnly={fieldsDisabled}
                      placeholder="e.g. Coffee"
                    />
                    <div className="min-w-0 space-y-1">
                      <span className={FIELD_LABEL}>Minutes</span>
                      <MinutesField
                        label={`Additional break ${index + 1} minutes`}
                        value={entry.minutes}
                        onChange={minutes => updateExtraBreak(entry.id, { minutes })}
                        readOnly={fieldsDisabled}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <ClockField
                      label="Start"
                      value={entry.start}
                      onChange={raw => updateExtraBreak(entry.id, { start: raw })}
                      readOnly={fieldsDisabled}
                      ariaLabel={`Additional break ${index + 1} start`}
                      anchor={clockAnchor}
                    />
                    <ClockField
                      label="End"
                      value={entry.end}
                      onChange={raw => updateExtraBreak(entry.id, { end: raw })}
                      readOnly={fieldsDisabled}
                      ariaLabel={`Additional break ${index + 1} end`}
                      anchor={clockAnchor}
                    />
                  </div>
                  <TextField
                    id={`break-facts-extra-note-${entry.id}`}
                    label="Note"
                    value={entry.note}
                    onChange={value => updateExtraBreak(entry.id, { note: value })}
                    readOnly={fieldsDisabled}
                    placeholder="Optional note"
                  />
                </div>
              ))}
            </section>

            {built.errors.length > 0 && (
              <div
                role="alert"
                className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] px-3 py-2 text-[11px] text-[color:var(--ui-text-strong)]"
                data-break-facts-errors
              >
                <ul className="list-disc space-y-0.5 pl-4">
                  {built.errors.map((error, index) => <li key={`${index}:${error}`}>{error}</li>)}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};

export default BreakFactsModal;
