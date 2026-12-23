export type VioletIntent =
  | 'help.search'
  | 'calculate'
  | 'convert'
  | 'budget.percent'
  | 'budget.total'
  | 'budget.left'
  | 'schedule.shootDays'
  | 'day.call'
  | 'day.crew'
  | 'day.setCall'
  | 'scene.move'
  | 'navigate'
  | 'brief.day'
  | 'brief.conflicts'
  | 'query.scenes'
  | 'query.entityScenes'
  | 'query.entityDays'
  | 'query.sceneCount'
  | 'query.compareScenes'
  | 'query.entityDayCount'
  | 'query.daySceneCounts'
  | 'query.rankElements'
  | 'query.entityInfo'
  | 'query.sceneCast'
  | 'query.links'
  | 'query.removalImpact'
  | 'query.sharedScenes'
  | 'query.selected'
  | 'query.dayScenes'
  | 'query.locationRevisits'
  | 'query.departmentCrew'
  | 'query.brokenLinks'
  | 'explain.elementCall'
  | 'explain.dayTiming'
  | 'explain.longestDays'
  | 'explain.earliestCall'
  | 'explain.precalls'
  | 'explain.overrides'
  | 'explain.turnaround'
  | 'explain.companyMove'
  | 'explain.crewCalls'
  | 'explain.crewWorkload'
  | 'explain.emptyDays'
  | 'rates.above'
  | 'rates.rank'
  | 'rates.missing'
  | 'budget.dependencies'
  | 'budget.formulaIssues'
  | 'budget.staleQuantities'
  | 'compare.days'
  | 'compare.scheduleVersions'
  | 'compare.budgetVersions'
  | 'health.check'
  | 'workspace.selectScenes'
  | 'workspace.filterScenes'
  | 'workspace.clear'
  | 'workspace.openDay'
  | 'scene.moveSelected'
  | 'day.addNote'
  | 'day.addBreak'
  | 'scene.setDuration'
  | 'handoff.editor'
  | 'draft.crewRole'
  | 'draft.booking'
  | 'draft.linkReview'
  | 'draft.link'
  | 'draft.rule'
  | 'draft.dayLocation'
  | 'draft.announcement'
  | 'draft.cast'
  | 'draft.crewAssignment'
  | 'draft.sceneElements'
  | 'budget.draft'
  | 'report.callSheetChecklist'
  | 'report.departmentDraft'
  | 'simulate.moveScene'
  | 'simulate.moveSelected'
  | 'simulate.setCall'
  | 'simulate.budgetGlobal'
  | 'duplicate.schedule'
  | 'query.cleanup'
  | 'query.followup'
  | 'query.sceneTypes'
  | 'paging.next'
  | 'paging.previous'
  | 'capabilities'
  | 'query.crewRole'
  | 'query.castPerformer'
  | 'query.read'
  | 'workflow.recovery'
  | 'social.greeting'
  | 'social.thanks'
  | 'social.identity'
  | 'social.frustration'
  | 'cancel'
  | 'confirm'
  | 'deny'
  | 'hesitate'
  | 'unsupported';

export interface Interpretation {
  intent: VioletIntent;
  slots: Record<string, string>;
  /** Why an edit/request is unavailable, or the raw phrase for display. */
  reason?: string;
  /** Typed read query for terse/elliptical reads (read-only). */
  readQuery?: VioletReadQuery;
}

export interface VioletChoice {
  id: string;
  label: string;
  /** Value is consumed only by the pending question that issued it. */
  value: string;
}

export interface VioletResult {
  value: number;
  display: string;
}

export type VioletReplyKind = 'answer' | 'clarify' | 'preview' | 'outcome' | 'unavailable' | 'invalid';

import type { AppPlace } from '../appNav';
import type { VioletReadQuery } from './query/types';
import type { CardAction, VioletCard } from './cards';

/** Collapsible detail group under an answer (wiki steps / gotchas). */
export interface VioletSection {
  title: string;
  lines: string[];
}

export interface VioletReply {
  kind: VioletReplyKind;
  text: string;
  /** Working, substituted inputs or breakdown lines shown beneath the answer. */
  details?: string[];
  /** Collapsible detail groups (wiki steps, gotchas). */
  sections?: VioletSection[];
  /** Standalone action buttons (e.g. Open Budget). */
  actions?: CardAction[];
  /** Canonical source: Help section, project view/versions or formula. */
  source?: string;
  choices?: VioletChoice[];
  proposalId?: string;
  examples?: string[];
  result?: VioletResult;
  navigation?: { kind: 'internal'; place: AppPlace };
  /** Structured presentation derived from the same facts as `text`. */
  card?: VioletCard;
}

export interface VioletMessage {
  id: string;
  role: 'user' | 'violet';
  reply: VioletReply;
}

export interface VioletScope {
  /** Changes whenever pending context must be discarded. */
  key: string;
  projectId: string | null;
  projectTitle: string;
  scheduleVersionId: string;
  scheduleVersionName: string;
  calendarVersionId: string;
  calendarVersionName: string;
  activeTab: string;
  /** Active mini-tab (and sub-sub mode) for contextual starter prompts. */
  activeSubTab?: string;
  activeSubMode?: string;
  now: number;
  /** True when the session must not mutate the project. */
  readOnly: boolean;
  canEdit: boolean;
  shared: boolean;
}
