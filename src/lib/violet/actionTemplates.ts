/** Violet action templates and guided slot flows (RM-542). ONE registry behind
 * the composer action palette, contextual starter chips and "do it" prompts.
 * Templates only trigger existing parsed intents/flows; they never write. */
import type { Project } from '../../types';
import type { AppTabId } from '../appNav';
import { formatDateKey } from './dates';
import { dayHeading, snapshotSchedule } from './project';
import { projectDepartments } from '../dayCrew';
import type { VioletChoice } from './types';

export type GuidedFlowId =
  | 'set-day-call'
  | 'move-scene'
  | 'move-selected'
  | 'add-day-note'
  | 'add-day-break'
  | 'set-scene-duration'
  | 'booking-terms'
  | 'link'
  | 'availability-rule'
  | 'crew-role'
  | 'call-sheet'
  | 'department-report'
  | 'open-scene-sheet'
  | 'open-call-sheet'
  | 'add-event'
  | 'open-call-times'
  | 'add-crew-member';

export interface GuidedStep {
  key: string;
  question: string | ((values: Record<string, string>) => string);
  examples?: (values: Record<string, string>, project: Project | null) => string[];
  /** Label/value choices; session wraps them in fresh opaque choice ids. */
  choices?: (project: Project) => { label: string; value: string }[];
  /** Returns an error message when the raw answer is not acceptable. */
  validate?: (raw: string) => string | null;
}

export interface GuidedFlowDef {
  id: GuidedFlowId;
  /** Short prompt accepted by the session and shown on action chips. */
  prompt: string;
  match: RegExp;
  steps: GuidedStep[];
}

const SHOOT_DAY_CHOICES = (project: Project) => snapshotSchedule(project)
  .days.filter(day => day.date && day.chronoDay > 0)
  .map(day => ({ label: dayHeading(day), value: day.date }));

const CAST_CHOICES = (project: Project) => (project.castMembers || []).map(member => ({
  label: `${member.id}. ${member.name || 'Unnamed cast'}`,
  value: `cast ${member.id}`,
}));

const positiveInt = (min: number, max: number, label: string) => (raw: string): string | null => {
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < min || value > max) return `Give ${label} between ${min} and ${max}.`;
  return null;
};

export const GUIDED_FLOWS: Record<GuidedFlowId, GuidedFlowDef> = {
  'set-day-call': {
    id: 'set-day-call',
    prompt: 'Set a day call time',
    match: /^(?:set|change|update)\s+(?:a\s+)?day\s+call(?:\s+time)?$/i,
    steps: [
      { key: 'date', question: 'Which day should I change the call for?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', 'tomorrow'] },
      { key: 'time', question: 'What time should the day call be?', examples: () => ['07:30', '8:00 AM'] },
    ],
  },
  'move-scene': {
    id: 'move-scene',
    prompt: 'Move a scene',
    match: /^(?:move|reschedule)\s+(?:a\s+)?scene$/i,
    steps: [
      {
        key: 'number', question: 'Which scene should move? Give its number (e.g. 12).',
        examples: (_values, project) => (project?.scenes || []).slice(0, 3).map(scene => String(scene.sceneNumber ?? scene.id)),
        validate: raw => (/^[A-Za-z0-9.-]+$/.test(raw.trim()) ? null : 'Give a scene number, such as 12 or 12A.'),
      },
      { key: 'date', question: 'Which shoot day should it move to?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', 'Monday'] },
    ],
  },
  'move-selected': {
    id: 'move-selected',
    prompt: 'Move selected scenes',
    match: /^move\s+(?:the\s+)?selected\s+(?:scenes?|strips?)$/i,
    steps: [
      { key: 'date', question: 'Which shoot day should the selected scenes move to?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', 'Monday'] },
    ],
  },
  'add-day-note': {
    id: 'add-day-note',
    prompt: 'Add a day note',
    match: /^(?:add|write)\s+(?:a\s+)?(?:day\s+)?note$/i,
    steps: [
      { key: 'date', question: 'Which day should get the note?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', 'tomorrow'] },
      { key: 'text', question: 'What should the note say?', examples: () => ['Check permits'] },
    ],
  },
  'add-day-break': {
    id: 'add-day-break',
    prompt: 'Add a day break',
    match: /^(?:add|insert)\s+(?:a\s+)?(?:day\s+)?break$/i,
    steps: [
      { key: 'date', question: 'Which day should get the break?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', 'tomorrow'] },
      { key: 'minutes', question: 'How long should the break be (minutes)?', examples: () => ['30', '60'], validate: positiveInt(1, 480, 'a break length') },
    ],
  },
  'set-scene-duration': {
    id: 'set-scene-duration',
    prompt: 'Set a scene duration',
    match: /^(?:set|change)\s+(?:a\s+)?scene\s+(?:duration|length)$/i,
    steps: [
      {
        key: 'number', question: 'Which scene? Give its number (e.g. 12).',
        examples: (_values, project) => (project?.scenes || []).slice(0, 3).map(scene => String(scene.sceneNumber ?? scene.id)),
        validate: raw => (/^[A-Za-z0-9.-]+$/.test(raw.trim()) ? null : 'Give a scene number, such as 12 or 12A.'),
      },
      { key: 'minutes', question: 'How many minutes should the scene run?', examples: () => ['45'], validate: positiveInt(1, 1440, 'a scene duration') },
    ],
  },
  'booking-terms': {
    id: 'booking-terms',
    prompt: 'Prepare booking terms',
    match: /^(?:prepare|draft)\s+booking\s+terms$/i,
    steps: [
      { key: 'element', question: 'Which cast member are the booking terms for?', choices: CAST_CHOICES },
    ],
  },
  'link': {
    id: 'link',
    prompt: 'Prepare a link',
    match: /^(?:prepare|draft|add)\s+a\s+link$/i,
    steps: [
      { key: 'a', question: 'Which element, crew member, location or department is the link from?', examples: () => ['cast 1', 'prop GUN'] },
      { key: 'b', question: 'Which element, crew member, location or department should it link to?', examples: () => ['prop GUN', 'crew Makis'] },
    ],
  },
  'availability-rule': {
    id: 'availability-rule',
    prompt: 'Prepare an availability rule',
    match: /^(?:prepare|draft|add)\s+an?\s+availability\s+rule$/i,
    steps: [
      { key: 'element', question: 'Which cast member is the availability rule for?', choices: CAST_CHOICES },
      { key: 'date', question: 'Which date should the availability rule cover?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', '2026-12-22'] },
    ],
  },
  'crew-role': {
    id: 'crew-role',
    prompt: 'Create a crew role',
    match: /^(?:create|add)\s+a\s+crew\s+role$/i,
    steps: [
      { key: 'name', question: 'What should the new crew role be called?', examples: () => ['Night Gaffer'] },
      {
        key: 'department', question: 'Which department should it belong to?',
        choices: project => projectDepartments(project).map(dept => ({ label: dept, value: dept })),
        examples: () => ['Grip & Electric', 'Camera'],
      },
    ],
  },
  'call-sheet': {
    id: 'call-sheet',
    prompt: 'Prepare a call sheet checklist',
    match: /^(?:prepare|check|review)\s+(?:a\s+)?(?:day\s+)?call\s*sheet\s+checklist$/i,
    steps: [
      { key: 'date', question: 'Which day should the call sheet checklist use?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', 'tomorrow'] },
    ],
  },
  'department-report': {
    id: 'department-report',
    prompt: 'Prepare a department report draft',
    match: /^(?:prepare|draft)\s+(?:a\s+)?department\s+report(?:\s+draft)?$/i,
    steps: [
      {
        key: 'department', question: 'Which department should the report cover?',
        choices: project => projectDepartments(project).map(dept => ({ label: dept, value: dept })),
        examples: () => ['Camera', 'Grip & Electric'],
      },
    ],
  },
  'open-scene-sheet': {
    id: 'open-scene-sheet',
    prompt: 'Open a scene in Scene Sheet',
    match: /^open\s+(?:a\s+)?scene(?:\s+(?:in\s+(?:the\s+)?)?(?:scene\s+)?sheet)?$/i,
    steps: [
      {
        key: 'number', question: 'Which scene should I open? Give its number (e.g. 12).',
        examples: (_values, project) => (project?.scenes || []).slice(0, 3).map(scene => String(scene.sceneNumber ?? scene.id)),
        validate: raw => (/^[A-Za-z0-9.-]+$/.test(raw.trim()) ? null : 'Give a scene number, such as 12 or 12A.'),
      },
    ],
  },
  'open-call-sheet': {
    id: 'open-call-sheet',
    prompt: 'Open a call sheet',
    match: /^open\s+(?:a\s+)?call\s*sheet$/i,
    steps: [
      { key: 'date', question: 'Which day’s call sheet should I open?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', 'tomorrow'] },
    ],
  },
  'add-event': {
    id: 'add-event',
    prompt: 'Add a calendar event',
    match: /^(?:add|create|new)\s+(?:a\s+)?(?:calendar\s+)?event$/i,
    steps: [
      { key: 'date', question: 'Which day should the event go on?', choices: SHOOT_DAY_CHOICES, examples: () => ['Day 2', 'tomorrow'] },
    ],
  },
  'open-call-times': {
    id: 'open-call-times',
    prompt: 'Open call times',
    match: /^open\s+call\s*times(?:\s+settings)?$/i,
    steps: [],
  },
  'add-crew-member': {
    id: 'add-crew-member',
    prompt: 'Add a crew member',
    match: /^(?:add|create|new)\s+(?:a\s+)?crew\s+member$/i,
    steps: [],
  },
};

/** Match a short guided prompt / direct handoff phrase. Pure. */
export function matchGuidedFlow(input: string): GuidedFlowId | null {
  const text = input.trim().replace(/[.!?]+$/g, '');
  if (!text) return null;
  for (const flow of Object.values(GUIDED_FLOWS)) {
    if (flow.match.test(text)) return flow.id;
  }
  return null;
}

export function isGuidedPrompt(input: string): boolean {
  return matchGuidedFlow(input) !== null;
}

/** Composer palette entries. `prefill` fills the composer with a template;
 * `guided` / direct prompts send through the deterministic session flows. */
export interface VioletActionTemplate {
  id: string;
  label: string;
  /** Capability id from VIOLET_CAPABILITIES (drives availability filtering). */
  capability: string;
  /** Tabs where the action is most relevant; empty = everywhere. */
  tabs?: AppTabId[];
  prompt: string;
  prefill?: boolean;
  keywords?: string;
}

export const VIOLET_ACTION_TEMPLATES: VioletActionTemplate[] = [
  { id: 'set-day-call', label: 'Set a day’s call time…', capability: 'change.dayCall', tabs: ['schedule', 'production', 'calendar'], prompt: GUIDED_FLOWS['set-day-call'].prompt, keywords: 'call time start day' },
  { id: 'move-scene', label: 'Move a scene…', capability: 'change.sceneMove', tabs: ['schedule', 'calendar'], prompt: GUIDED_FLOWS['move-scene'].prompt, keywords: 'reschedule day scene' },
  { id: 'add-day-note', label: 'Add a day note…', capability: 'change.dayRows', tabs: ['schedule', 'production', 'calendar'], prompt: GUIDED_FLOWS['add-day-note'].prompt, keywords: 'note day' },
  { id: 'add-day-break', label: 'Add a day break…', capability: 'change.dayRows', tabs: ['schedule', 'production'], prompt: GUIDED_FLOWS['add-day-break'].prompt, keywords: 'break lunch minutes day' },
  { id: 'set-scene-duration', label: 'Set a scene duration…', capability: 'change.dayRows', tabs: ['schedule', 'breakdown'], prompt: GUIDED_FLOWS['set-scene-duration'].prompt, keywords: 'duration length minutes scene' },
  { id: 'booking-terms', label: 'Prepare booking terms…', capability: 'prepare.booking', tabs: ['breakdown', 'production'], prompt: GUIDED_FLOWS['booking-terms'].prompt, keywords: 'cast booking rate' },
  { id: 'prepare-link', label: 'Prepare a link…', capability: 'prepare.links', tabs: ['breakdown'], prompt: GUIDED_FLOWS.link.prompt, keywords: 'link element department' },
  { id: 'availability-rule', label: 'Prepare an availability rule…', capability: 'prepare.rule', tabs: ['rules', 'calendar', 'breakdown'], prompt: GUIDED_FLOWS['availability-rule'].prompt, keywords: 'rule cast availability' },
  { id: 'crew-role', label: 'Create a crew role…', capability: 'change.crewRole', tabs: ['production'], prompt: GUIDED_FLOWS['crew-role'].prompt, keywords: 'crew role department' },
  { id: 'call-sheet-checklist', label: 'Call sheet checklist…', capability: 'prepare.reports', tabs: ['production'], prompt: GUIDED_FLOWS['call-sheet'].prompt, keywords: 'call sheet check day' },
  { id: 'department-report', label: 'Department report draft…', capability: 'prepare.reports', tabs: ['design', 'reports', 'production'], prompt: GUIDED_FLOWS['department-report'].prompt, keywords: 'report draft department' },
  { id: 'budget-draft', label: 'Budget formula draft…', capability: 'prepare.budgetDraft', tabs: ['budget'], prompt: 'Prepare a budget draft for ', prefill: true, keywords: 'budget formula line draft' },
  { id: 'duplicate-schedule', label: 'Duplicate schedule with moves…', capability: 'change.duplicateSchedule', tabs: ['schedule'], prompt: 'Duplicate the schedule and move scenes ', prefill: true, keywords: 'duplicate copy schedule move' },
  { id: 'what-if', label: 'What-if simulation…', capability: 'read.scenarios', tabs: ['schedule', 'budget'], prompt: 'What if ', prefill: true, keywords: 'what if simulate' },
  { id: 'open-call-times', label: 'Open call times…', capability: 'view.open', tabs: ['production', 'schedule'], prompt: GUIDED_FLOWS['open-call-times'].prompt, keywords: 'call times settings modal' },
  { id: 'add-event', label: 'Add a calendar event…', capability: 'view.open', tabs: ['calendar', 'production'], prompt: GUIDED_FLOWS['add-event'].prompt, keywords: 'event calendar modal add' },
  { id: 'add-crew-member', label: 'Add a crew member…', capability: 'view.open', tabs: ['production'], prompt: GUIDED_FLOWS['add-crew-member'].prompt, keywords: 'crew member add modal' },
  { id: 'open-scene-sheet', label: 'Open a scene in Scene Sheet…', capability: 'view.open', tabs: ['schedule', 'breakdown'], prompt: GUIDED_FLOWS['open-scene-sheet'].prompt, keywords: 'scene sheet open edit' },
  { id: 'open-call-sheet', label: 'Open a call sheet…', capability: 'view.open', tabs: ['production', 'schedule'], prompt: GUIDED_FLOWS['open-call-sheet'].prompt, keywords: 'call sheet open day' },
  { id: 'find-unused', label: 'Find unused elements', capability: 'prepare.cleanup', tabs: ['breakdown', 'budget'], prompt: 'Find unused elements', keywords: 'unused cleanup elements' },
  { id: 'find-duplicates', label: 'Find duplicate elements', capability: 'prepare.cleanup', tabs: ['breakdown'], prompt: 'Find duplicate elements', keywords: 'duplicate cleanup elements' },
];

/** Palette entries for the current scope/tab (availability from the one capability registry). */
export function actionTemplatesFor(
  activeTab: string,
  available: (capability: string) => boolean,
): VioletActionTemplate[] {
  return VIOLET_ACTION_TEMPLATES
    .filter(template => available(template.capability))
    .map(template => ({ template, rank: template.tabs?.includes(activeTab as AppTabId) ? 0 : template.tabs?.length ? 1 : -1 }))
    .filter(entry => entry.rank <= 1)
    .sort((a, b) => a.rank - b.rank)
    .map(entry => entry.template);
}

/** Find a template matching the active page for context-aware starters. */
export function templateById(id: string): VioletActionTemplate | undefined {
  return VIOLET_ACTION_TEMPLATES.find(template => template.id === id);
}

/** Format a day value (ISO date or free text) for guided questions. */
export function guidedDayLabel(value: string | undefined, project: Project | null): string {
  if (!value) return 'that day';
  if (project) {
    const day = snapshotSchedule(project).days.find(item => item.date === value);
    if (day) return dayHeading(day);
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatDateKey(value) : value;
}

export function guidedChoices(choices: { label: string; value: string }[] | undefined, nextId: (prefix: string) => string): VioletChoice[] | undefined {
  if (!choices?.length) return undefined;
  return choices.map(choice => ({ id: nextId('choice'), label: choice.label, value: choice.value }));
}

/** Wiki how-to articles that can offer one contextual “Do it” action. */
export const WIKI_ACTION_HINTS: Record<string, GuidedFlowId> = {
  'change-day-call-time': 'set-day-call',
  'schedule-scene-to-day': 'move-scene',
  'breakdown-element-links': 'link',
  'build-and-edit-call-sheet': 'call-sheet',
};
