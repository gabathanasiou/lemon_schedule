import type { CrewPerson, CrewRole, DayCrewSlot, DayMeta, Project } from '../types';
import { CREW_DEPARTMENTS, crewRoleGroup } from './crewCatalog';
import { isValidTimeExpression, resolveCallTimeExpression, resolveCrewCall, resolveDepartmentCalls, type CallRefContext, type CallResolutionIssue, type ResolvedCallTimeExpression, type ResolvedDepartmentCall } from './callTimes';
import { generateUUID } from './ids';

/**
 * Item 146 — the ONE owner of per-day crew slots and the project crew template.
 *
 * A day's crew is a list of {@link DayCrewSlot}s grouped by department. A slot
 * is a role + an optional person + an optional call; the call travels with the
 * slot, so swapping the person keeps it. Days inherit the project template
 * (`crewTemplate.slots`), which itself derives from the roster (one slot per
 * role, first person) when unset — so a template always exists.
 *
 * Call chain: day call → department pre-call resolves against it = DEPT call →
 * slot override resolves against the dept call. `noCall` wins (blank box).
 * Nothing reads `daybreakMeta.crewSlots` / `crewTemplate.slots` raw — every
 * access goes through here.
 */

export const OTHER_DEPT = 'Other';

/** The department display order: catalog order, then custom departments (in
 *  role order), then "Other" last. */
export function departmentOrder(project: Project, extra: string[] = []): string[] {
  const out: string[] = CREW_DEPARTMENTS.map(d => d.name);
  const add = (name: string) => {
    if (name && name !== OTHER_DEPT && !out.includes(name)) out.push(name);
  };
  for (const role of project.crewRoles || []) add(crewRoleGroup(role));
  for (const name of extra) add(name);
  out.push(OTHER_DEPT);
  return out;
}

/** The department a role belongs to (catalog, the role's own group, else
 *  "Other"). */
export function departmentOfRole(project: Project, roleKey: string): string {
  const role = (project.crewRoles || []).find(r => r.key === roleKey);
  return role ? crewRoleGroup(role) : OTHER_DEPT;
}

/** Display label for a crew role key (the roster's own label; key fallback).
 *  ONE lookup for report fields, grids and the crew surfaces. */
export function roleLabelOf(project: Project, roleKey: string): string {
  return (project.crewRoles || []).find(r => r.key === roleKey)?.label || roleKey;
}

export interface CrewPersonRef {
  roleKey: string;
  person: CrewPerson;
}

/** Person id → { roleKey, person } for every roster member. */
export function crewPeopleById(project: Project): Map<string, CrewPersonRef> {
  const map = new Map<string, CrewPersonRef>();
  for (const role of project.crewRoles || []) {
    for (const person of project.crew?.[role.key] || []) map.set(person.id, { roleKey: role.key, person });
  }
  return map;
}

/** The people of one role, in roster order. */
export function peopleForRole(project: Project, roleKey: string): CrewPerson[] {
  return project.crew?.[roleKey] || [];
}

/** The roles in a department (the "Add role" choices). Duplicates are
 *  intentional — a role can hold several slots. */
export function rolesForDept(project: Project, dept: string): CrewRole[] {
  return (project.crewRoles || []).filter(r => crewRoleGroup(r) === dept);
}

/** The derived baseline: one slot per role that has people, first person. */
export function buildDefaultSlots(project: Project): DayCrewSlot[] {
  const out: DayCrewSlot[] = [];
  for (const role of project.crewRoles || []) {
    const people = peopleForRole(project, role.key);
    if (people.length === 0) continue;
    // DETERMINISTIC id: this list is derived on every call (the DayView groups
    // and the crew-table committer each derive it) — random ids made the two
    // derivations disagree, so slot edits matched nothing and no-op'd. The ids
    // are stored verbatim once the day is edited (then meta.crewSlots wins).
    out.push({ id: `default:${role.key}`, role: role.key, personId: people[0].id });
  }
  return out;
}

/** Slots materialized from a legacy person-id list (+ optional legacy calls). */
function slotsFromPersonIds(project: Project, ids: string[], crewCalls?: DayMeta['crewCalls']): DayCrewSlot[] {
  const byId = crewPeopleById(project);
  const callById = new Map((crewCalls || []).map(c => [c.personId, c.callTime]));
  const out: DayCrewSlot[] = [];
  const seen = new Set<string>();
  for (const pid of ids) {
    if (seen.has(pid)) continue; // duplicate person ids must not duplicate slot ids
    seen.add(pid);
    const entry = byId.get(pid);
    if (!entry) continue;
    const call = callById.get(pid);
    out.push({ id: `legacy:${pid}`, role: entry.roleKey, personId: pid, ...(call ? { callTime: call } : {}) });
  }
  return out;
}

/** Legacy `crewIds` / `crewCalls` → slots; undefined when the day carried no
 *  explicit crew (it then derives from the template/default). */
function legacySlots(project: Project, meta: DayMeta): DayCrewSlot[] | undefined {
  const explicit = meta.crewIds && meta.crewIds.length > 0 ? meta.crewIds : null;
  const calls = meta.crewCalls && meta.crewCalls.length > 0 ? meta.crewCalls : null;
  if (!explicit && !calls) return undefined;
  const ids = explicit ?? [...crewPeopleById(project).keys()];
  const slots = slotsFromPersonIds(project, ids, meta.crewCalls);
  return slots.length > 0 ? slots : undefined;
}

/** The project template's slots, or undefined when it should derive. Legacy
 *  `crewTemplate.crewIds` is honored until migrated. */
export function templateSlots(project: Project): DayCrewSlot[] | undefined {
  const template = project.crewTemplate;
  if (template?.slots && template.slots.length > 0) return template.slots;
  if (template?.crewIds && template.crewIds.length > 0) {
    const slots = slotsFromPersonIds(project, template.crewIds);
    return slots.length > 0 ? slots : undefined;
  }
  return undefined;
}

/** The day's effective slots: its own → legacy → the template → derived. */
export function slotsForDay(project: Project, meta: DayMeta): DayCrewSlot[] {
  if (meta.crewSlots) return meta.crewSlots;
  const legacy = legacySlots(project, meta);
  if (legacy) return legacy;
  return templateSlots(project) ?? buildDefaultSlots(project);
}

/** Departments excluded for the day (day override → template → none). */
export function excludedDeptsForDay(project: Project, meta: DayMeta): string[] {
  if (meta.excludedCrewDepts) return meta.excludedCrewDepts;
  return project.crewTemplate?.excludedCrewDepts ?? [];
}

/** The effective department pre-call expression (day override → template). */
export function deptPrecallExpr(project: Project, meta: DayMeta, dept: string): string {
  return meta.departmentPrecalls?.[dept] ?? project.crewTemplate?.departmentPrecalls?.[dept] ?? '';
}

/** Item 156: the day-wide default "Report to" location id (day override →
 *  template → ''). A department default overrides it; a slot's own value
 *  overrides both. */
export function reportToIdForDay(project: Project, meta: DayMeta): string {
  return meta.reportToId ?? project.crewTemplate?.reportToId ?? '';
}

/** Item 156: one department's effective "Report to" location id (day override
 *  → template → ''). Never read `departmentReportTo` raw — this is the merge. */
export function deptReportToId(project: Project, meta: DayMeta, dept: string): string {
  return meta.departmentReportTo?.[dept] ?? project.crewTemplate?.departmentReportTo?.[dept] ?? '';
}

/** Item 156: the resolved "Report to" location id for one slot: own value →
 *  department default → everyone default → ''. Mirrors the call-time chain. */
export function resolveSlotReportToId(slot: DayCrewSlot, deptId: string, dayId: string): string {
  return slot.reportToId || deptId || dayId || '';
}

/** The resolved call for one slot: noCall → blank; else the override anchored
 *  on the department call; else the department call itself. */
export function resolveSlotCall(slot: DayCrewSlot, precall: string, dayCall: string, context?: CallRefContext): string {
  if (slot.noCall) return '';
  return resolveCrewCall(slot.callTime, precall, dayCall, context);
}

export interface DayCrewGroup {
  dept: string;
  slots: DayCrewSlot[];
  excluded: boolean;
  /** Effective pre-call expression ('' = none). */
  precall: string;
  /** The department call, resolved against the day call. */
  deptCall: string;
  /** Nonzero day carry when the resolved department clock crossed midnight. */
  deptCallDayOffset?: number;
  /** Missing-source/cycle/expression failure for a live reference precall. */
  deptCallIssue?: CallResolutionIssue;
  /** Item 156: the department's effective default "Report to" location id
   *  ('' = none). */
  reportToId: string;
}

/**
 * Resolve a candidate department-pre-call edit against the whole department
 * graph (cycles/missing sources included) without writing it. Used by the
 * TimeField live preview and commit guard so an invalid draft can never
 * replace the last valid override.
 */
export function resolveDepartmentDraft(
  project: Project,
  meta: DayMeta,
  dayCall: string,
  dept: string,
  raw: string,
): ResolvedCallTimeExpression {
  const text = raw.trim();
  if (!text) return { status: 'empty' };
  if (!isValidTimeExpression(text)) {
    return {
      status: 'error',
      issue: {
        code: 'invalid-expression',
        message: 'Enter a time like 7:30, an offset like -30m, or a call reference.',
      },
    };
  }
  const nextDayPrecalls = { ...(meta.departmentPrecalls || {}) };
  nextDayPrecalls[dept] = text;
  const ctx = dayCallContext(project, { ...meta, departmentPrecalls: nextDayPrecalls }, dayCall, [dept]);
  const resolved = ctx.resolved[dept];
  if (!resolved) {
    return { status: 'error', issue: { code: 'missing-source', message: `Call reference source “${dept}” was not found.` } };
  }
  if (resolved.issue) return { status: 'error', issue: resolved.issue };
  if (!resolved.time) return { status: 'error', issue: { code: 'missing-source', message: `The day call for ${dept} is missing.` } };
  return { status: 'clock', time: resolved.time, ...(resolved.dayOffset ? { dayOffset: resolved.dayOffset } : {}) };
}

/** Neutral placeholder used only to validate template pre-call graphs when no
 *  shoot day exists. It is never stored, displayed or sent to a day. */
const TEMPLATE_VALIDATION_DAY_CALL = '12:00';

/**
 * Validate one project-template department pre-call candidate against the
 * whole candidate template graph. Templates have no shoot date, so references
 * resolve against a neutral placeholder clock for structural validation only
 * (cycles, missing departments, two clocks, bad syntax); no concrete time is
 * returned or previewed. Leaves the last valid stored value untouched on error.
 */
export function validateTemplateDepartmentDraft(
  project: Project,
  templatePrecalls: Readonly<Record<string, string | undefined>>,
  dept: string,
  raw: string,
): ResolvedCallTimeExpression {
  const text = raw.trim();
  if (!text) return { status: 'empty' };
  if (!isValidTimeExpression(text)) {
    return {
      status: 'error',
      issue: {
        code: 'invalid-expression',
        message: 'Enter a time like 7:30, an offset like -30m, or a call reference.',
      },
    };
  }
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(templatePrecalls)) {
    const trimmed = value?.trim();
    if (trimmed) next[key] = trimmed;
  }
  next[dept] = text;
  const departments = departmentOrder(project, Object.keys(next));
  const resolved = resolveDepartmentCalls(next, TEMPLATE_VALIDATION_DAY_CALL, departments)[dept];
  if (!resolved) {
    return { status: 'error', issue: { code: 'missing-source', message: `Call reference source “${dept}” was not found.` } };
  }
  if (resolved.issue) return { status: 'error', issue: resolved.issue };
  if (!resolved.time) {
    return { status: 'error', issue: { code: 'missing-source', message: `The template pre-call for ${dept} has no valid source.` } };
  }
  // Structural validation passed. Deliberately omit the placeholder clock so
  // TimeField shows no fake time for a template that has no shoot day.
  return { status: 'clock' };
}

/**
 * Validate one project-template crew-slot call candidate structurally when no
 * shoot day exists (`dayCall=''`). Uses the neutral placeholder day call and
 * the candidate template pre-call graph for syntax/call-reference/cycle
 * checks, then returns `status:'clock'` with NO concrete time so no fake clock
 * is previewed or stored. Invalid drafts reject and leave the previous value.
 */
export function validateTemplateSlotCallDraft(
  project: Project,
  templatePrecalls: Readonly<Record<string, string | undefined>>,
  dept: string,
  raw: string,
  extraDepartments: readonly string[] = [],
): ResolvedCallTimeExpression {
  const text = raw.trim();
  if (!text) return { status: 'empty' };
  if (text === '-') return { status: 'empty' };
  if (!isValidTimeExpression(text)) {
    return {
      status: 'error',
      issue: {
        code: 'invalid-expression',
        message: 'Enter a time like 7:30, an offset like -30m, or a call reference.',
      },
    };
  }
  const precalls: Record<string, string> = {};
  for (const [key, value] of Object.entries(templatePrecalls || {})) {
    const trimmed = value?.trim();
    if (trimmed) precalls[key] = trimmed;
  }
  const departments = departmentOrder(project, [...Object.keys(precalls), ...extraDepartments]);
  const resolvedDept = resolveDepartmentCalls(precalls, TEMPLATE_VALIDATION_DAY_CALL, departments);
  const deptEntry = dept ? resolvedDept[dept] : undefined;
  if (deptEntry?.issue) {
    return { status: 'error', issue: deptEntry.issue };
  }
  const anchor = deptEntry?.time || TEMPLATE_VALIDATION_DAY_CALL;
  const context: CallRefContext = {
    dayCall: TEMPLATE_VALIDATION_DAY_CALL,
    precalls,
    departments,
  };
  const resolved = resolveCallTimeExpression(text, { anchor, context });
  if (resolved.status === 'error') return resolved;
  if (resolved.status === 'clock' && resolved.time) return { status: 'clock' };
  if (resolved.status === 'relative' || resolved.status === 'clock') {
    return resolved.status === 'relative'
      ? { status: 'error', issue: { code: 'missing-source', message: 'The call time has no valid source.' } }
      : { status: 'clock' };
  }
  return { status: 'error', issue: { code: 'missing-source', message: 'The call time has no valid source.' } };
}

export interface DayCallContext extends CallRefContext {
  departments: string[];
  precalls: Record<string, string>;
  resolved: Record<string, ResolvedDepartmentCall>;
}

/**
 * The ONE day-level call graph: known departments in display order, effective
 * precall expressions (day override → project template), and their resolved
 * clocks with cycle/missing-source issues. Every Day Manager surface (Crew
 * section, precalls grid, element Call Times, reports) builds its reference
 * resolution from this helper so the same override resolves identically.
 */
export function dayCallContext(
  project: Project,
  meta: DayMeta,
  dayCall: string,
  extraDepartments: readonly string[] = [],
): DayCallContext {
  const templatePrecalls = project.crewTemplate?.departmentPrecalls || {};
  const dayPrecalls = meta.departmentPrecalls || {};
  const departments = departmentOrder(project, [
    ...Object.keys(templatePrecalls),
    ...Object.keys(dayPrecalls),
    ...extraDepartments,
  ]);
  const precalls: Record<string, string> = {};
  for (const dept of departments) {
    const value = meta.departmentPrecalls && Object.prototype.hasOwnProperty.call(dayPrecalls, dept)
      ? dayPrecalls[dept] ?? ''
      : templatePrecalls[dept] ?? '';
    precalls[dept] = value;
  }
  const resolved = resolveDepartmentCalls(precalls, dayCall, departments);
  return { dayCall, precalls, departments, resolved };
}

/** Groups a slot list into department blocks in display order. Slots inside a
 *  department follow the project role order (stable for ties). */
export function groupSlotsByDept(
  project: Project,
  meta: DayMeta,
  slots: DayCrewSlot[],
  dayCall: string,
): DayCrewGroup[] {
  const excluded = new Set(excludedDeptsForDay(project, meta));
  const byDept = new Map<string, DayCrewSlot[]>();
  for (const slot of slots) {
    const dept = departmentOfRole(project, slot.role);
    const list = byDept.get(dept);
    if (list) list.push(slot);
    else byDept.set(dept, [slot]);
  }
  const roleIndex = new Map((project.crewRoles || []).map((r, i) => [r.key, i]));
  const order = departmentOrder(project, [...byDept.keys()]);
  const callCtx = dayCallContext(project, meta, dayCall, [...byDept.keys()]);
  const out: DayCrewGroup[] = [];
  for (const dept of order) {
    const deptSlots = byDept.get(dept);
    if (!deptSlots || deptSlots.length === 0) continue;
    const precall = deptPrecallExpr(project, meta, dept);
    const resolved = callCtx.resolved[dept];
    const legacyFallback = !resolved?.issue ? resolveCrewCall(null, precall, dayCall, callCtx) : '';
    out.push({
      dept,
      slots: [...deptSlots].sort((a, b) => (roleIndex.get(a.role) ?? 999) - (roleIndex.get(b.role) ?? 999)),
      excluded: excluded.has(dept),
      precall,
      deptCall: resolved?.time || legacyFallback,
      ...(resolved?.dayOffset ? { deptCallDayOffset: resolved.dayOffset } : {}),
      ...(resolved?.issue ? { deptCallIssue: resolved.issue } : {}),
      reportToId: deptReportToId(project, meta, dept),
    });
  }
  return out;
}

/** One department on a day — the canonical unit behind `departmentCallsOfDay`
 *  and the precalls grid/editor (item 159). */
export interface DayDepartmentInfo {
  dept: string;
  /** Effective pre-call expression (day override → template; '' = none). */
  precall: string;
  /** The department call, resolved against the day call (= the day call when
   *  no pre-call exists). */
  deptCall: string;
  excluded: boolean;
  /** Nonzero day carry when the resolved department clock crossed midnight. */
  deptCallDayOffset?: number;
  /** Missing-source/cycle/expression failure for a live reference precall. */
  deptCallIssue?: CallResolutionIssue;
}

/**
 * The day's departments in display order: every department in the effective
 * slot list plus any carrying a (day/template) pre-call, deduped. ONE pool for
 * the report collection and the precalls grid/editor — never re-derive the
 * department list or the pre-call merge.
 */
export function dayDepartments(project: Project, meta: DayMeta, dayCall: string): DayDepartmentInfo[] {
  const groups = groupSlotsByDept(project, meta, slotsForDay(project, meta), dayCall);
  const byDept = new Map<string, DayDepartmentInfo>(
    groups.map(g => [g.dept, {
      dept: g.dept,
      precall: g.precall,
      deptCall: g.deptCall,
      excluded: g.excluded,
      ...(g.deptCallDayOffset ? { deptCallDayOffset: g.deptCallDayOffset } : {}),
      ...(g.deptCallIssue ? { deptCallIssue: g.deptCallIssue } : {}),
    }]),
  );
  const templatePrecalls = project.crewTemplate?.departmentPrecalls || {};
  const dayPrecalls = meta.departmentPrecalls || {};
  const effectivePrecalls = { ...templatePrecalls, ...dayPrecalls };
  const callCtx = dayCallContext(project, meta, dayCall, [...Object.keys(effectivePrecalls), ...byDept.keys()]);
  const excluded = new Set(excludedDeptsForDay(project, meta));
  for (const dept of Object.keys(effectivePrecalls)) {
    if (byDept.has(dept)) continue;
    const precall = deptPrecallExpr(project, meta, dept);
    const resolved = callCtx.resolved[dept];
    const legacyFallback = !resolved?.issue ? resolveCrewCall(null, precall, dayCall, callCtx) : '';
    byDept.set(dept, {
      dept,
      precall,
      deptCall: resolved?.time || legacyFallback,
      excluded: excluded.has(dept),
      ...(resolved?.dayOffset ? { deptCallDayOffset: resolved.dayOffset } : {}),
      ...(resolved?.issue ? { deptCallIssue: resolved.issue } : {}),
    });
  }
  return departmentOrder(project, [...byDept.keys()]).flatMap(dept => {
    const d = byDept.get(dept);
    return d ? [d] : [];
  });
}

/** True when the day stores its own pre-call entry (including an explicit
 *  none, stored as `''` to clear an inherited template pre-call). */
export function hasDeptPrecallOverride(meta: DayMeta, dept: string): boolean {
  const day = meta.departmentPrecalls;
  return !!day && Object.prototype.hasOwnProperty.call(day, dept);
}

/** Day-patch for one department's pre-call. A non-blank value stores the day
 *  override; blank clears it — when the project template defines a pre-call
 *  for this department, blank stores an explicit none (`''`) so the day falls
 *  back to the normal call time instead of re-inheriting the template. One
 *  write path for the Day Manager Crew section and the precalls/crew grids. */
export function setDeptPrecall(
  meta: DayMeta,
  dept: string,
  expr: string,
  templatePrecalls?: Readonly<Record<string, string | undefined>>,
): Partial<DayMeta> {
  const next = { ...(meta.departmentPrecalls || {}) };
  const value = expr.trim();
  if (value) next[dept] = value;
  else if ((templatePrecalls?.[dept] ?? '').trim()) next[dept] = '';
  else delete next[dept];
  return { departmentPrecalls: Object.keys(next).length ? next : undefined };
}

/** Item 156: day-patch for one department's default "Report to" location id —
 *  '' clears the day override so the template default applies again (mirrors
 *  `setDeptPrecall`). */
export function setDeptReportTo(meta: DayMeta, dept: string, locationId: string): Partial<DayMeta> {
  const next = { ...(meta.departmentReportTo || {}) };
  if (locationId) next[dept] = locationId; else delete next[dept];
  return { departmentReportTo: Object.keys(next).length ? next : undefined };
}

/** Every department represented in the project (crew roles + template pre-call
 *  keys), in display order — the precalls block's per-block include picker. */
export function projectDepartments(project: Project): string[] {
  const present = new Set<string>();
  for (const role of project.crewRoles || []) present.add(crewRoleGroup(role));
  for (const dept of Object.keys(project.crewTemplate?.departmentPrecalls || {})) present.add(dept);
  return departmentOrder(project, [...present]).filter(dept => present.has(dept));
}

// ---- pure mutations (immutable; callers store via UPDATE_ROW / UPDATE_PROJECT) --

export function addSlot(slots: DayCrewSlot[], role: string, personId?: string): DayCrewSlot[] {
  return [...slots, { id: generateUUID(), role, ...(personId ? { personId } : {}) }];
}

export function removeSlot(slots: DayCrewSlot[], id: string): DayCrewSlot[] {
  return slots.filter(s => s.id !== id);
}

export function assignSlotPerson(slots: DayCrewSlot[], id: string, personId: string | undefined): DayCrewSlot[] {
  return slots.map(s => (s.id === id ? { ...s, personId: personId || undefined } : s));
}

/** Sets / clears a slot's call override. A non-blank value clears `noCall`. */
export function setSlotCall(slots: DayCrewSlot[], id: string, raw: string): DayCrewSlot[] {
  const value = raw.trim();
  return slots.map(s => {
    if (s.id !== id) return s;
    const next = { ...s };
    delete next.noCall;
    if (value) next.callTime = value;
    else delete next.callTime;
    return next;
  });
}

/** Marks a slot explicitly call-less (clears any stored override). */
export function setSlotNoCall(slots: DayCrewSlot[], id: string, noCall: boolean): DayCrewSlot[] {
  return slots.map(s => {
    if (s.id !== id) return s;
    const next = { ...s };
    delete next.callTime;
    if (noCall) next.noCall = true;
    else delete next.noCall;
    return next;
  });
}

/** Item 156: sets / clears a slot's own "Report to" location id (blank falls
 *  back to the department, then the everyone default). */
export function setSlotReportToId(slots: DayCrewSlot[], id: string, locationId: string): DayCrewSlot[] {
  return slots.map(s => {
    if (s.id !== id) return s;
    const next = { ...s };
    if (locationId) next.reportToId = locationId;
    else delete next.reportToId;
    return next;
  });
}
