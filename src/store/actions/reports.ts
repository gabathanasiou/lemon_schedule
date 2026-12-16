import { Project, ReportDesign, ReportTrashItem, CrewRole, CrewPerson, CrewTrashItem, ProductionInfo, ProjectLocation, LocationTrashItem, DayTypeDef } from '../../types';
import { generateUUID } from '../../lib/utils';
import { getDefaultReportDesign } from '../../lib/reportTemplates';
import { designPageSetup, normalizeReportPageSetup } from '../../lib/reportPage';
import { sanitizeReportBlocks } from '../../lib/reportSanitize';
import { isPaySettings } from '../../lib/payProfiles';
import type { Action, State } from '../reducer';
import { applyLocationUpdates } from './locationUpdates';
import { applyCrewPersonUpdates, type CrewPersonUpdatesPatch } from './crewUpdates';

export { normalizeLocationUpdateAction } from './locationUpdates';
export type { LocationNearbyPatch, LocationUpdatesPatch } from './locationUpdates';
export { applyCrewPersonUpdates } from './crewUpdates';
export type { CrewOvertimePatch, CrewPersonUpdatesPatch } from './crewUpdates';

export type ApplyChange = (p: Project) => State;

// ---- report designs ----------------------------------------------------------

/** Validate/normalise an untrusted reported-print binding; null clears it. */
function cleanReportedScope(raw: unknown): ReportDesign['reportedScope'] | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const out: NonNullable<ReportDesign['reportedScope']> = {};
  if (typeof src.reportId === 'string' && src.reportId.trim()) out.reportId = src.reportId.trim();
  if (typeof src.revision === 'number' && Number.isFinite(src.revision)) out.revision = src.revision;
  if (typeof src.from === 'string' && src.from.trim()) out.from = src.from.trim();
  if (typeof src.to === 'string' && src.to.trim()) out.to = src.to.trim();
  if (src.includeDrafts === true) out.includeDrafts = true;
  return Object.keys(out).length > 0 ? out : undefined;
}

function cloneReportedScope(scope: ReportDesign['reportedScope']): ReportDesign['reportedScope'] | undefined {
  return cleanReportedScope(scope);
}

export function caseAddReportDesign(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_REPORT_DESIGN') return state;
  const source = action.payload.cloneFromId
    ? state.present.reportDesigns?.find(d => d.id === action.payload.cloneFromId)
    : null;
  // Roadmap 274: sanitize-and-clone (replaces the bare JSON deep clone).
  const blocks = action.payload.blocks
    ? sanitizeReportBlocks(action.payload.blocks)
    : source
      ? sanitizeReportBlocks(source.blocks)
      : getDefaultReportDesign().blocks;
  const header = action.payload.header
    ? sanitizeReportBlocks(action.payload.header)
    : source?.header
      ? sanitizeReportBlocks(source.header)
      : [];
  const footer = action.payload.footer
    ? sanitizeReportBlocks(action.payload.footer)
    : source?.footer
      ? sanitizeReportBlocks(source.footer)
      : [];
  // Page geometry: an explicit payload wins, a clone carries the source's
  // geometry (a legacy source is normalised into a full setup), a brand-new
  // design stays legacy until the user changes something.
  const pageSetup = action.payload.pageSetup
    ? normalizeReportPageSetup(action.payload.pageSetup)
    : source
      ? designPageSetup(source)
      : undefined;
  const reportedScope = action.payload.reportedScope !== undefined
    ? cleanReportedScope(action.payload.reportedScope)
    : cloneReportedScope(source?.reportedScope);
  const newDesign: ReportDesign = {
    id: action.payload.id || generateUUID(),
    name: action.payload.name,
    createdAt: Date.now(),
    page: pageSetup?.orientation ?? action.payload.page ?? source?.page ?? 'portrait',
    ...(pageSetup ? { pageSetup } : {}),
    blocks,
    header,
    footer,
    headerSkipFirst: action.payload.headerSkipFirst ?? source?.headerSkipFirst,
    footerSkipFirst: action.payload.footerSkipFirst ?? source?.footerSkipFirst,
    ...(reportedScope ? { reportedScope } : {}),
  };
  return applyChange({
    ...state.present,
    reportDesigns: [...(state.present.reportDesigns || []), newDesign],
    activeReportId: newDesign.id,
  });
}

export function caseUpdateReportDesign(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_REPORT_DESIGN') return state;
  const { id, blocks, header, footer, headerSkipFirst, footerSkipFirst, reportedScope } = action.payload;
  return applyChange({
    ...state.present,
    reportDesigns: (state.present.reportDesigns || []).map(d => {
      if (d.id !== id) return d;
      const next: ReportDesign = {
        ...d,
        ...(blocks !== undefined ? { blocks: sanitizeReportBlocks(blocks) } : {}),
        ...(header !== undefined ? { header: sanitizeReportBlocks(header) } : {}),
        ...(footer !== undefined ? { footer: sanitizeReportBlocks(footer) } : {}),
        ...(headerSkipFirst !== undefined ? { headerSkipFirst } : {}),
        ...(footerSkipFirst !== undefined ? { footerSkipFirst } : {}),
      };
      if (reportedScope !== undefined) {
        const cleaned = cleanReportedScope(reportedScope);
        if (cleaned) next.reportedScope = cleaned;
        else delete next.reportedScope;
      }
      return next;
    }),
  });
}

/** ONE write path for page geometry. Stores the full setup and mirrors the
 *  legacy `page` field. Normalises on ingest. */
export function caseUpdateReportPageSetup(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_REPORT_PAGE_SETUP') return state;
  const pageSetup = normalizeReportPageSetup(action.payload.pageSetup);
  return applyChange({
    ...state.present,
    reportDesigns: (state.present.reportDesigns || []).map(d =>
      d.id === action.payload.id ? { ...d, pageSetup, page: pageSetup.orientation } : d
    ),
  });
}

/** API compatibility: swaps the current setup's orientation and delegates. */
export function caseUpdateReportPage(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_REPORT_PAGE') return state;
  const target = (state.present.reportDesigns || []).find(d => d.id === action.payload.id);
  if (!target) return state;
  return caseUpdateReportPageSetup(
    state,
    {
      type: 'UPDATE_REPORT_PAGE_SETUP',
      payload: {
        id: action.payload.id,
        pageSetup: { ...designPageSetup(target), orientation: action.payload.page },
      },
    },
    applyChange,
  );
}

export function caseRenameReportDesign(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RENAME_REPORT_DESIGN') return state;
  return applyChange({
    ...state.present,
    reportDesigns: (state.present.reportDesigns || []).map(d =>
      d.id === action.payload.id ? { ...d, name: action.payload.name } : d
    ),
  });
}

export function caseSetActiveReport(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_ACTIVE_REPORT') return state;
  return applyChange({
    ...state.present,
    activeReportId: action.payload,
  });
}

export function caseDeleteReportDesign(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_REPORT_DESIGN') return state;
  const target = (state.present.reportDesigns || []).find(d => d.id === action.payload);
  if (!target) return state;
  const remaining = (state.present.reportDesigns || []).filter(d => d.id !== action.payload);
  if (remaining.length === 0) return state;
  const newActiveId = state.present.activeReportId === action.payload
    ? remaining[0].id
    : state.present.activeReportId;
  const trashItem: ReportTrashItem = { design: target, deletedAt: Date.now() };
  return applyChange({
    ...state.present,
    reportDesigns: remaining,
    activeReportId: newActiveId,
    reportTrash: [...(state.present.reportTrash || []), trashItem],
  });
}

export function caseRestoreReportFromTrash(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RESTORE_REPORT_FROM_TRASH') return state;
  const item = (state.present.reportTrash || []).find(t => t.design.id === action.payload);
  if (!item) return state;
  return applyChange({
    ...state.present,
    reportDesigns: [...(state.present.reportDesigns || []), item.design],
    reportTrash: (state.present.reportTrash || []).filter(t => t.design.id !== action.payload),
  });
}

export function caseSetReportTextStyles(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_REPORT_TEXT_STYLES') return state;
  return applyChange({
    ...state.present,
    reportTextStyles: JSON.parse(JSON.stringify(action.payload)),
  });
}

// ---- production info ---------------------------------------------------------

/** Budget-owned productionInfo keys (overtime policies live in Budget →
 *  Library). A locked active budget version freezes these while leaving
 *  unrelated Production details (company, timezone, …) editable. */
export const BUDGET_PRODUCTION_INFO_KEYS = ['overtime', 'castOvertime'] as const;

export function caseSetProductionInfo(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_PRODUCTION_INFO') return state;
  const rawPayload = action.payload as Partial<ProductionInfo> | null | undefined;
  if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) return state;
  if (
    Object.prototype.hasOwnProperty.call(rawPayload, 'paySettings')
    && !isPaySettings((rawPayload as { paySettings?: unknown }).paySettings)
  ) {
    return state;
  }
  const budget = state.present.budget;
  const active = budget
    ? budget.versions.find(v => v.id === budget.activeVersionId) || budget.versions[0]
    : undefined;
  let payload = rawPayload;
  if (active?.locked && BUDGET_PRODUCTION_INFO_KEYS.some(key => key in payload)) {
    const rest: Partial<ProductionInfo> = { ...payload };
    for (const key of BUDGET_PRODUCTION_INFO_KEYS) delete rest[key];
    if (Object.keys(rest).length === 0) return state;
    payload = rest;
  }
  return applyChange({
    ...state.present,
    productionInfo: { ...(state.present.productionInfo || {}), ...payload },
  });
}

// ---- crew roles --------------------------------------------------------------

export function caseAddCrewRole(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_CREW_ROLE') return state;
  const existing = state.present.crewRoles || [];
  if (existing.some(r => r.key === action.payload.role.key)) return state;
  return applyChange({
    ...state.present,
    crewRoles: [...existing, action.payload.role],
  });
}

export function caseRenameCrewRole(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RENAME_CREW_ROLE') return state;
  return applyChange({
    ...state.present,
    crewRoles: (state.present.crewRoles || []).map(r =>
      r.key === action.payload.key ? { ...r, label: action.payload.label } : r
    ),
  });
}

export function caseSetCrewRoleCategories(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_CREW_ROLE_CATEGORIES') return state;
  return applyChange({
    ...state.present,
    crewRoles: (state.present.crewRoles || []).map(r =>
      r.key === action.payload.key ? { ...r, categories: action.payload.categories } : r
    ),
  });
}

export function caseDeleteCrewRole(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_CREW_ROLE') return state;
  const crew = { ...(state.present.crew || {}) };
  const trashItems: CrewTrashItem[] = (crew[action.payload] || []).map(person => ({
    person,
    role: action.payload,
    roleLabel: (state.present.crewRoles || []).find(r => r.key === action.payload)?.label || action.payload,
    deletedAt: Date.now(),
  }));
  delete crew[action.payload];
  return applyChange({
    ...state.present,
    crewRoles: (state.present.crewRoles || []).filter(r => r.key !== action.payload),
    crew,
    crewTrash: [...(state.present.crewTrash || []), ...trashItems],
  });
}

// ---- crew people -------------------------------------------------------------
// Crew person NAMES are normalized UPPERCASE here — the one write seam every
// entry path goes through (Crew Manager, Glide, Add Crew Member modal), mirror-
// ing cast names. Contact fields keep their case.

export function caseAddCrewPerson(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_CREW_PERSON') return state;
  const person = { ...action.payload.person, name: (action.payload.person.name || '').toUpperCase() };
  const crew = { ...(state.present.crew || {}) };
  crew[action.payload.role] = [...(crew[action.payload.role] || []), person];
  return applyChange({
    ...state.present,
    crew,
    crewOrder: [...(state.present.crewOrder || []), person.id],
  });
}

export function caseUpdateCrewPerson(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_CREW_PERSON') return state;
  const rawUpdates = action.payload.updates;
  const updates: CrewPersonUpdatesPatch = rawUpdates.name !== undefined
    ? { ...rawUpdates, name: (rawUpdates.name || '').toUpperCase() }
    : rawUpdates;
  const crew = { ...(state.present.crew || {}) };
  const list = crew[action.payload.role] || [];
  crew[action.payload.role] = list.map(p =>
    p.id === action.payload.id ? applyCrewPersonUpdates(p, updates) : p
  );
  if (action.payload.toRole && action.payload.toRole !== action.payload.role) {
    const person = (crew[action.payload.role] || []).find(p => p.id === action.payload.id);
    crew[action.payload.role] = (crew[action.payload.role] || []).filter(p => p.id !== action.payload.id);
    if (person) crew[action.payload.toRole] = [...(crew[action.payload.toRole] || []), person];
  }
  return applyChange({ ...state.present, crew });
}

export function caseDeleteCrewPerson(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_CREW_PERSON') return state;
  const crew = { ...(state.present.crew || {}) };
  const list = crew[action.payload.role] || [];
  const person = list.find(p => p.id === action.payload.id);
  crew[action.payload.role] = list.filter(p => p.id !== action.payload.id);
  const trashItems: CrewTrashItem[] = person
    ? [{
        person,
        role: action.payload.role,
        roleLabel: (state.present.crewRoles || []).find(r => r.key === action.payload.role)?.label || action.payload.role,
        deletedAt: Date.now(),
      }]
    : [];
  return applyChange({
    ...state.present,
    crew,
    crewOrder: (state.present.crewOrder || []).filter(id => id !== action.payload.id),
    crewTrash: [...(state.present.crewTrash || []), ...trashItems],
  });
}

export function caseRestoreCrewPersonFromTrash(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RESTORE_CREW_PERSON_FROM_TRASH') return state;
  const item = (state.present.crewTrash || []).find(t => t.person.id === action.payload);
  if (!item) return state;
  const crewRoles = [...(state.present.crewRoles || [])];
  if (!crewRoles.some(r => r.key === item.role)) {
    crewRoles.push({ key: item.role, label: item.roleLabel });
  }
  const crew = { ...(state.present.crew || {}) };
  crew[item.role] = [...(crew[item.role] || []), item.person];
  return applyChange({
    ...state.present,
    crewRoles,
    crew,
    crewOrder: [...(state.present.crewOrder || []), item.person.id],
    crewTrash: (state.present.crewTrash || []).filter(t => t.person.id !== action.payload),
  });
}

export function caseSortCrewBy(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SORT_CREW_BY') return state;
  const { key, direction } = action.payload;
  const cmp = (aVal: string, bVal: string) => {
    if (aVal === '' && bVal === '') return 0;
    if (aVal === '') return 1;
    if (bVal === '') return -1;
    return String(aVal).localeCompare(String(bVal), undefined, { numeric: true, sensitivity: 'base' });
  };
  if (key === 'role') {
    const crewRoles = [...(state.present.crewRoles || [])].sort((a, b) => {
      const c = cmp(a.label, b.label);
      return direction === 'asc' ? c : -c;
    });
    const crew = state.present.crew || {};
    return applyChange({
      ...state.present,
      crewRoles,
      crewOrder: crewRoles.flatMap(r => (crew[r.key] || []).map(p => p.id)),
    });
  }
  const crew: Record<string, CrewPerson[]> = {};
  for (const [roleKey, list] of Object.entries(state.present.crew || {})) {
    crew[roleKey] = [...list].sort((a, b) => {
      const c = cmp((a as any)[key] || '', (b as any)[key] || '');
      return direction === 'asc' ? c : -c;
    });
  }
  return applyChange({
    ...state.present,
    crew,
    crewOrder: (state.present.crewRoles || []).flatMap(r => (crew[r.key] || []).map(p => p.id)),
  });
}

export function caseReorderCrewPerson(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'REORDER_CREW_PERSON') return state;
  const crew = { ...(state.present.crew || {}) };
  const list = [...(crew[action.payload.role] || [])];
  const idx = list.findIndex(p => p.id === action.payload.id);
  const target = idx + action.payload.dir;
  if (idx < 0 || target < 0 || target >= list.length) return state;
  const [p] = list.splice(idx, 1);
  list.splice(target, 0, p);
  crew[action.payload.role] = list;
  const crewOrder = [...(state.present.crewOrder || [])];
  const oi = crewOrder.indexOf(action.payload.id);
  const ot = oi + action.payload.dir;
  if (oi >= 0 && ot >= 0 && ot < crewOrder.length) {
    const [m] = crewOrder.splice(oi, 1);
    crewOrder.splice(ot, 0, m);
  }
  return applyChange({ ...state.present, crew, crewOrder });
}

// ---- location types ----------------------------------------------------------

export function caseAddLocationType(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_LOCATION_TYPE') return state;
  const existing = state.present.locationTypes || [];
  if (existing.some(t => t.key === action.payload.type.key)) return state;
  return applyChange({
    ...state.present,
    locationTypes: [...existing, action.payload.type],
  });
}

export function caseRenameLocationType(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RENAME_LOCATION_TYPE') return state;
  return applyChange({
    ...state.present,
    locationTypes: (state.present.locationTypes || []).map(t =>
      t.key === action.payload.key ? { ...t, label: action.payload.label } : t
    ),
  });
}

export function caseDeleteLocationType(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_LOCATION_TYPE') return state;
  const locations = state.present.locations || [];
  const type = (state.present.locationTypes || []).find(t => t.key === action.payload);
  const trashItems: LocationTrashItem[] = locations
    .filter(l => l.type === action.payload)
    .map(location => ({ location, deletedAt: Date.now(), typeLabel: type?.label }));
  return applyChange({
    ...state.present,
    locationTypes: (state.present.locationTypes || []).filter(t => t.key !== action.payload),
    locations: locations.filter(l => l.type !== action.payload),
    locationsTrash: [...(state.present.locationsTrash || []), ...trashItems],
  });
}

// ---- locations ---------------------------------------------------------------

export function caseAddLocation(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'ADD_LOCATION') return state;
  return applyChange({
    ...state.present,
    locations: [...(state.present.locations || []), action.payload.location],
  });
}

export function caseUpdateLocation(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'UPDATE_LOCATION') return state;
  return applyChange({
    ...state.present,
    locations: (state.present.locations || []).map(l =>
      l.id === action.payload.id ? applyLocationUpdates(l, action.payload.updates) : l
    ),
  });
}

export function caseDeleteLocation(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'DELETE_LOCATION') return state;
  const locations = state.present.locations || [];
  const location = locations.find(l => l.id === action.payload);
  const typeLabel = (state.present.locationTypes || []).find(t => t.key === location?.type)?.label;
  return applyChange({
    ...state.present,
    locations: locations.filter(l => l.id !== action.payload),
    locationsTrash: location
      ? [...(state.present.locationsTrash || []), { location, deletedAt: Date.now(), typeLabel }]
      : state.present.locationsTrash || [],
  });
}

export function caseRestoreLocation(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'RESTORE_LOCATION') return state;
  const item = (state.present.locationsTrash || []).find(t => t.location.id === action.payload);
  if (!item) return state;
  const locationTypes = [...(state.present.locationTypes || [])];
  if (!locationTypes.some(t => t.key === item.location.type)) {
    locationTypes.push({ key: item.location.type, label: item.typeLabel || item.location.type });
  }
  return applyChange({
    ...state.present,
    locationTypes,
    locations: [...(state.present.locations || []), item.location],
    locationsTrash: (state.present.locationsTrash || []).filter(t => t.location.id !== action.payload),
  });
}

export function caseSortLocationsBy(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SORT_LOCATIONS_BY') return state;
  const { key, direction } = action.payload;
  const cmp = (aVal: string, bVal: string) => {
    if (aVal === '' && bVal === '') return 0;
    if (aVal === '') return 1;
    if (bVal === '') return -1;
    return String(aVal).localeCompare(String(bVal), undefined, { numeric: true, sensitivity: 'base' });
  };
  const types = state.present.locationTypes || [];
  const valueOf = (l: ProjectLocation): string => {
    if (key === 'type') return types.find(t => t.key === l.type)?.label || l.type;
    return String((l as any)[key] ?? '');
  };
  const locations = [...(state.present.locations || [])].sort((a, b) => {
    const c = cmp(valueOf(a), valueOf(b));
    return direction === 'asc' ? c : -c;
  });
  return applyChange({ ...state.present, locations });
}

// ---- day types ---------------------------------------------------------------

/** Whole-registry commit from the Day Breakdown manager. Also prunes any
 *  non-shoot status whose key no longer exists (deleting a type in use falls
 *  back to no status — same single rule for every calendar version). */
export function caseSetDayTypes(state: State, action: Action, applyChange: ApplyChange): State {
  if (action.type !== 'SET_DAY_TYPES') return state;
  const keys = new Set(action.payload.dayTypes.map(t => t.key));
  const calendarVersions = state.present.calendarVersions.map(v => {
    const nonShootDates = (v.nonShootDates || []).filter(n => !n.status || keys.has(n.status));
    if (nonShootDates.length === (v.nonShootDates?.length || 0)) return v;
    return { ...v, nonShootDates };
  });
  return applyChange({
    ...state.present,
    dayTypes: action.payload.dayTypes,
    calendarVersions,
  });
}
