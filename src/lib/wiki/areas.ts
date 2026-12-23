import type { WikiArea } from './types';

/** Wiki areas in reading order. One article module per area under ./articles/. */
export const WIKI_AREAS: WikiArea[] = [
  { id: 'schedule', title: 'Schedule' },
  { id: 'calendar-production', title: 'Calendar & Production' },
  { id: 'breakdown', title: 'Breakdown & Elements' },
  { id: 'budget', title: 'Budget & Cost' },
  { id: 'design-reports', title: 'Design, Reports & Print' },
  { id: 'collab-app', title: 'Collaboration, Projects & App' },
];
