import type { CrewPerson, OvertimePersonSettings } from '../../types';

export interface CrewOvertimePatch {
  dailyHours?: number | null;
  multiplier?: number | null;
  guaranteeHours?: number | null;
}

/**
 * Wire-safe UPDATE_CREW_PERSON patch: `null` is the serializable CLEAR sentinel
 * for optional fields (JSON drops `undefined` keys). Existing Partial<CrewPerson>
 * callers remain valid.
 */
export type CrewPersonUpdatesPatch = {
  [K in keyof CrewPerson]?: K extends 'overtime'
    ? OvertimePersonSettings | CrewOvertimePatch | null
    : CrewPerson[K] | null;
};

const CLEARABLE_CREW_KEYS = new Set([
  'phone',
  'email',
  'rateCents',
  'rateUnit',
  'guaranteeHours',
  'overtime',
]);

/**
 * Apply an UPDATE_CREW_PERSON patch: optional keys are deleted on `null`,
 * everything else is assigned as before (never leaves a null sentinel stored).
 */
export function applyCrewPersonUpdates(person: CrewPerson, updates: CrewPersonUpdatesPatch): CrewPerson {
  const next: Record<string, unknown> = { ...person };
  for (const [key, value] of Object.entries(updates as Record<string, unknown>)) {
    if (value === null && CLEARABLE_CREW_KEYS.has(key)) delete next[key];
    else next[key] = value;
  }
  return next as unknown as CrewPerson;
}
