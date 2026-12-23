/** Guarded plans for editable RM-505 draft forms.
 *
 * Every plan is rebuilt from live project state, exposes one Action and a
 * read-back predicate, and refuses duplicate/no-op/stale targets. The plan
 * builders live here (rather than growing plans.ts) and are re-exported
 * through buildPlan. */
import type { BudgetGlobal, CastMember, Project } from '../../types';
import type { Action } from '../../store/reducer';
import { elementMatchId, loadCategoryElements, nextBoardId } from '../elements';
import { toElementReference } from './references';
import { checkLinkDraft, findLinkEndpoint, linkDraftRequestFields } from './linkEndpoints';
import { isRedactedRate, validateRateFields } from './money';
import { dateFromKey, formatDateKey } from './dates';
import { activeBudgetVersion } from '../budget/model';
import { computeBudget } from '../budget/calc';
import { formatMoneyExact } from './calculate';
import { SYSTEM_GLOBAL_KEYS } from '../budget/formula';
import { dayHeading, findDay, governingDaybreak, snapshotSchedule } from './project';
import { setDayMaster } from '../dayLocations';
import type { PlanResult, VioletEditRequest, VioletPlan } from './plans';

function base(project: Project): string[] {
  return [`Project: ${project.title || 'Untitled'}`];
}

function dayDetails(project: Project, date: string): { snap: ReturnType<typeof snapshotSchedule>; day: ReturnType<typeof findDay>; governing: ReturnType<typeof governingDaybreak>; lines: string[] } {
  const snap = snapshotSchedule(project);
  const day = findDay(snap, date);
  if (!day) return { snap, day, governing: undefined, lines: [] };
  return {
    snap, day,
    governing: governingDaybreak(snap, day.sectionIndex),
    lines: [
      ...base(project),
      `Schedule version: ${snap.versionName}`,
      `Day: ${dayHeading(day)}`,
    ],
  };
}

function heldDay(project: Project, date: string, heldRowIds?: ReadonlySet<string>): string | null {
  if (!heldRowIds) return null;
  const snap = snapshotSchedule(project);
  const day = findDay(snap, date);
  if (!day) return null;
  const section = snap.sections[day.sectionIndex];
  const governing = governingDaybreak(snap, day.sectionIndex);
  if ((governing && heldRowIds.has(governing.id)) || section?.rows.some(row => heldRowIds.has(row.id))) {
    return 'Someone is dragging or editing this day right now. Try again once they finish.';
  }
  return null;
}

function planBookingTerms(
  request: Extract<VioletEditRequest, { kind: 'cast.bookingTerms' }>,
  project: Project,
): PlanResult {
  const member = (project.castMembers || []).find(item => String(item.id) === String(request.castId));
  if (!member) return { ok: false, message: 'That cast member is no longer in the cast roster.' };
  const rate = request.rate.trim();
  const per = request.per.trim();
  if (rate.length > 80) return { ok: false, message: 'Keep the rate under 80 characters.' };
  if (per.length > 40) return { ok: false, message: 'Keep the per field under 40 characters.' };
  const rateCheck = validateRateFields(rate, per);
  if ('message' in rateCheck) return { ok: false, message: rateCheck.message };
  if ((member.rate || '') === rate && (member.per || '') === per) {
    return { ok: false, message: 'Booking terms already match the recorded values.' };
  }
  const label = `${member.id}. ${member.name || 'Cast'}`;
  const redacted = isRedactedRate(member.rate, member.per);
  const { rateCents: _oldRateCents, rateUnit: _oldRateUnit, ...memberWithoutStructured } = member;
  const action: Action = {
    type: 'UPDATE_CAST_MEMBER',
    // Booking edits replace the free-text terms; clear any stale structured
    // rate basis so answers cannot keep reading the old numeric rate.
    payload: { ...memberWithoutStructured, rateCents: undefined, rateUnit: undefined, rate: rate || undefined, per: per || undefined } as CastMember,
  };
  const details = [
    ...base(project),
    `Cast: ${label}`,
    `Rate: ${redacted ? 'Redacted' : member.rate || 'Unset'} → ${rate || 'Unset'}`,
    `Per: ${redacted ? 'Redacted' : member.per || 'Unset'} → ${per || 'Unset'}`,
    ...(member.rateCents != null || member.rateUnit ? ['Clears the stale structured numeric pay basis; the new booking terms are authoritative.'] : []),
    'Only the booking rate and per fields change; pay rates and daily reports stay separate.',
  ];
  return {
    ok: true,
    plan: {
      request: { ...request, rate, per },
      action,
      summary: `Update booking terms for ${label}?`,
      details,
      warnings: [],
      source: 'Breakdown › Element Manager › Cast booking',
      verify: after => {
        if (!after) return false;
        const updated = (after.castMembers || []).find(item => String(item.id) === String(request.castId));
        return !!updated && (updated.rate || '') === rate && (updated.per || '') === per
          && updated.rateCents == null && updated.rateUnit == null;
      },
    },
  };
}

function findElementRef(project: Project, category: string, key: string) {
  const elements = loadCategoryElements(project, category);
  const wanted = String(key);
  const match = elements.find(element => {
    const elementKey = elementMatchId(element, category);
    return category === 'cast'
      ? String(elementKey) === wanted
      : String(elementKey).toLowerCase() === wanted.toLowerCase();
  });
  return match ? toElementReference(project, category, match) : null;
}

function planLinkAdd(
  request: Extract<VioletEditRequest, { kind: 'link.add' }>,
  project: Project,
): PlanResult {
  const anchor = findLinkEndpoint(project, request.anchorKind, request.anchorCategory, request.anchorKey);
  if (!anchor) return { ok: false, message: 'The anchor is no longer in the project.' };
  const linked = findLinkEndpoint(project, request.linkedKind, request.linkedCategory, request.linkedKey);
  if (!linked) return { ok: false, message: 'The linked record is no longer in the project.' };
  const check = checkLinkDraft(project, anchor, linked);
  if ('message' in check) return { ok: false, message: check.message, details: check.details };
  const fields = linkDraftRequestFields(anchor, linked);
  const newLink = {
    id: request.id,
    anchorKind: fields.anchorKind,
    ...(fields.anchorCategory ? { anchorCategory: fields.anchorCategory } : {}),
    anchorValue: fields.anchorKey,
    linkedKind: fields.linkedKind,
    ...(fields.linkedCategory ? { linkedCategory: fields.linkedCategory } : {}),
    linkedValue: fields.linkedKey,
  };
  const existing = project.links || [];
  return {
    ok: true,
    plan: {
      request,
      action: { type: 'UPDATE_PROJECT', payload: { links: [...existing, newLink] } },
      summary: `Add link ${anchor.label} → ${linked.label}?`,
      details: [
        ...base(project),
        `Anchor: ${anchor.label}`,
        `Linked: ${linked.label}`,
        'Saving adds one link; scene fields stay unchanged until you apply it in the Link Manager.',
        ...(check.reversed ? ['Stored on the element side (crew/location associations attach to the element).'] : []),
      ],
      warnings: check.warnings,
      source: 'Breakdown › Element Manager › Link Manager',
      verify: after => {
        if (!after) return false;
        const links = after.links || [];
        if (links.length !== existing.length + 1) return false;
        const saved = links.find(link => link.id === request.id);
        return !!saved
          && saved.anchorKind === newLink.anchorKind && saved.anchorCategory === newLink.anchorCategory && saved.anchorValue === newLink.anchorValue
          && saved.linkedKind === newLink.linkedKind && saved.linkedCategory === newLink.linkedCategory && saved.linkedValue === newLink.linkedValue;
      },
    },
  };
}

function planRuleAdd(
  request: Extract<VioletEditRequest, { kind: 'rule.add' }>,
  project: Project,
): PlanResult {
  const member = (project.castMembers || []).find(item => String(item.id) === String(request.castId));
  if (!member) return { ok: false, message: 'That cast member is no longer in the cast roster.' };
  if (!dateFromKey(request.date)) return { ok: false, message: 'That availability date is not valid.' };
  const rules = project.rules || [];
  if (rules.some(rule => rule.id === request.id)) return { ok: false, message: 'That rule draft was already used. Start a fresh draft.' };
  const duplicate = rules.find(rule =>
    rule.type === 'DATE_RESTRICTION'
    && String(rule.castId) === String(request.castId)
    && (rule.dates || []).includes(request.date));
  if (duplicate) {
    return { ok: false, message: `${member.id}. ${member.name} already has an availability rule on ${formatDateKey(request.date)}.` };
  }
  const rule = {
    id: request.id,
    type: 'DATE_RESTRICTION' as const,
    castId: String(request.castId),
    dates: [request.date],
  };
  return {
    ok: true,
    plan: {
      request,
      action: { type: 'ADD_RULE', payload: rule },
      summary: `Add an availability rule for ${member.id}. ${member.name} on ${formatDateKey(request.date)}?`,
      details: [
        ...base(project),
        `Cast: ${member.id}. ${member.name}`,
        `Date: ${formatDateKey(request.date)}`,
        'Rule type: Date restriction / availability',
        'The rule is added once; the Rules editor still owns edits and deletion.',
      ],
      warnings: [],
      source: 'Rules › Availability',
      verify: after => {
        if (!after) return false;
        const next = (after.rules || []).find(item => item.id === request.id);
        return !!next && next.type === 'DATE_RESTRICTION'
          && String(next.castId) === String(request.castId)
          && next.dates.length === 1 && next.dates[0] === request.date
          && (after.rules || []).length === rules.length + 1;
      },
    },
  };
}

function planDayLocation(
  request: Extract<VioletEditRequest, { kind: 'day.setLocation' }>,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
): PlanResult {
  const { snap, day, governing, lines } = dayDetails(project, request.date);
  if (!snap.versionId) return { ok: false, message: 'This project has no schedule version.' };
  if (!day) return { ok: false, message: `No shoot day falls on ${formatDateKey(request.date)}.` };
  if (!governing) return { ok: false, message: `${dayHeading(day)} has no day separator to update.` };
  const held = heldDay(project, request.date, heldRowIds);
  if (held) return { ok: false, message: held };
  const location = (project.locations || []).find(loc => loc.id === request.locationId);
  if (!location) return { ok: false, message: 'That location is no longer in the Locations list.' };
  if (day.masterLocation?.id === location.id) {
    return { ok: false, message: `${location.name} is already the master location for this day.` };
  }
  const patch = setDayMaster(day.meta, location.id);
  const action: Action = {
    type: 'UPDATE_ROW',
    payload: {
      versionId: snap.versionId,
      rowId: governing.id,
      updates: { daybreakMeta: { ...governing.daybreakMeta, ...patch } },
    },
  };
  return {
    ok: true,
    plan: {
      request,
      action,
      summary: `Set the master location for ${dayHeading(day)} to ${location.name}?`,
      details: [
        ...lines,
        `Master location: ${day.masterLocation?.name || 'Unset'} → ${location.name}`,
        'The location is attached to the day and marked as master; other day properties stay unchanged.',
      ],
      warnings: [],
      source: `Production › Day Manager › ${dayHeading(day)}`,
      verify: after => {
        if (!after) return false;
        const nextSnap = snapshotSchedule(after);
        const nextDay = findDay(nextSnap, request.date);
        if (!nextDay || nextDay.masterLocation?.id !== location.id) return false;
        if (location.id && !(nextDay.meta.locationIds || []).includes(location.id)) return false;
        const nextGoverning = governingDaybreak(nextSnap, nextDay.sectionIndex);
        return nextGoverning?.daybreakMeta?.locationId === location.id;
      },
    },
  };
}

function planDayAnnouncement(
  request: Extract<VioletEditRequest, { kind: 'day.setAnnouncement' }>,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
): PlanResult {
  const { snap, day, governing, lines } = dayDetails(project, request.date);
  if (!snap.versionId) return { ok: false, message: 'This project has no schedule version.' };
  if (!day) return { ok: false, message: `No shoot day falls on ${formatDateKey(request.date)}.` };
  if (!governing) return { ok: false, message: `${dayHeading(day)} has no day separator to update.` };
  const held = heldDay(project, request.date, heldRowIds);
  if (held) return { ok: false, message: held };
  const text = request.text.trim();
  if (!text) return { ok: false, message: 'Say what the announcement should contain.' };
  if (text.length > 200) return { ok: false, message: 'Keep announcements under 200 characters.' };
  const before = day.meta.note || '';
  if (before === text) return { ok: false, message: 'That announcement already matches the day’s note.' };
  const action: Action = {
    type: 'UPDATE_ROW',
    payload: {
      versionId: snap.versionId,
      rowId: governing.id,
      updates: { daybreakMeta: { ...governing.daybreakMeta, note: text } },
    },
  };
  return {
    ok: true,
    plan: {
      request: { ...request, text },
      action,
      summary: `Update the day announcement for ${dayHeading(day)}?`,
      details: [
        ...lines,
        `Announcement: ${before || 'None'} → ${text}`,
        'Only the day note / announcement changes; breaks, rows and call times stay unchanged.',
      ],
      warnings: [],
      source: `Production › Day Manager › ${dayHeading(day)}`,
      verify: after => {
        if (!after) return false;
        const nextSnap = snapshotSchedule(after);
        const nextDay = findDay(nextSnap, request.date);
        if (!nextDay || (nextDay.meta.note || '') !== text) return false;
        const nextGoverning = governingDaybreak(nextSnap, nextDay.sectionIndex);
        return nextGoverning?.daybreakMeta?.note === text;
      },
    },
  };
}

function planCastCreate(
  request: Extract<VioletEditRequest, { kind: 'cast.create' }>,
  project: Project,
): PlanResult {
  const name = request.name.trim().toUpperCase();
  const rate = request.rate?.trim() || '';
  const per = request.per?.trim() || '';
  if (!name) return { ok: false, message: 'Give the new cast member a name.' };
  if (name.length > 80) return { ok: false, message: 'Keep cast names under 80 characters.' };
  if (rate.length > 80) return { ok: false, message: 'Keep the rate under 80 characters.' };
  if (per.length > 40) return { ok: false, message: 'Keep the per field under 40 characters.' };
  const rateCheck = validateRateFields(rate, per);
  if ('message' in rateCheck) return { ok: false, message: rateCheck.message };
  const existing = project.castMembers || [];
  if (existing.some(member => String(member.name || '').trim().toUpperCase() === name)) {
    return { ok: false, message: `A cast member named “${name}” already exists.` };
  }
  const usedIds = loadCategoryElements(project, 'cast').map(element => String(element.id));
  const id = nextBoardId(usedIds);
  const member: CastMember = {
    id, name,
    ...(rate ? { rate } : {}),
    ...(per ? { per } : {}),
  };
  return {
    ok: true,
    plan: {
      request: { ...request, name, rate, per },
      action: { type: 'ADD_CAST_MEMBER', payload: member },
      summary: `Create cast member ${id}. ${name}?`,
      details: [
        ...base(project),
        `Board ID: ${id}`,
        `Name: ${name}`,
        `Rate: ${rate || 'Unset'}`,
        `Per: ${per || 'Unset'}`,
        'Duplicate cast names were checked against the live roster. Nothing else changes.',
      ],
      warnings: [],
      source: 'Breakdown › Element Manager › Cast',
      verify: after => {
        if (!after) return false;
        const roster = after.castMembers || [];
        if (roster.length !== existing.length + 1) return false;
        const created = roster.filter(item => String(item.id) === id);
        if (created.length !== 1) return false;
        const item = created[0];
        return item.name === name && (item.rate || '') === rate && (item.per || '') === per;
      },
    },
  };
}

function planCrewAssignRole(
  request: Extract<VioletEditRequest, { kind: 'crew.assignRole' }>,
  project: Project,
): PlanResult {
  const crew = project.crew || {};
  const fromList = crew[request.fromRole] || [];
  const person = fromList.find(item => item.id === request.personId);
  if (!person) return { ok: false, message: 'That crew person is no longer in the source role.' };
  const roleExists = (project.crewRoles || []).some(role => role.key === request.toRole);
  if (!roleExists) return { ok: false, message: 'That crew role no longer exists.' };
  if (request.fromRole === request.toRole) return { ok: false, message: 'That crew person is already in that role.' };
  const fromLabel = (project.crewRoles || []).find(role => role.key === request.fromRole)?.label || request.fromRole;
  const toLabel = (project.crewRoles || []).find(role => role.key === request.toRole)?.label || request.toRole;
  const beforePerson = JSON.stringify(person);
  return {
    ok: true,
    plan: {
      request,
      action: {
        type: 'UPDATE_CREW_PERSON',
        payload: { role: request.fromRole, id: request.personId, updates: {}, toRole: request.toRole },
      },
      summary: `Move ${person.name} from ${fromLabel} to ${toLabel}?`,
      details: [
        ...base(project),
        `Crew person: ${person.name}`,
        `Role: ${fromLabel} → ${toLabel}`,
        'The person moves to the target role; contact and pay details are preserved.',
      ],
      warnings: [],
      source: `Production › Crew Manager › ${toLabel}`,
      verify: after => {
        if (!after) return false;
        const nextCrew = after.crew || {};
        const moved = (nextCrew[request.toRole] || []).find(item => item.id === request.personId);
        if (!moved) return false;
        if ((nextCrew[request.fromRole] || []).some(item => item.id === request.personId)) return false;
        return JSON.stringify(moved) === beforePerson;
      },
    },
  };
}

function planBudgetSetGlobal(
  request: Extract<VioletEditRequest, { kind: 'budget.setGlobal' }>,
  project: Project,
): PlanResult {
  if (!project.budget) return { ok: false, message: 'This project has no budget yet.' };
  const version = activeBudgetVersion(project.budget);
  if (!version) return { ok: false, message: 'This project has no active budget version.' };
  if (version.locked) {
    return { ok: false, message: `Budget version “${version.name}” is locked; unlock it in Budget before changing globals.` };
  }
  const symbol = request.symbol.trim().toUpperCase();
  if (!request.globalId || !symbol) return { ok: false, message: 'Name a budget global to change.' };
  if (SYSTEM_GLOBAL_KEYS.some(key => key.toUpperCase() === symbol)) {
    return { ok: false, message: `${symbol} is a system global derived from the schedule; it cannot be edited here.` };
  }
  if (!Number.isFinite(request.value)) return { ok: false, message: 'Give a finite number for the budget global.' };
  const globals = project.budget.globals || [];
  const target = globals.find(global => global.id === request.globalId && !global.system);
  if (!target) return { ok: false, message: 'That budget global no longer exists.' };
  if ((target.value ?? 0) === request.value && !target.formula) {
    return { ok: false, message: `${target.symbol} is already ${request.value}.` };
  }
  const nextGlobals: BudgetGlobal[] = globals.map(global =>
    global.id === target.id
      ? { ...global, value: request.value, formula: undefined }
      : global);
  const beforeModel = computeBudget(project);
  const changedProject: Project = {
    ...project,
    budget: { ...project.budget, globals: nextGlobals },
  };
  const afterModel = computeBudget(changedProject);
  const beforeNet = beforeModel ? formatMoneyExact(beforeModel.totals.netTotalCents, beforeModel.settings) : 'Unavailable';
  const afterNet = afterModel ? formatMoneyExact(afterModel.totals.netTotalCents, afterModel.settings) : 'Unavailable';
  return {
    ok: true,
    plan: {
      request: { ...request, symbol: target.symbol, value: request.value },
      action: { type: 'SET_BUDGET_LIBRARY', payload: { key: 'globals', value: nextGlobals } },
      summary: `Change budget global ${target.symbol} from ${formatNumberValue(target.value ?? 0)} to ${formatNumberValue(request.value)}?`,
      details: [
        ...base(project),
        `Budget version: ${version.name}`,
        `Global: ${target.symbol} = ${formatNumberValue(target.value ?? 0)} → ${formatNumberValue(request.value)}`,
        ...(target.formula ? [`Clears formula: ${target.formula}`] : []),
        `Net estimate: ${beforeNet} → ${afterNet}`,
        'Only the project global changes; schedule, lines and other globals stay unchanged.',
      ],
      warnings: afterModel?.totalsIncomplete ? ['Totals are incomplete because one or more budget formulas still have errors.'] : [],
      source: 'Budget › Library › Globals',
      verify: after => {
        if (!after?.budget) return false;
        const next = (after.budget.globals || []).find(global => global.id === target.id);
        if (!next || next.formula) return false;
        if ((next.value ?? 0) !== request.value) return false;
        const model = computeBudget(after);
        return !!model && model.globals[target.symbol.toUpperCase()] === request.value;
      },
    },
  };
}

function formatNumberValue(value: number): string {
  if (!Number.isFinite(value)) return String(value);
  return String(Math.round(value * 1e6) / 1e6);
}

export function buildDraftPlan(
  request: VioletEditRequest,
  project: Project,
  heldRowIds?: ReadonlySet<string>,
): PlanResult | null {
  switch (request.kind) {
    case 'cast.bookingTerms': return planBookingTerms(request, project);
    case 'link.add': return planLinkAdd(request, project);
    case 'rule.add': return planRuleAdd(request, project);
    case 'day.setLocation': return planDayLocation(request, project, heldRowIds);
    case 'day.setAnnouncement': return planDayAnnouncement(request, project, heldRowIds);
    case 'cast.create': return planCastCreate(request, project);
    case 'crew.assignRole': return planCrewAssignRole(request, project);
    case 'budget.setGlobal': return planBudgetSetGlobal(request, project);
    default: return null;
  }
}

export { planBookingTerms, planLinkAdd, planRuleAdd, planDayLocation, planDayAnnouncement, planCastCreate, planCrewAssignRole };
export type { VioletPlan };
