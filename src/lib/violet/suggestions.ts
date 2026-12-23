/**
 * Page-, mini-tab- and state-aware Violet starter/fallback suggestions (RM-542).
 * ONE pure builder used by the empty Violet modal and reply examples.
 * `rotation` shifts the window through each pool so starters vary per open.
 */
import type { Project } from '../../types';
import { snapshotSchedule } from './project';
import { formatDateKey, localDateKey } from './dates';
import { GUIDED_FLOWS, type GuidedFlowId } from './actionTemplates';
import type { VioletSelection } from './selection';

export interface VioletSuggestion {
  label: string;
  request: string;
  /** Fill the composer with this request instead of sending it. */
  prefill?: boolean;
}

const wiki = (title: string): VioletSuggestion => ({ label: title, request: title });
const guide = (id: GuidedFlowId, label?: string): VioletSuggestion => ({
  label: label ?? GUIDED_FLOWS[id].prompt,
  request: GUIDED_FLOWS[id].prompt,
});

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

const TAB_EXTRAS: Record<string, VioletSuggestion[]> = {
  schedule: [
    wiki('How do I change a day’s call time?'),
    wiki('How do I add day breaks automatically?'),
    wiki('How do I use schedule versions?'),
    wiki('How do I add a banner to every day?'),
  ],
  calendar: [
    wiki('How do I set production dates and weekly days off?'),
    wiki('How do I use calendar versions?'),
    wiki('How do rules and red flags work?'),
    wiki('How do I plan a day in the Day Manager?'),
  ],
  rules: [
    wiki('How do I fix a rule violation?'),
    wiki('How do I use calendar versions?'),
    wiki('How do I plan a day in the Day Manager?'),
    wiki('How do I copy one day’s details to another day?'),
  ],
  budget: [
    wiki('How do I write a formula or use a global on a budget line?'),
    wiki('How do fringes and groups affect a line’s cost?'),
    wiki('How do I manage budget versions and lock one?'),
    wiki('How do markups and estimated incentives change the total?'),
  ],
  breakdown: [
    wiki('How do I manage elements in the Element Manager?'),
    wiki('How do I add cast, booking details and custom categories?'),
    wiki('How do I tag elements on the screenplay?'),
    wiki('How do I edit scenes in the Glide Breakdown?'),
  ],
  design: [
    wiki('How do I design the stripboard row layout?'),
    wiki('How do report fields, tokens and free tables work?'),
    wiki('How do I build and edit a call sheet?'),
    wiki('How do I print or save a PDF?'),
  ],
  reports: [
    wiki('What is a DOOD?'),
    wiki('What is an element?'),
    wiki('How do report fields, tokens and free tables work?'),
    wiki('How do repeats, tables and scopes work?'),
  ],
  production: [
    wiki('How do I assign day crew and set a crew template?'),
    wiki('How do I set up call times, stages and precalls?'),
    wiki('How do I copy one day’s details to another day?'),
    wiki('How do I start, confirm or correct a Daily Report?'),
  ],
};

/** Mini-tab specific suggestion pools (keyed `tab/subTab` or `tab/subTab/mode`). */
const SECTION_SUGGESTIONS: Record<string, VioletSuggestion[]> = {
  'breakdown/elements': [
    wiki('How do I manage elements in the Element Manager?'),
    wiki('How do I add cast, booking details and custom categories?'),
    wiki('How do I link elements, crew and locations?'),
    wiki('How do I edit an element’s details, links and events?'),
    wiki('Find duplicate elements'),
    wiki('Find unused elements'),
    wiki('How do I fill in a scene on the Breakdown Sheet?'),
    wiki('How do I edit scenes in the Glide Breakdown?'),
  ],
  'breakdown/sheet': [
    wiki('How do I fill in a scene on the Breakdown Sheet?'),
    wiki('How to add a prop'),
    wiki('How do I add cast, booking details and custom categories?'),
    wiki('How do I import or export scripts, breakdowns and projects?'),
    wiki('How do I edit scenes in the Glide Breakdown?'),
    wiki('How do I manage elements in the Element Manager?'),
    wiki('How do I link elements, crew and locations?'),
    wiki('What is a Board ID?'),
  ],
  'breakdown/glide': [
    wiki('How do I edit scenes in the Glide Breakdown?'),
    wiki('How do I fill in a scene on the Breakdown Sheet?'),
    wiki('How to add a prop'),
    wiki('Find unused elements'),
    wiki('Find duplicate elements'),
    wiki('How do I manage elements in the Element Manager?'),
    wiki('How do I link elements, crew and locations?'),
    wiki('How do I add cast, booking details and custom categories?'),
  ],
  'breakdown/script': [
    wiki('How do I tag elements on the screenplay?'),
    wiki('How do I cut, split or merge scenes in the script?'),
    wiki('How do I update the script from a revised screenplay?'),
    wiki('How do I import or export scripts, breakdowns and projects?'),
    wiki('How do I fill in a scene on the Breakdown Sheet?'),
    wiki('How do I manage elements in the Element Manager?'),
    wiki('How do I link elements, crew and locations?'),
    wiki('What is a script body?'),
  ],
  'calendar/dayTypes': [
    wiki('How do I mark a day off, hold or travel?'),
    wiki('How do I set production dates and weekly days off?'),
    wiki('How do I use calendar versions?'),
    wiki('How do rules and red flags work?'),
    wiki('How do I fix a rule violation?'),
    wiki('How do I plan a day in the Day Manager?'),
    wiki('How do I copy one day’s details to another day?'),
    wiki('How do I use calendar versions?'),
  ],
  'design/colors': [
    wiki('How do I set custom colors for strips?'),
    wiki('What is a color rule?'),
    wiki('How do I design the stripboard row layout?'),
    wiki('How do I print or save a PDF?'),
    wiki('How do I build a custom report?'),
    wiki('How do I build and edit a call sheet?'),
    wiki('What is a fallback color?'),
    wiki('How do report fields, tokens and free tables work?'),
  ],
  'design/ribbons': [
    wiki('How do I design the stripboard row layout?'),
    wiki('How do I set custom colors for strips?'),
    wiki('What is a color rule?'),
    wiki('How do I print or save a PDF?'),
    wiki('How do I edit a scene on the stripboard?'),
    wiki('How do I sort the stripboard?'),
    wiki('How do I add a banner to every day?'),
    wiki('How do I use schedule versions?'),
  ],
  'design/designer': [
    wiki('How do I build a custom report?'),
    wiki('How do report fields, tokens and free tables work?'),
    wiki('How do repeats, tables and scopes work?'),
    wiki('How do I build and edit a call sheet?'),
    wiki('How do I print or save a PDF?'),
    wiki('What is a report block?'),
    wiki('What is a collection?'),
    wiki('What is a repeat?'),
  ],
  'reports/doods': [
    wiki('How do I read DOODs and Element Breakdown?'),
    wiki('What is a DOOD?'),
    wiki('How do I print or save a PDF?'),
    wiki('How do I build a custom report?'),
    wiki('What is an element?'),
    wiki('What is a call sheet?'),
    wiki('How do I build and edit a call sheet?'),
    wiki('How do report fields, tokens and free tables work?'),
  ],
  'reports/elementBreakdown': [
    wiki('How do I read DOODs and Element Breakdown?'),
    wiki('How do I build a custom report?'),
    wiki('How do I print or save a PDF?'),
    wiki('What is a DOOD?'),
    wiki('What is an element?'),
    wiki('What is a report design?'),
    wiki('What is a call sheet?'),
    wiki('How do I build and edit a call sheet?'),
  ],
  'budget/cost': [
    wiki('How do I record expenses and read the Cost Report?'),
    wiki('How do I manage budget versions and lock one?'),
    wiki('How do overtime profiles, pay agreements and the OT memo work?'),
    wiki('How do markups and estimated incentives change the total?'),
    wiki('How do I start a budget?'),
    wiki('How do I add lines, accounts and categories?'),
    wiki('How do I write a formula or use a global on a budget line?'),
    wiki('How do I link a budget line to the schedule?'),
  ],
  'budget/expenses': [
    wiki('How do I record expenses and read the Cost Report?'),
    wiki('How do I manage budget versions and lock one?'),
    wiki('How do overtime profiles, pay agreements and the OT memo work?'),
    wiki('How do markups and estimated incentives change the total?'),
    wiki('How do I start a budget?'),
    wiki('How do I link a budget line to the schedule?'),
    wiki('How do I add lines, accounts and categories?'),
    wiki('How do I write a formula or use a global on a budget line?'),
  ],
  'budget/library': [
    wiki('How do fringes and groups affect a line’s cost?'),
    wiki('How do markups and estimated incentives change the total?'),
    wiki('How do overtime profiles, pay agreements and the OT memo work?'),
    wiki('How do I write a formula or use a global on a budget line?'),
    wiki('How do I start a budget?'),
    wiki('How do I add lines, accounts and categories?'),
    wiki('How do I link a budget line to the schedule?'),
    wiki('How do I manage budget versions and lock one?'),
  ],
  'production/days/callsheet': [
    wiki('How do I build and edit a call sheet?'),
    wiki('How do I print or save a PDF?'),
    wiki('What is a call sheet?'),
    wiki('How do I plan a day in the Day Manager?'),
    wiki('How do I copy one day’s details to another day?'),
    wiki('How do I assign day crew and set a crew template?'),
    wiki('How do I start, confirm or correct a Daily Report?'),
    wiki('How do I build a custom report?'),
  ],
  'production/days/report': [
    wiki('How do I start, confirm or correct a Daily Report?'),
    wiki('How do overtime profiles, pay agreements and the OT memo work?'),
    wiki('How do I print or save a PDF?'),
    wiki('How do I plan a day in the Day Manager?'),
    wiki('How do I assign day crew and set a crew template?'),
    wiki('How do I set up call times, stages and precalls?'),
    wiki('How do I copy one day’s details to another day?'),
    wiki('How do I build and edit a call sheet?'),
  ],
  'production/crew': [
    wiki('How do I manage crew roles, people and links?'),
    wiki('How do I assign day crew and set a crew template?'),
    wiki('How do I set up call times, stages and precalls?'),
    wiki('How do I link elements, crew and locations?'),
    wiki('How do I copy one day’s details to another day?'),
    wiki('How do I start, confirm or correct a Daily Report?'),
    wiki('How do I plan a day in the Day Manager?'),
    wiki('How do I add locations and map pins?'),
  ],
  'production/locations': [
    wiki('How do I add locations and map pins?'),
    wiki('How do I link elements, crew and locations?'),
    wiki('How do I plan a day in the Day Manager?'),
    wiki('How do I copy one day’s details to another day?'),
    wiki('How do I assign day crew and set a crew template?'),
    wiki('How do I set up call times, stages and precalls?'),
    wiki('How do I start, confirm or correct a Daily Report?'),
    wiki('How do I build and edit a call sheet?'),
  ],
};

const TAB_ACTIONS: Record<string, VioletSuggestion[]> = {
  schedule: [
    guide('set-day-call', 'Change a day call time…'),
    guide('move-scene', 'Move a scene…'),
    guide('add-day-note', 'Add a day note…'),
  ],
  calendar: [
    guide('add-event', 'Add a calendar event…'),
    guide('set-day-call', 'Change a day call time…'),
    guide('add-day-note', 'Add a day note…'),
  ],
  breakdown: [
    guide('set-scene-duration', 'Set a scene duration…'),
    guide('link', 'Prepare a link…'),
    guide('booking-terms', 'Prepare booking terms…'),
  ],
  budget: [
    { label: 'Budget formula draft…', request: 'Prepare a budget draft for ', prefill: true },
    guide('set-day-call', 'Change a day call time…'),
  ],
  design: [
    guide('call-sheet', 'Call sheet checklist…'),
    guide('department-report', 'Department report draft…'),
    guide('open-call-sheet', 'Open a call sheet…'),
  ],
  reports: [
    guide('department-report', 'Department report draft…'),
    { label: 'How do I build a custom report?', request: 'How do I build a custom report?' },
  ],
  production: [
    guide('call-sheet', 'Call sheet checklist…'),
    guide('open-call-times', 'Open call times…'),
    guide('add-event', 'Add a calendar event…'),
    guide('add-crew-member', 'Add a crew member…'),
    guide('set-day-call', 'Change a day call time…'),
  ],
  rules: [
    guide('availability-rule', 'Prepare an availability rule…'),
    guide('add-day-note', 'Add a day note…'),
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

function rotatePick(pool: VioletSuggestion[], rotation: number, limit = 4): VioletSuggestion[] {
  const count = Math.min(limit, pool.length);
  if (count === 0) return [];
  const offset = ((Math.floor(rotation) % pool.length) + pool.length) % pool.length;
  return Array.from({ length: count }, (_, i) => pool[(offset + i) % pool.length]);
}

/** Suggestions for the current tab, mini-tab and project state. */
export function violetSuggestions(
  activeTab: string,
  project: Project | null,
  now: Date = new Date(),
  subTab?: string,
  subMode?: string,
  rotation = 0,
  selection?: VioletSelection,
): VioletSuggestion[] {
  const out: VioletSuggestion[] = [];
  const add = (suggestion: VioletSuggestion | undefined) => {
    if (suggestion && !out.some(item => item.request === suggestion.request)) out.push(suggestion);
  };
  const addAll = (list: VioletSuggestion[] | undefined) => {
    for (const suggestion of list || []) add(suggestion);
  };

  const today = localDateKey(now);
  const days = project
    ? snapshotSchedule(project).days.filter(day => day.date && day.chronoDay > 0)
    : [];
  const day = days.find(item => item.date >= today) ?? days.at(-1);

  // Live selection first: give the user something to do with what they picked.
  if (selection?.sceneIds?.length && activeTab === 'schedule') {
    const count = selection.sceneIds.length;
    add(guide('move-selected', count === 1 ? 'Move selected scene…' : `Move ${count} selected scenes…`));
    if (count === 1) {
      const scene = (project?.scenes || []).find(item => item.id === selection.sceneIds![0]);
      if (scene?.sceneNumber) {
        add({ label: `Who’s in scene ${scene.sceneNumber}?`, request: `Who's in scene ${scene.sceneNumber}?` });
      }
    }
  }
  const selectedDay = selection?.dayDate ? days.find(item => item.date === selection.dayDate) : undefined;
  if (selectedDay) {
    add({ label: `Brief · ${formatDateKey(selectedDay.date)}`, request: `Brief me on ${selectedDay.date}` });
    const n = selectedDay.chronoDay;
    add({ label: `Call sheet checklist · Day ${n}`, request: `Prepare a call sheet checklist for ${selectedDay.date}` });
    add({ label: `Add a note · Day ${n}`, request: `Add a note to ${selectedDay.date}: `, prefill: true });
  }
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
    addAll(section);
  } else if (activeTab === 'budget') {
    if (project?.budget) {
      add({ label: 'What’s our budget?', request: 'What’s our budget?' });
      add({ label: '15% of our budget', request: 'What’s 15% of our budget?' });
      add({ label: 'Show budget formula errors', request: 'Show budget formula errors' });
    }
    add(PAGE_HOW_TO.budget);
    addAll(TAB_EXTRAS.budget);
  } else if (activeTab === 'breakdown') {
    const cast = project?.castMembers?.[0];
    if (cast) add({ label: `Who is ${cast.name || 'cast 1'}?`, request: `Who is cast ${cast.id}?` });
    add({ label: 'Find unused elements', request: 'Find unused elements' });
    add(PAGE_HOW_TO.breakdown);
    add({ label: 'Find duplicate elements', request: 'Find duplicate elements' });
    addAll(TAB_EXTRAS.breakdown);
  } else if (activeTab === 'calendar' || activeTab === 'rules') {
    if ((project?.rules || []).length > 0) add({ label: 'Any conflicts this week?', request: 'Any conflicts this week?' });
    for (const suggestion of daySuggestions().slice(0, 2)) add(suggestion);
    add(PAGE_HOW_TO[activeTab]);
    addAll(TAB_EXTRAS[activeTab]);
  } else if (STATIC_BY_TAB[activeTab]) {
    addAll(STATIC_BY_TAB[activeTab]);
    add(PAGE_HOW_TO[activeTab]);
    if (day) add({ label: `Brief · ${formatDateKey(day.date)}`, request: `Brief me on ${day.date}` });
    addAll(TAB_EXTRAS[activeTab]);
  } else {
    // Schedule + Production Days manager + any remaining workspace: next shoot day.
    addAll(daySuggestions());
    add(PAGE_HOW_TO[activeTab]);
    addAll(TAB_EXTRAS[activeTab]);
  }

  addAll(TAB_ACTIONS[activeTab]);

  // Generic state-aware fallbacks fill the pool.
  add({ label: 'How many shoot days do we have?', request: 'How many shoot days do we have?' });
  if (project?.budget) add({ label: 'What’s our budget?', request: 'What’s our budget?' });
  add({ label: 'What can you do?', request: 'What can you do?' });
  return rotatePick(out, rotation);
}
