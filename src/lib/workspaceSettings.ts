import { BUDGET_LIBRARY_SECTIONS } from './budget/librarySections';

/** Stable destinations, independent of which page or pop-out is mounted.
 * The host owns opening the requested section and enforcing its edit locks. */
export const calendarSettings = {
  productionDates: { id: 'productionDates', label: 'Production Dates' },
  dayTypes: { id: 'dayTypes', label: 'Day Types' },
} as const;

export const WORKSPACE_SETTINGS = {
  budget: BUDGET_LIBRARY_SECTIONS,
  calendar: Object.values(calendarSettings),
  production: [
    { id: 'details', label: 'Production Details' },
    { id: 'callTimes', label: 'Call Times' },
    { id: 'agreements', label: 'Pay agreements' },
    { id: 'profiles', label: 'Overtime profiles' },
  ],
} as const;

type Sections = typeof WORKSPACE_SETTINGS;
export type SettingsTarget = {
  [K in keyof Sections]: { workspace: K; section: Sections[K][number]['id'] }
}[keyof Sections];

/** Bind only the commands offered here; an omitted command stays unavailable. */
export function settingsCommands<K extends keyof Sections>(
  workspace: K,
  handlers: Partial<Record<Sections[K][number]['id'], () => void>>,
) {
  const sections: readonly { id: Sections[K][number]['id']; label: string }[] = WORKSPACE_SETTINGS[workspace];
  return sections.flatMap(({ id, label }) => {
    const open = handlers[id];
    return open ? [{ id, label, open }] : [];
  });
}
