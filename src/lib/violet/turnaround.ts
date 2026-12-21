/** Shared turnaround disclosure answer (RM-518; one owner for terse and
 * explanation paths). Scheduled wrap/call only; captured actuals noted. */
import type { DayView } from '../dayViewModel';
import type { VioletCard } from './cards';
import { dayHeading, displayTime, type ScheduleSnapshot } from './project';

export interface TurnaroundAnswerView {
  text: string;
  details: string[];
  card: VioletCard;
}

export function describeTurnaround(
  snap: ScheduleSnapshot,
  first: DayView,
  second: DayView,
  result: { label: string; from: string; to: string },
): TurnaroundAnswerView {
  const firstIndex = snap.days.findIndex(day => day.date === first.date);
  const secondIndex = snap.days.findIndex(day => day.date === second.date);
  const intervening = secondIndex > firstIndex + 1
    ? snap.days.slice(firstIndex + 1, secondIndex).map(day => dayHeading(day))
    : [];
  const restNote = intervening.length
    ? `Intervening shoot day${intervening.length === 1 ? '' : 's'}: ${intervening.join(', ')} — this elapsed interval is not uninterrupted rest.`
    : 'No intervening shoot days fall between these endpoints.';
  const notes = [
    'No minimum-rest policy is evaluated here; captured actual wrap/call times are reported separately from Daily Reports.',
    restNote,
  ];
  const text = `${dayHeading(first)} wraps at ${displayTime(first.wrap)} → ${dayHeading(second)} calls at ${displayTime(second.callTime)} = ${result.label} turnaround.${intervening.length ? ` Intervening shoot day${intervening.length === 1 ? '' : 's'}: ${intervening.join(', ')} (not uninterrupted rest).` : ''}`;
  return {
    text,
    details: notes,
    card: {
      kind: 'record',
      title: `Turnaround · ${dayHeading(first)} → ${dayHeading(second)}`,
      facts: [
        { id: 'from', label: 'From wrap', value: result.from },
        { id: 'to', label: 'To call', value: result.to },
        { id: 'turnaround', label: 'Turnaround', value: result.label },
        { id: 'basis', label: 'Basis', value: 'Scheduled wrap and call only' },
        ...(intervening.length ? [{ id: 'intervening', label: 'Intervening shoot days', value: intervening.join(', ') }] : []),
      ],
      notes,
    },
  };
}
