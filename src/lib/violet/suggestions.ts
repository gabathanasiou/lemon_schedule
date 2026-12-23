/**
 * Page- and state-aware Violet starter/fallback suggestions (RM-542).
 * ONE pure builder used by the empty Violet modal and reply examples.
 */
import type { Project } from '../../types';
import { snapshotSchedule } from './project';
import { formatDateKey, localDateKey } from './dates';

export interface VioletSuggestion {
  label: string;
  request: string;
}

const PAGE_HOW_TO: Record<string, VioletSuggestion> = {
  schedule: { label: 'How do I sort the stripboard?', request: 'How do I sort the stripboard?' },
  calendar: { label: 'How do I mark a day off or travel?', request: 'How do I mark a day off, hold or travel?' },
  breakdown: { label: 'How to add a prop', request: 'how to add a prop' },
  budget: { label: 'How do I link a line to the schedule?', request: 'How do I link a budget line to the schedule?' },
  design: { label: 'How do I set custom strip colors?', request: 'How do I set custom colors for strips?' },
  reports: { label: 'How do I build a custom report?', request: 'How do I build a custom report?' },
  production: { label: 'How do I plan a day in the Day Manager?', request: 'How do I plan a day in the Day Manager?' },
  rules: { label: 'How do rules and red flags work?', request: 'How do rules and red flags work?' },
};

const STATIC_BY_TAB: Record<string, VioletSuggestion[]> = {
  design: [
    { label: 'How do I build a custom report?', request: 'How do I build a custom report?' },
    { label: 'How do I print or save a PDF?', request: 'How do I print or save a PDF?' },
  ],
  reports: [
    { label: 'How do I read DOODs and Element Breakdown?', request: 'How do I read DOODs and Element Breakdown?' },
    { label: 'How do I print or save a PDF?', request: 'How do I print or save a PDF?' },
  ],
};

/** Suggestions for the current tab, using the project's next shoot day, cast and budget. */
export function violetSuggestions(activeTab: string, project: Project | null, now: Date = new Date()): VioletSuggestion[] {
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

  if (activeTab === 'budget') {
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
    // Schedule + production + any remaining workspace: the current/next shoot day.
    for (const suggestion of daySuggestions()) add(suggestion);
    add(PAGE_HOW_TO[activeTab]);
  }

  // Generic state-aware fallbacks fill to four suggestions.
  add({ label: 'How many shoot days do we have?', request: 'How many shoot days do we have?' });
  if (project?.budget) add({ label: 'What’s our budget?', request: 'What’s our budget?' });
  add({ label: 'What can you do?', request: 'What can you do?' });
  return out.slice(0, 4);
}
