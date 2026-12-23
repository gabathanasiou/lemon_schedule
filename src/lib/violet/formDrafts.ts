/** Pure editable Violet draft forms (RM-505 repair).
 *
 * A form draft holds only authored field strings in memory. Inspecting a form
 * validates those fields against the live project and yields the guarded
 * edit request (or a handoff for editors that own unsafe work). No project
 * data is touched here and nothing is created while typing. */
import type { Project } from '../../types';
import { ELEMENT_CATEGORIES, getFieldItems } from '../categories';
import { nextBoardId, boardLabel } from '../elements';
import { generateUUID } from '../utils';
import { sceneLabel } from '../a11yLabels';
import { resolveCategoryWord, resolveElementReference, categoryLabel, type ElementReference } from './references';
import { canonicalLinkEndpoints, checkLinkDraft, linkDraftRequestFields, linkEndpointPhrase, resolveLinkEndpoint, type LinkEndpoint } from './linkEndpoints';
import { formatDateKey } from './dates';
import { isRedactedRate, validateRateFields } from './money';
import { dayHeading, findDay, snapshotSchedule } from './project';
import type { VioletEditRequest } from './plans';

export type FormDraftKind =
  | 'booking' | 'link' | 'rule' | 'dayLocation' | 'dayAnnouncement'
  | 'cast' | 'crewAssignment' | 'sceneElements';

export interface FormDraftState {
  kind: FormDraftKind;
  /** Fixed identifiers captured when the draft opens (cast id, link id, day date, labels). */
  context: Record<string, string>;
  /** Editable field strings keyed by column key. */
  values: Record<string, string>;
}

export interface FormDraftColumn {
  key: string;
  label: string;
  width: number;
  value: string;
  editable: boolean;
}

export interface FormDraftHandoff {
  label: string;
  /** Allow-listed editor target for navigate actions. */
  target?: string;
  sceneId?: string;
  dayDate?: string;
}

export interface FormDraftInspection {
  title: string;
  summary: string;
  columns: FormDraftColumn[];
  changes: { id: string; label: string; before: string; value: string }[];
  errors: Record<string, string>;
  warnings: string[];
  notes: string[];
  request?: VioletEditRequest;
  handoff?: FormDraftHandoff;
}

export type DraftDateResolver = (raw: string) => { date?: string; error?: string };

const MAX_TEXT = 200;
const MAX_RATE = 80;
const MAX_PER = 40;

export function splitTerms(terms?: string): { rate: string; per: string } {
  const raw = String(terms || '').trim();
  if (!raw) return { rate: '', per: '' };
  const match = /^(.*?)\s*\/\s*([A-Za-z]+)\s*$/.exec(raw);
  if (match && match[1].trim()) {
    return {
      rate: match[1].trim(),
      per: match[2].charAt(0).toUpperCase() + match[2].slice(1).toLowerCase(),
    };
  }
  const period = /^(.*?)\s+(?:(?:a|per)\s+)?(day|daily|days|week|weekly|hour|hourly|hrs?|flat|fitting|session)\s*$/i.exec(raw);
  if (period && period[1].trim()) {
    const word = period[2].toLowerCase();
    const label = word === 'daily' ? 'Day' : word === 'weekly' ? 'Week' : word === 'hourly' ? 'Hour'
      : word === 'days' ? 'Day' : word === 'hrs' || word === 'hr' ? 'Hour'
        : word === 'fitting' || word === 'session' ? 'Flat' : word.charAt(0).toUpperCase() + word.slice(1);
    return { rate: period[1].trim(), per: label };
  }
  return { rate: raw, per: '' };
}

export function castPhrase(ref: Pick<ElementReference, 'category' | 'key' | 'name'>): string {
  return ref.category === 'cast'
    ? `cast ${ref.key}`
    : `${ref.category} ${ref.name || ref.key}`;
}

export function editableFormKeys(kind: FormDraftKind): string[] {
  switch (kind) {
    case 'booking': return ['rate', 'per'];
    case 'link': return ['anchor', 'linked'];
    case 'rule': return ['cast', 'date'];
    case 'dayLocation': return ['location'];
    case 'dayAnnouncement': return ['text'];
    case 'cast': return ['name', 'rate', 'per'];
    case 'crewAssignment': return ['person', 'role'];
    case 'sceneElements': return ['scene', 'category', 'value'];
  }
}

function castMemberLabel(project: Project, id: string): string {
  const member = (project.castMembers || []).find(m => String(m.id) === String(id));
  if (!member) return `cast ${id}`;
  return boardLabel(member.id, member.name || '');
}

function locationRows(project: Project) {
  return project.locations || [];
}

function crewPersons(project: Project): { id: string; name: string; roleKey: string }[] {
  const out: { id: string; name: string; roleKey: string }[] = [];
  for (const [roleKey, people] of Object.entries(project.crew || {})) {
    for (const person of people || []) out.push({ id: person.id, name: person.name, roleKey });
  }
  return out;
}

function roleLabel(project: Project, key: string): string {
  return (project.crewRoles || []).find(r => r.key === key)?.label || key || 'Unassigned';
}

// ---- creators ---------------------------------------------------------------

export function startBookingDraft(project: Project, castId: string, proposedTerms?: string): FormDraftState | null {
  const member = (project.castMembers || []).find(m => String(m.id) === String(castId));
  if (!member) return null;
  const proposed = splitTerms(proposedTerms);
  const redacted = isRedactedRate(member.rate, member.per);
  const values = {
    rate: proposed.rate || (redacted ? '' : member.rate || ''),
    per: proposed.per || (redacted ? '' : member.per || ''),
  };
  return {
    kind: 'booking',
    context: { castId: String(member.id), castLabel: castMemberLabel(project, member.id) },
    values,
  };
}

export function startLinkDraft(anchor: LinkEndpoint, linked: LinkEndpoint): FormDraftState {
  return {
    kind: 'link',
    context: { id: generateUUID() },
    values: { anchor: linkEndpointPhrase(anchor), linked: linkEndpointPhrase(linked) },
  };
}

export function startRuleDraft(project: Project, castId: string, date?: string): FormDraftState | null {
  const member = (project.castMembers || []).find(m => String(m.id) === String(castId));
  if (!member) return null;
  return {
    kind: 'rule',
    context: { id: generateUUID() },
    values: { cast: `cast ${member.id}`, date: date || '' },
  };
}

export function startDayLocationDraft(project: Project, date: string, locationText: string): FormDraftState {
  const snap = snapshotSchedule(project);
  const day = findDay(snap, date);
  return {
    kind: 'dayLocation',
    context: { date, dayLabel: day ? dayHeading(day) : formatDateKey(date) },
    values: { location: locationText.trim() },
  };
}

export function startDayAnnouncementDraft(project: Project, date: string, text: string): FormDraftState {
  const snap = snapshotSchedule(project);
  const day = findDay(snap, date);
  return {
    kind: 'dayAnnouncement',
    context: { date, dayLabel: day ? dayHeading(day) : formatDateKey(date) },
    values: { text: text.trim() },
  };
}

export function startCastDraft(name: string, terms?: string): FormDraftState {
  const split = splitTerms(terms);
  return {
    kind: 'cast',
    context: {},
    values: { name: name.trim(), rate: split.rate, per: split.per },
  };
}

export function startCrewAssignmentDraft(project: Project, personText: string, roleText: string): FormDraftState {
  return {
    kind: 'crewAssignment',
    context: {},
    values: { person: personText.trim(), role: roleText.trim() },
  };
}

export function startSceneElementsDraft(
  project: Project,
  sceneText: string,
  categoryText: string,
  valueText: string,
): FormDraftState | null {
  const category = resolveCategoryWord(project, categoryText) || categoryText.trim();
  const scene = (project.scenes || []).find(scene => String(scene.sceneNumber ?? '').trim().toLowerCase() === sceneText.trim().toLowerCase());
  if (!category || !scene) return null;
  const current = String((scene as unknown as Record<string, unknown>)[category] ?? '');
  return {
    kind: 'sceneElements',
    context: { initial: current },
    values: { scene: sceneText.trim(), category, value: valueText.trim() },
  };
}

// ---- inspection -------------------------------------------------------------

function errorResult(
  base: Pick<FormDraftInspection, 'title' | 'summary' | 'columns' | 'changes' | 'warnings' | 'notes' | 'handoff'>,
  errors: Record<string, string>,
): FormDraftInspection {
  return { ...base, errors };
}

/** Validate fields against live project state; never mutates project or draft. */
export function inspectFormDraft(
  project: Project,
  state: FormDraftState,
  options: { resolveDate?: DraftDateResolver } = {},
): FormDraftInspection {
  switch (state.kind) {
    case 'booking': return inspectBooking(project, state);
    case 'link': return inspectLink(project, state);
    case 'rule': return inspectRule(project, state, options.resolveDate);
    case 'dayLocation': return inspectLocation(project, state);
    case 'dayAnnouncement': return inspectAnnouncement(project, state);
    case 'cast': return inspectCast(project, state);
    case 'crewAssignment': return inspectCrewAssignment(project, state);
    case 'sceneElements': return inspectSceneElements(project, state);
  }
}

function inspectBooking(project: Project, state: FormDraftState): FormDraftInspection {
  const member = (project.castMembers || []).find(m => String(m.id) === state.context.castId);
  const title = `Booking terms · ${member ? castMemberLabel(project, member.id) : state.context.castLabel || 'Cast'}`;
  const rate = String(state.values.rate ?? '').trim();
  const per = String(state.values.per ?? '').trim();
  const columns: FormDraftColumn[] = [
    { key: 'cast', label: 'Cast', width: 190, value: member ? castMemberLabel(project, member.id) : state.context.castLabel || '', editable: false },
    { key: 'rate', label: 'Rate', width: 150, value: rate, editable: true },
    { key: 'per', label: 'Per', width: 110, value: per || 'Unset', editable: true },
  ];
  const redacted = !!member && isRedactedRate(member.rate, member.per);
  const changes = member ? [
    { id: 'rate', label: 'Rate', before: redacted ? 'Redacted' : member.rate || 'Unset', value: rate || 'Unset' },
    { id: 'per', label: 'Per', before: redacted ? 'Redacted' : member.per || 'Unset', value: per || 'Unset' },
  ] : [];
  const base = {
    title,
    summary: `Booking terms draft for ${member ? castMemberLabel(project, member.id) : 'this cast member'}; nothing has been changed.`,
    columns, changes,
    warnings: ['Updates booking rate and per fields only; pay rates and daily reports are unchanged.'],
    notes: ['Edit the fields, then Review; nothing changes until Apply.'],
    ...(member ? { handoff: { label: 'Open Element Manager', target: 'element manager' } } : {}),
  };
  if (!member) return errorResult(base, { _form: 'That cast member is no longer in the cast roster.' });
  const errors: Record<string, string> = {};
  if (rate.length > MAX_RATE) errors.rate = `Keep the rate under ${MAX_RATE} characters.`;
  if (per.length > MAX_PER) errors.per = `Keep the per field under ${MAX_PER} characters.`;
  if (!errors.rate && !errors.per) {
    if (redacted && !rate && !per) {
      errors.rate = 'Current booking terms are redacted; enter replacement rate terms.';
    } else {
      const rateCheck = validateRateFields(rate, per);
      if ('message' in rateCheck) errors.rate = rateCheck.message;
    }
  }
  if (Object.keys(errors).length) return errorResult(base, errors);
  return {
    ...base,
    errors,
    request: { kind: 'cast.bookingTerms', castId: String(member.id), rate, per },
  };
}

function inspectLink(project: Project, state: FormDraftState): FormDraftInspection {
  const anchorRaw = String(state.values.anchor ?? '').trim();
  const linkedRaw = String(state.values.linked ?? '').trim();
  const columns: FormDraftColumn[] = [
    { key: 'anchor', label: 'Anchor', width: 200, value: anchorRaw, editable: true },
    { key: 'linked', label: 'Linked', width: 200, value: linkedRaw, editable: true },
  ];
  const resolveOne = (raw: string, key: 'anchor' | 'linked', errors: Record<string, string>): LinkEndpoint | null => {
    if (!raw) { errors[key] = 'Give an element, crew member, location or department.'; return null; }
    const res = resolveLinkEndpoint(project, raw);
    if (res.kind === 'resolved') return res.endpoint;
    if (res.kind === 'ambiguous') {
      errors[key] = `“${raw}” matches ${res.options.length} records: ${res.options.slice(0, 4).map(o => o.label).join(', ')}. Be more specific.`;
    } else if (res.kind === 'category') {
      errors[key] = `Which ${res.label} element? Name one: ${res.elements.slice(0, 4).map(o => o.label).join(', ')}.`;
    } else {
      errors[key] = res.message;
    }
    return null;
  };
  const errors: Record<string, string> = {};
  const anchor = resolveOne(anchorRaw, 'anchor', errors);
  const linked = resolveOne(linkedRaw, 'linked', errors);
  let warnings: string[] = [];
  let absolute: { anchor: LinkEndpoint; linked: LinkEndpoint; reversed: boolean } | null = null;
  if (anchor && linked) {
    const canonical = canonicalLinkEndpoints(project, anchor, linked);
    if ('message' in canonical) {
      errors.linked = canonical.message;
    } else {
      const check = checkLinkDraft(project, canonical.anchor, canonical.linked);
      if ('message' in check) {
        errors.linked = check.message;
      } else {
        absolute = canonical;
        warnings = [
          ...check.warnings.filter(warning => !/^Draft only:/i.test(warning)),
          ...(canonical.reversed ? ['Stored on the element side (crew/location associations attach to the element).'] : []),
          'Saving a link updates the project link list; scene propagation remains in the Link Manager.',
        ];
      }
    }
  }
  const changes = absolute ? [{
    id: 'link', label: 'Link', before: '—', value: `${absolute.anchor.label} → ${absolute.linked.label}`,
  }] : [];
  const base = {
    title: `Link draft${absolute ? ` · ${absolute.anchor.label} → ${absolute.linked.label}` : ''}`,
    summary: 'Link draft; nothing has been saved.',
    columns, changes, warnings,
    notes: ['Edit the anchor or linked element, crew member, location or department, then Review; nothing changes until Apply.'],
    handoff: { label: 'Open Element Manager', target: 'element manager' },
  };
  if (Object.keys(errors).length || !absolute) return errorResult(base, errors);
  return {
    ...base,
    errors,
    request: {
      kind: 'link.add',
      id: state.context.id,
      ...linkDraftRequestFields(absolute.anchor, absolute.linked),
    },
  };
}

function inspectRule(project: Project, state: FormDraftState, resolveDate?: DraftDateResolver): FormDraftInspection {
  const castRaw = String(state.values.cast ?? '').trim();
  const dateRaw = String(state.values.date ?? '').trim();
  const columns: FormDraftColumn[] = [
    { key: 'cast', label: 'Cast', width: 170, value: castRaw, editable: true },
    { key: 'date', label: 'Date', width: 140, value: dateRaw, editable: true },
  ];
  const errors: Record<string, string> = {};
  let cast: ElementReference | null = null;
  if (!castRaw) {
    errors.cast = 'Give a cast member, such as cast 1.';
  } else {
    const res = resolveElementReference(project, castRaw);
    if (res.kind === 'resolved' && res.ref.category === 'cast') cast = res.ref;
    else if (res.kind === 'resolved') errors.cast = `Availability rules target cast members; ${res.ref.label} is a ${res.ref.categoryLabel}.`;
    else if (res.kind === 'ambiguous') errors.cast = `“${castRaw}” matches ${res.options.length} elements; be more specific, such as cast 1.`;
    else errors.cast = res.message || `No cast member matches “${castRaw}”.`;
  }
  let date = '';
  if (!dateRaw) {
    errors.date = 'Give the date the rule applies to.';
  } else if (dateRaw && resolveDate) {
    const resolved = resolveDate(dateRaw);
    if (resolved.date) date = resolved.date;
    else errors.date = resolved.error || 'Which date should the availability rule use?';
  } else {
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(dateRaw);
    if (iso) date = dateRaw;
    else errors.date = 'Give a full date such as 2026-12-22.';
  }
  if (cast && date && !errors.date) {
    const duplicate = (project.rules || []).find(rule =>
      rule.type === 'DATE_RESTRICTION'
      && String(rule.castId) === String(cast!.key)
      && (rule.dates || []).includes(date));
    if (duplicate) errors.date = `${cast.label} already has an availability rule on ${formatDateKey(date)}.`;
  }
  const title = 'Availability rule draft';
  const changes = cast && date ? [{
    id: 'rule', label: 'Availability rule', before: '—',
    value: `${cast.label} · ${formatDateKey(date)} · Date restriction`,
  }] : [];
  const base = {
    title,
    summary: 'Availability rule draft; no rule has been created.',
    columns, changes, warnings: [],
    notes: ['Edit the cast or date, then Review; nothing changes until Apply.'],
    handoff: { label: 'Open Rules', target: 'rules' },
  };
  if (Object.keys(errors).length || !cast || !date) return errorResult(base, errors);
  return {
    ...base,
    errors,
    request: { kind: 'rule.add', id: state.context.id, castId: String(cast.key), date },
  };
}

function inspectLocation(project: Project, state: FormDraftState): FormDraftInspection {
  const snap = snapshotSchedule(project);
  const day = findDay(snap, state.context.date);
  const raw = String(state.values.location ?? '').trim();
  const columns: FormDraftColumn[] = [
    { key: 'day', label: 'Shoot day', width: 200, value: state.context.dayLabel, editable: false },
    { key: 'location', label: 'Location', width: 200, value: raw, editable: true },
  ];
  const errors: Record<string, string> = {};
  let location = locationRows(project).find(loc => loc.id === raw);
  if (!location && raw) {
    const matches = locationRows(project).filter(loc => loc.name.trim().toLowerCase() === raw.toLowerCase());
    if (matches.length === 1) location = matches[0];
    else if (matches.length > 1) errors.location = `More than one location is named “${raw}”; use the location ID or rename one.`;
  }
  if (!raw) errors.location = 'Give a location from the project Locations list.';
  else if (!location && !errors.location) {
    const names = locationRows(project).slice(0, 6).map(loc => loc.name).join(', ');
    errors.location = `No location named “${raw}” exists.${names ? ` Known locations: ${names}.` : ''}`;
  }
  const dayMaster = day?.masterLocation;
  const changes = location ? [{
    id: 'location', label: 'Master location', before: dayMaster?.name || 'Unset', value: location.name,
  }] : [];
  const base = {
    title: `Location draft · ${state.context.dayLabel}`,
    summary: `Location draft for ${state.context.dayLabel}; nothing has been changed.`,
    columns, changes, warnings: [],
    notes: ['Edit the location name, then Review; nothing changes until Apply.'],
    handoff: { label: 'Open Day Manager', dayDate: state.context.date },
  };
  if (!day) return errorResult(base, { _form: 'That shoot day is no longer in the active schedule.' });
  if (Object.keys(errors).length || !location) return errorResult(base, errors);
  return {
    ...base,
    errors,
    request: { kind: 'day.setLocation', date: state.context.date, locationId: location.id },
  };
}

function inspectAnnouncement(project: Project, state: FormDraftState): FormDraftInspection {
  const snap = snapshotSchedule(project);
  const day = findDay(snap, state.context.date);
  const text = String(state.values.text ?? '').trim();
  const before = day?.meta.note || '';
  const columns: FormDraftColumn[] = [
    { key: 'day', label: 'Shoot day', width: 200, value: state.context.dayLabel, editable: false },
    { key: 'text', label: 'Announcement', width: 260, value: text, editable: true },
  ];
  const errors: Record<string, string> = {};
  if (!text) errors.text = 'Say what the announcement should contain.';
  else if (text.length > MAX_TEXT) errors.text = `Keep announcements under ${MAX_TEXT} characters.`;
  const changes = [{
    id: 'announcement', label: 'Day note / announcement', before: before || 'None', value: text || 'Empty',
  }];
  const base = {
    title: `Announcement draft · ${state.context.dayLabel}`,
    summary: `Announcement draft for ${state.context.dayLabel}; nothing has been changed.`,
    columns, changes, warnings: [],
    notes: ['Edit the announcement, then Review; nothing changes until Apply.'],
    handoff: { label: 'Open Day Manager', dayDate: state.context.date },
  };
  if (!day) return errorResult(base, { _form: 'That shoot day is no longer in the active schedule.' });
  if (Object.keys(errors).length) return errorResult(base, errors);
  return {
    ...base,
    errors,
    request: { kind: 'day.setAnnouncement', date: state.context.date, text },
  };
}

function inspectCast(project: Project, state: FormDraftState): FormDraftInspection {
  const nameRaw = String(state.values.name ?? '').trim();
  const rate = String(state.values.rate ?? '').trim();
  const per = String(state.values.per ?? '').trim();
  const name = nameRaw.toUpperCase();
  const columns: FormDraftColumn[] = [
    { key: 'name', label: 'Cast name', width: 190, value: nameRaw, editable: true },
    { key: 'rate', label: 'Rate', width: 140, value: rate, editable: true },
    { key: 'per', label: 'Per', width: 100, value: per, editable: true },
  ];
  const errors: Record<string, string> = {};
  if (!name) errors.name = 'Give the new cast member a name.';
  else if (name.length > MAX_RATE) errors.name = `Keep cast names under ${MAX_RATE} characters.`;
  else if ((project.castMembers || []).some(m => String(m.name || '').trim().toUpperCase() === name)) {
    errors.name = `A cast member named “${name}” already exists.`;
  }
  if (rate.length > MAX_RATE) errors.rate = `Keep the rate under ${MAX_RATE} characters.`;
  if (per.length > MAX_PER) errors.per = `Keep the per field under ${MAX_PER} characters.`;
  if (!errors.rate && !errors.per) {
    const rateCheck = validateRateFields(rate, per);
    if ('message' in rateCheck) errors.rate = rateCheck.message;
  }
  const nextId = nextBoardId((project.castMembers || []).map(m => String(m.id)));
  const base = {
    title: `New cast member · ${nameRaw || 'unnamed'}`,
    summary: `Cast draft for ${nameRaw || 'a new cast member'}; nothing has been created.`,
    columns,
    changes: [
      { id: 'name', label: 'Cast name', before: '—', value: nameRaw || '—' },
      { id: 'boardId', label: 'Board ID', before: '—', value: nextId },
      { id: 'rate', label: 'Rate', before: '—', value: rate || 'Unset' },
      { id: 'per', label: 'Per', before: '—', value: per || 'Unset' },
    ],
    warnings: ['Creates one cast member only; scene references and links stay untouched.'],
    notes: ['Edit the fields, then Review; nothing changes until Apply.'],
    handoff: { label: 'Open Element Manager', target: 'element manager' },
  };
  if (Object.keys(errors).length) return errorResult(base, errors);
  return {
    ...base,
    errors,
    request: { kind: 'cast.create', name, rate, per },
  };
}

function inspectCrewAssignment(project: Project, state: FormDraftState): FormDraftInspection {
  const personRaw = String(state.values.person ?? '').trim();
  const roleRaw = String(state.values.role ?? '').trim();
  const columns: FormDraftColumn[] = [
    { key: 'person', label: 'Crew person', width: 190, value: personRaw, editable: true },
    { key: 'role', label: 'Role', width: 190, value: roleRaw, editable: true },
  ];
  const errors: Record<string, string> = {};
  const people = crewPersons(project);
  let person: { id: string; name: string; roleKey: string } | undefined;
  if (!personRaw) {
    errors.person = 'Name a crew person from the project roster.';
  } else {
    const byId = people.find(p => p.id === personRaw);
    const matches = byId ? [byId] : people.filter(p => p.name.trim().toLowerCase() === personRaw.toLowerCase());
    if (matches.length === 1) person = matches[0];
    else if (matches.length > 1) errors.person = `More than one crew person is named “${personRaw}”; use their crew id.`;
    else errors.person = `No crew person matches “${personRaw}”.`;
  }
  const roles = project.crewRoles || [];
  const role = !roleRaw
    ? undefined
    : roles.find(r => r.key.toLowerCase() === roleRaw.toLowerCase())
      || roles.find(r => r.label.trim().toLowerCase() === roleRaw.toLowerCase());
  if (!roleRaw) errors.role = 'Give a crew role.';
  else if (!role) errors.role = `No crew role matches “${roleRaw}”.`;
  if (person && role && person.roleKey === role.key) {
    errors.role = `${person.name} is already assigned as ${role.label}.`;
  }
  const fromLabel = person ? roleLabel(project, person.roleKey) : '—';
  const changes = person && role ? [{
    id: 'role', label: 'Role assignment', before: fromLabel, value: role.label,
  }] : [];
  const base = {
    title: `Role assignment draft${person && role ? ` · ${person.name} → ${role.label}` : ''}`,
    summary: 'Role assignment draft; nothing has been changed.',
    columns, changes, warnings: [],
    notes: ['Edit the person or role, then Review; nothing changes until Apply.'],
    handoff: { label: 'Open Crew Manager', target: 'crew' },
  };
  if (Object.keys(errors).length || !person || !role) return errorResult(base, errors);
  return {
    ...base,
    errors,
    request: {
      kind: 'crew.assignRole',
      personId: person.id,
      fromRole: person.roleKey,
      toRole: role.key,
    },
  };
}

function inspectSceneElements(project: Project, state: FormDraftState): FormDraftInspection {
  const sceneRaw = String(state.values.scene ?? '').trim();
  const categoryRaw = String(state.values.category ?? '').trim();
  const value = String(state.values.value ?? '').trim();
  const columns: FormDraftColumn[] = [
    { key: 'scene', label: 'Scene', width: 100, value: sceneRaw, editable: true },
    { key: 'category', label: 'Category', width: 150, value: categoryRaw, editable: true },
    { key: 'value', label: 'Elements', width: 240, value, editable: true },
  ];
  const errors: Record<string, string> = {};
  const matches = (project.scenes || []).filter(scene => String(scene.sceneNumber ?? '').trim().toLowerCase() === sceneRaw.toLowerCase());
  let scene = matches.length === 1 ? matches[0] : undefined;
  if (!sceneRaw) errors.scene = 'Give a scene number.';
  else if (matches.length === 0) errors.scene = `No scene is numbered ${sceneRaw}.`;
  else if (matches.length > 1) errors.scene = `More than one scene is numbered ${sceneRaw}; open Scene Sheet instead.`;
  let category = categoryRaw ? resolveCategoryWord(project, categoryRaw) : null;
  if (!categoryRaw) errors.category = 'Give an element category, such as props or wardrobe.';
  else if (!category) errors.category = `No element category matches “${categoryRaw}”.`;
  else if (category === 'cast') errors.category = 'Edit cast references in Scene Sheet; cast values use Board IDs.';
  else if (category === 'element') { errors.category = 'Give one specific category, such as props.'; category = null; }
  if (category && !ELEMENT_CATEGORIES.some(c => c.key === category) && !(project.customCategories || []).some(c => c.key === category)) {
    errors.category = `No element category matches “${categoryRaw}”.`;
    category = null;
  }
  if (!scene || !category) {
    return errorResult({
      title: 'Scene elements draft',
      summary: 'Scene elements draft; nothing has been changed.',
      columns, changes: [], warnings: [], notes: [], handoff: { label: 'Open Scene Sheet', target: 'breakdown' },
    }, errors);
  }
  const before = String((scene as unknown as Record<string, unknown>)[category] ?? '');
  const items = getFieldItems(category, value, project.customCategories);
  const catLabel = categoryLabel(project, category);
  const base = {
    title: `Scene elements draft · ${sceneLabel(scene)} · ${catLabel}`,
    summary: `Scene elements draft for ${sceneLabel(scene)}; values stay in this card for Scene Sheet.`,
    columns,
    changes: [{ id: 'elements', label: catLabel, before: before || 'None', value: value || 'Empty' }],
    warnings: ['Scene Sheet owns element edits and link propagation; this draft never writes project data.'],
    notes: ['Edit the fields, then use Open Scene Sheet — the values stay visible in this draft card.'],
    handoff: { label: 'Open Scene Sheet', sceneId: scene.id },
  };
  return {
    ...base,
    errors,
    handoff: { label: 'Open Scene Sheet', sceneId: scene.id },
    ...(items.length ? {} : {}),
  };
}
