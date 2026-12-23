/** Typed read queries for Violet's schema-backed language layer (RM-517–519).
 * Read-only by construction: nothing here can construct an edit request. */

export type DayAttr = 'call' | 'scenes' | 'crew' | 'cast' | 'roster' | 'location' | 'wrap' | 'hours' | 'conflicts' | 'budget' | 'date' | 'pages';

export type SceneAttr = 'location' | 'set' | 'pages' | 'cast' | 'props' | 'description' | 'day' | 'date' | 'call' | 'duration' | 'intExt' | 'dayNight' | 'type';

export type CastAttr = 'scenes' | 'days' | 'rate' | 'performer' | 'call';

export interface ReadFilter {
  intExt?: string;
  dayNight?: string;
  dayDate?: string;
  /** Authored date reference (day N/today/…) resolved by the executor. */
  dayRef?: string;
  element?: string;
  excludeElement?: string;
  missingLocation?: boolean;
  missingSet?: boolean;
  unplaced?: boolean;
  scheduled?: boolean;
}

export type VioletReadQuery =
  | { kind: 'daySummary'; dateRef: string }
  | { kind: 'dayAttr'; dateRef: string; attr: DayAttr }
  | { kind: 'turnaround'; fromRef: string; toRef?: string }
  | { kind: 'sceneRecord'; number: string; attr?: SceneAttr }
  | { kind: 'castRecord'; id: string; attr?: CastAttr; dateRef?: string }
  | { kind: 'elementRecord'; category: string; token: string; attr?: 'scenes' | 'days' | 'links' | 'info' }
  | { kind: 'roleLookup'; role: string; dateRef?: string }
  | { kind: 'departmentRoster'; department: string; dateRef?: string }
  | { kind: 'budgetSummary' }
  | { kind: 'dayElements'; dateRef: string; category: string }
  | { kind: 'categorySummary'; category: string }
  | { kind: 'count'; subject: string; category?: string; filter?: ReadFilter }
  | { kind: 'aggregate'; subject: string; op: 'sum' | 'min' | 'max' | 'avg'; field: string; filter?: ReadFilter }
  | { kind: 'ordinal'; subject: 'scene'; which: 'first' | 'last' | number; filter?: ReadFilter }
  | { kind: 'elementDayOrdinal'; element: string; which: 'first' | 'last' | number }
  | { kind: 'most'; subject: string; field: string; order: 'most' | 'fewest'; filter?: ReadFilter }
  | { kind: 'groupCount'; subject: 'scenes' | 'days'; element: string; groupBy: 'day' }
  | { kind: 'compareDays'; aRef: string; bRef: string }
  | { kind: 'compareEntities'; a: string; b: string; category?: string }
  | { kind: 'crewRecord'; token: string }
  | { kind: 'locationRecord'; token: string }
  | { kind: 'budgetLineRecord'; token: string }
  | { kind: 'budgetAccountRecord'; token: string }
  | { kind: 'budgetGlobalRecord'; symbol: string }
  | { kind: 'fieldRecord'; scopedId: string }
  | { kind: 'clarify'; message: string; choices?: string[] }
  | { kind: 'recovery'; message: string };
