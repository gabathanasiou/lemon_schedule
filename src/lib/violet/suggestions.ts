/**
 * Page-, mini-tab- and state-aware Violet starter/fallback suggestions (RM-542).
 * ONE pure builder used by the empty Violet modal and reply examples.
 */
import type { Project } from '../../types';
import { snapshotSchedule } from './project';
import { formatDateKey, localDateKey } from './dates';

export interface VioletSuggestion {
  label: string;
  request: string;
}

const wiki = (title: string): VioletSuggestion => ({ label: title, request: title });

const PAGE_HOW_TO: Record<string, VioletSuggestion> = {
  schedule: wiki('How do I sort the stripboard?'),
  calendar: wiki('How do I mark a day off, hold or travel?'),
  breakdown: wiki('How to add a prop'),
  budget: wiki('How do I link a budget line to the schedule?'),
  design: wiki('How do I set custom colors for strips?'),
  reports: wiki('How do I build a custom report?'),
  production: wiki('How do I plan a day in the Day Manager?'),
  rules: wiki('How do rules and red flags work?'),
};

/** Mini-tab specific suggestions (keyed `tab/subTab` or `tab/subTab/mode`). */
const SECTION_SUGGESTIONS: Record<string, VioletSuggestion[]> = {
  'breakdown/elements': [
    wiki('How do I manage elements in the Element Manager?'),
    wiki('How do I add cast, booking details and custom categories?'),
    wiki('How do I link elements, crew and locations?'),
    wiki('How do I edit an element’s details, links and events?'),
  ],
  'breakdown/sheet': [
    wiki('How do I fill in a scene on the Breakdown Sheet?'),
    wiki('How to add a prop'),
    wiki('How do I add cast, booking details and custom categories?'),
    wiki('How do I import or export scripts, breakdowns and projects?'),
  ],
  'breakdown/glide': [
    wiki('How do I edit scenes in the Glide Breakdown?'),
    wiki('How do I fill in a scene on the Breakdown Sheet?'),
    wiki('How to add a prop'),
    wiki('Find unused elements'),
  ],
  'breakdown/script': [
    wiki('How do I tag elements on the screenplay?'),
    wiki('How do I cut, split or merge scenes in the script?'),
    wiki('How do I update the script from a revised screenplay?'),
    wiki('How do I import or export scripts, breakdowns and projects?'),
  ],
  'calendar/dayTypes': [
    wiki('How do I mark a day off, hold or travel?'),
    wiki('How do I set production dates and weekly days off?'),
    wiki('How do I use calendar versions?'),
    wiki('How do rules and red flags work?'),
  ],
  'design/colors': [
    wiki('How do I set custom colors for strips?'),
    wiki('What is a color rule?'),
    wiki('How do I design the stripboard row layout?'),
    wiki('How do I print or save a PDF?'),
  ],
  'design/ribbons': [
    wiki('How do I design the stripboard row layout?'),
    wiki('How do I set custom colors for strips?'),
    wiki('What is a color rule?'),
    wiki('How do I print or save a PDF?'),
  ],
  'design/designer': [
    wiki('How do I build a custom report?'),
    wiki('How do report fields, tokens and free tables work?'),
    wiki('How do repeats, tables and scopes work?'),
    wiki('How do I build and edit a call sheet?'),
  ],
  'reports/doods': [
    wiki('How do I read DOODs and Element Breakdown?'),
    wiki('What is a DOOD?'),
    wiki('How do I print or save a PDF?'),
    wiki('How do I build a custom report?'),
  ],
  'reports/elementBreakdown': [
    wiki('How do I read DOODs and Element Breakdown?'),
    wiki('How do I build a custom report?'),
    wiki('How do I print or save a PDF?'),
    wiki('What is a DOOD?'),
  ],
  'budget/cost': [
    wiki('How do I record expenses and read the Cost Report?'),
    wiki('How do I manage budget versions and lock one?'),
    wiki('How do overtime profiles, pay agreements and the OT memo work?'),
    wiki('How do markups and estimated incentives change the total?'),
  ],
  'budget/expenses': [
    wiki('How do I record expenses and read the Cost Report?'),
    wiki('How do I manage budget versions and lock one?'),
    wiki('How do overtime profiles, pay agreements and the OT memo work?'),
    wiki('How do markups and estimated incentives change the total?'),
  ],
  'budget/library': [
    wiki('How do fringes and groups affect a line’s cost?'),
    wiki('How do markups and estimated incentives change the total?'),
    wiki('How do overtime profiles, pay agreements and the OT memo work?'),
    wiki('How do I write a formula or use a global on a budget line?'),
  ],
  'production/days/callsheet': [
    wiki('How do I build and edit a call sheet?'),
    wiki('How do I print or save a PDF?'),
    wiki('What is a call sheet?'),
    wiki('How do I plan a day in the Day Manager?'),
  ],
  'production/days/report': [
    wiki('How do I start, confirm or correct a Daily Report?'),
    wiki('How do overtime profiles, pay agreements and the OT memo work?'),
    wiki('How do I print or save a PDF?'),
    wiki('How do I plan a day in the Day Manager?'),
  ],
  'production/crew': [
    wiki('How do I manage crew roles, people and links?'),
    wiki('How do I assign day crew and set a crew template?'),
    wiki('How do I set up call times, stages and precalls?'),
    wiki('How do I link elements, crew and locations?'),
  ],
  'production/locations': [
    wiki('How do I add locations and map pins?'),
    wiki('How do I link elements, crew and locations?'),
    wiki('How do I plan a day in the Day Manager?'),
    wiki('How do I copy one day’s details to another day?'),
  ],
};

const STATIC_BY_TAB: Record<string, VioletSuggestion[]> = {
  design: [
    wiki('How do I build a custom report?'),
    wiki('How do I print or save a PDF?'),
  ],
  reports: [
    wiki('How do I read DOODs and Element Breakdown?'),
    wiki('How do I print or save a PDF?'),
  ],
};

/** Suggestions for the current tab, mini-tab and project state. */
export function violetSuggestions(
  activeTab: string,
  project: Project | null,
  now: Date = new Date(),
  subTab?: string,
  subMode?: string,
): VioletSuggestion[] {
  const out: VioletSuggestion[] = [];
  const add = (suggestion: VioletSuggestion | undefined) => {
    if (suggestion && !out.some(item => item.request === suggestion.request)) out.push(suggestion);
  };

  const today = localDateKey(now);
  const days = project
    ? snapshotSchedule(project).days.filter(day => day.date && day.chronoDay > 0)
    : [];
  const day = days.find(item => item.date >= today) ?? days.at(-1);
  const daySuggestions = (): VioletSuggestion[] => {
    if (!day) return [];
    const n = day.chronoDay;
    return [
      { label: `${day.date < today ? 'Past shoot' : 'Brief'} · ${formatDateKey(day.date)}`, request: `Brief me on ${day.date}` },
      { label: `Who’s working on Day ${n}?`, request: `Who’s working ${day.date}?` },
      { label: `What’s Day ${n}’s call?`, request: `What’s Day ${n}’s call?` },
    ];
  };

  const sectionKey = subTab ? `${activeTab}/${subTab}${subMode ? `/${subMode}` : ''}` : '';
  const section = sectionKey
    ? SECTION_SUGGESTIONS[sectionKey] ?? (subMode ? SECTION_SUGGESTIONS[`${activeTab}/${subTab}`] : undefined)
    : undefined;

  if (section) {
    for (const suggestion of section) add(suggestion);
  } else if (activeTab === 'budget') {
    if (project?.budget) {
      add({ label: 'What’s our budget?', request: 'What’s our budget?' });
      add({ label: '15% of our budget', request: 'What’s 15% of our budget?' });
      add({ label: 'Show budget formula errors', request: 'Show budget formula errors' });
    }
    add(PAGE_HOW_TO.budget);
  } else if (activeTab === 'breakdown') {
    const cast = project?.castMembers?.[0];
    if (cast) add({ label: `Who is ${cast.name || 'cast 1'}?`, request: `Who is cast ${cast.id}?` });
    add({ label: 'Find unused elements', request: 'Find unused elements' });
    add(PAGE_HOW_TO.breakdown);
    add({ label: 'Find duplicate elements', request: 'Find duplicate elements' });
  } else if (activeTab === 'calendar' || activeTab === 'rules') {
    if ((project?.rules || []).length > 0) add({ label: 'Any conflicts this week?', request: 'Any conflicts this week?' });
    for (const suggestion of daySuggestions().slice(0, 2)) add(suggestion);
    add(PAGE_HOW_TO[activeTab]);
  } else if (STATIC_BY_TAB[activeTab]) {
    for (const suggestion of STATIC_BY_TAB[activeTab]) add(suggestion);
    add(PAGE_HOW_TO[activeTab]);
    if (day) add({ label: `Brief · ${formatDateKey(day.date)}`, request: `Brief me on ${day.date}` });
  } else {
    // Schedule + Production Days manager + any remaining workspace: next shoot day.
    for (const suggestion of daySuggestions()) add(suggestion);
    add(PAGE_HOW_TO[activeTab]);
  }

  // Generic state-aware fallbacks fill to four suggestions.
  add({ label: 'How many shoot days do we have?', request: 'How many shoot days do we have?' });
  if (project?.budget) add({ label: 'What’s our budget?', request: 'What’s our budget?' });
  add({ label: 'What can you do?', request: 'What can you do?' });
  return out.slice(0, 4);
}
