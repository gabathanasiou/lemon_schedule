import React from 'react';
import type { Item } from '@glideapps/glide-data-grid';
import type { Project, CrewPerson } from '../types';
import { generateUUID } from './utils';
import { planGridPaste, type PasteColumn, type PasteRange } from './glidePaste';
import {
  buildCategoryPastePlan,
  type GlideRow,
  type GlideCategory,
  type GlidePastePlan,
  type GlideCsvImport,
  type GlideShellConfig,
} from './glideShell';
import { resolveRoleKey, parseCrewCSV, commitCrewImport, exportCrewCSV, type CrewCsvImportResult } from './crewGlide';
import { PAY_RATE_UNIT_OPTIONS, crewPayPatch, crewPayRow, isCrewPayField } from './crewPay';
import { resolveRoleCategories, crewRoleGroup } from './crewCatalog';
import { departmentOrder } from './dayCrew';
import { ELEMENT_CATEGORIES, getLabel } from './categories';
import { CrewLinksButton } from '../components/crew/CrewLinksButton';

/** Item 147 — every attachable element category (built-ins + customs) as the
 *  `Role Categories` column's multi-select options. Attach-only. */
function elementCategoryItems(project: Project): { id: string; name: string }[] {
  return [
    ...ELEMENT_CATEGORIES.map(c => {
      const label = getLabel(c.key, c.label, project.categoryLabels);
      return { id: label, name: label };
    }),
    ...(project.customCategories || []).map(c => ({ id: c.label, name: c.label })),
  ];
}

/** Flattens the crew store into generic glide rows in FLAT display order
 *  (`project.crewOrder` — insertion order by default, manual sorts rewrite it).
 *  Rows are NOT grouped by role: editing a role keeps the row in place, and a
 *  new member typed at the bottom stays at the bottom. */
function buildCrewRows(project: Project): GlideRow[] {
  const byId = new Map<string, { roleKey: string; person: CrewPerson }>();
  for (const r of project.crewRoles || []) {
    for (const p of project.crew?.[r.key] || []) byId.set(p.id, { roleKey: r.key, person: p });
  }
  const order = project.crewOrder && project.crewOrder.length > 0 ? project.crewOrder : [...byId.keys()];
  const roleByKey = new Map((project.crewRoles || []).map(r => [r.key, r]));
  const catLabel = new Map<string, string>([
    ...ELEMENT_CATEGORIES.map(c => [c.key, getLabel(c.key, c.label, project.categoryLabels)] as [string, string]),
    ...(project.customCategories || []).map(c => [c.key, c.label] as [string, string]),
  ]);
  const rows: GlideRow[] = [];
  for (const id of order) {
    const e = byId.get(id);
    if (!e) continue;
    const role = roleByKey.get(e.roleKey);
    const label = role?.label || e.roleKey;
    rows.push({
      key: e.person.id,
      categoryKey: e.roleKey,
      categoryLabel: label,
      role: label,
      categories: resolveRoleCategories(role || { key: e.roleKey, label }).map(k => catLabel.get(k) || k).join(', '),
      name: e.person.name,
      phone: e.person.phone || '',
      email: e.person.email || '',
      ...crewPayRow(e.person, { unitLabel: true }),
    });
  }
  return rows;
}

const crewCategories = (project: Project): GlideCategory[] => {
  const order = departmentOrder(project);
  return (project.crewRoles || [])
    .map(r => ({ key: r.key, label: r.label, group: crewRoleGroup(r) }))
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group));
};

/** Patches one crew person's field, or moves them to another role. */
function commitCrewEdit(dispatch: (action: any) => void, row: GlideRow, colKey: string, newVal: string, project: Project) {
  if (colKey === 'role') {
    const categories = crewCategories(project);
    const key = resolveRoleKey(newVal, categories);
    if (!key || key === row.categoryKey) return;
    if (!categories.some(c => c.key === key)) {
      dispatch({ type: 'BATCH_START' });
      dispatch({ type: 'ADD_CREW_ROLE', payload: { role: { key, label: newVal.trim() } } });
      dispatch({ type: 'UPDATE_CREW_PERSON', payload: { role: row.categoryKey, id: row.key, updates: {}, toRole: key } });
      dispatch({ type: 'BATCH_COMMIT' });
    } else {
      dispatch({ type: 'UPDATE_CREW_PERSON', payload: { role: row.categoryKey, id: row.key, updates: {}, toRole: key } });
    }
    return;
  }
  if (colKey === 'categories') {
    const byLabel = new Map<string, string>();
    for (const c of ELEMENT_CATEGORIES) byLabel.set(getLabel(c.key, c.label, project.categoryLabels).toLowerCase(), c.key);
    for (const c of project.customCategories || []) byLabel.set(c.label.toLowerCase(), c.key);
    const keys: string[] = [];
    for (const part of newVal.split(',').map(x => x.trim()).filter(Boolean)) {
      const key = byLabel.get(part.toLowerCase())
        || (ELEMENT_CATEGORIES.some(c => c.key === part) || (project.customCategories || []).some(c => c.key === part) ? part : null);
      if (key && !keys.includes(key)) keys.push(key);
    }
    dispatch({ type: 'SET_CREW_ROLE_CATEGORIES', payload: { key: row.categoryKey, categories: keys } });
    return;
  }
  if (isCrewPayField(colKey)) {
    const updates = crewPayPatch({ [colKey]: newVal });
    // Invalid pay text preserves the stored value (no dispatch at all).
    if (Object.keys(updates).length === 0) return;
    dispatch({
      type: 'UPDATE_CREW_PERSON',
      payload: { role: row.categoryKey, id: row.key, updates: updates as unknown as Partial<CrewPerson> },
    });
    return;
  }
  dispatch({ type: 'UPDATE_CREW_PERSON', payload: { role: row.categoryKey, id: row.key, updates: { [colKey]: newVal } } });
}

/** Creates a new crew person from the add-row cell; the active sidebar scope
 *  (fifth arg `categoryKey`) is the default role, falling back to the first role. */
export function createCrewFromAddRow(
  dispatch: (action: any) => void,
  colKey: string,
  val: string,
  project: Project,
  categoryKey?: string,
) {
  if (colKey === 'categories') return;
  const categories = crewCategories(project);
  let roleKey: string | null = null;
  let newRoleLabel = '';
  if (colKey === 'role') {
    roleKey = resolveRoleKey(val, categories);
    newRoleLabel = val.trim();
  } else {
    const scoped = categoryKey ? categories.find(c => c.key === categoryKey) : undefined;
    roleKey = scoped?.key || categories[0]?.key || null;
  }
  if (!roleKey) return;
  dispatch({ type: 'BATCH_START' });
  if (!categories.some(c => c.key === roleKey)) {
    dispatch({ type: 'ADD_CREW_ROLE', payload: { role: { key: roleKey, label: newRoleLabel || roleKey } } });
  }
  const pay = isCrewPayField(colKey)
    ? crewPayPatch({ [colKey]: val }, { clears: false })
    : {};
  dispatch({
    type: 'ADD_CREW_PERSON',
    payload: {
      role: roleKey,
      person: {
        id: generateUUID(),
        name: colKey === 'name' ? val : '',
        phone: colKey === 'phone' ? val : '',
        email: colKey === 'email' ? val : '',
        ...pay,
      },
    },
  });
  dispatch({ type: 'BATCH_COMMIT' });
}

function planCrewPaste(
  target: Item,
  values: readonly (readonly string[])[],
  rows: GlideRow[],
  columns: PasteColumn[],
  selection: PasteRange | null | undefined,
  project: Project,
): GlidePastePlan {
  const categories = crewCategories(project);
  return buildCategoryPastePlan(target, values, rows, columns, selection, raw => ({
    categoryKey: resolveRoleKey(raw.role || '', categories),
    categoryLabel: (raw.role || '').trim(),
    values: {
      name: (raw.name || '').trim(),
      phone: raw.phone || '',
      email: raw.email || '',
      rate: raw.rate || '',
      rateUnit: raw.rateUnit || '',
      guarantee: raw.guarantee || '',
    },
  }));
}

/** Commits a pasted plan in one batch: roles are created, new members added, cells patched. */
function commitCrewPaste(dispatch: (action: any) => void, plan: GlidePastePlan, rows: GlideRow[], project: Project) {
  if (plan.editRows.length === 0 && plan.newRows.length === 0) return;
  const categories = crewCategories(project);
  dispatch({ type: 'BATCH_START' });
  const newRoleKeys = new Set<string>();
  for (const nr of plan.newRows) {
    if (nr.categoryKey && !categories.some(c => c.key === nr.categoryKey) && !newRoleKeys.has(nr.categoryKey)) {
      newRoleKeys.add(nr.categoryKey);
      dispatch({ type: 'ADD_CREW_ROLE', payload: { role: { key: nr.categoryKey, label: nr.categoryLabel || nr.categoryKey } } });
    }
  }
  for (const nr of plan.newRows) {
    if (!nr.categoryKey) continue;
    const pay = crewPayPatch(
      { rate: nr.values.rate, rateUnit: nr.values.rateUnit, guarantee: nr.values.guarantee },
      { clears: false },
    );
    dispatch({
      type: 'ADD_CREW_PERSON',
      payload: {
        role: nr.categoryKey,
        person: { id: generateUUID(), name: nr.values.name, phone: nr.values.phone, email: nr.values.email, ...pay },
      },
    });
  }
  for (const e of plan.editRows) {
    const r = rows[e.row];
    if (r) commitCrewEdit(dispatch, r, e.colKey, e.val, project);
  }
  dispatch({ type: 'BATCH_COMMIT' });
}

function deleteCrewRow(dispatch: (action: any) => void, row: GlideRow) {
  dispatch({ type: 'DELETE_CREW_PERSON', payload: { role: row.categoryKey, id: row.key } });
}

export const crewGlideConfig: GlideShellConfig = {
  widthStorageKey: 'crew',
  presenceScope: 'crew-glide',
  configurableColumns: true,
  followPlace: { tab: 'production', sub: 'crew', mode: 'glide' },
  columnDefs: [
    { key: 'actions', label: '', width: 36 },
    // Contact-first order: Name · Role · Phone · Email, then role-level
    // settings, then the optional pay basis (hidden by default).
    { key: 'name', label: 'Name', width: 200, kind: 'text', uppercase: true, placeholder: 'Full name', group: 'Person', identity: true, priority: 1 },
    { key: 'role', label: 'Role', width: 160, kind: 'category', clearable: false, placeholder: 'Role', allowFreeText: false, group: 'Role', priority: 2 },
    { key: 'phone', label: 'Phone', width: 130, align: 'right', group: 'Contact', priority: 3 },
    { key: 'email', label: 'Email', width: 220, group: 'Contact', priority: 4 },
    {
      key: 'categories',
      label: 'Role Categories',
      width: 220,
      placeholder: 'Category, Category',
      multiValue: true,
      entityItems: elementCategoryItems,
      group: 'Role',
      defaultVisible: true,
      priority: 50,
      description: 'Element categories for this whole role — applies to everyone in this role.',
    },
    { key: 'rate', label: 'Rate', width: 110, align: 'right', placeholder: '0.00', group: 'Pay', defaultVisible: false, priority: 60, description: 'Pay rate in dollars (stored as integer cents).' },
    {
      key: 'rateUnit',
      label: 'Per',
      width: 90,
      placeholder: 'Hour, Day or Flat',
      // Single-select fixed picker (no comma list): Hour / Day / Flat replace
      // the value; clearable to blank via the picker's Clear.
      multiValue: false,
      entityItems: () => PAY_RATE_UNIT_OPTIONS.map(o => ({ id: o.label, name: o.label })),
      group: 'Pay',
      defaultVisible: false,
      priority: 61,
      description: 'Rate period: choose Hour, Day or Flat.',
    },
    { key: 'guarantee', label: 'Guarantee', width: 100, align: 'right', placeholder: 'Hours', group: 'Pay', defaultVisible: false, priority: 62, description: 'Guaranteed minimum paid hours.' },
  ],
  buildRows: buildCrewRows,
  categories: crewCategories,
  resolveCategoryKey: (text, categories) => resolveRoleKey(text, categories),
  commitEdit: commitCrewEdit,
  createFromAddRow: createCrewFromAddRow,
  planPaste: planCrewPaste,
  commitPaste: commitCrewPaste,
  deleteRow: deleteCrewRow,
  sortAction: (dispatch, key, direction) => dispatch({ type: 'SORT_CREW_BY', payload: { key, direction } }),
  async parseCSV(file, project) {
    const r = await parseCrewCSV(file, project.crewRoles || []);
    return { ...r, count: r.people.length, newCategories: r.newRoles };
  },
  commitImport(dispatch, result, project) {
    commitCrewImport(dispatch, result as unknown as CrewCsvImportResult, project.crewRoles || [], project.crew || {});
  },
  exportCSV: exportCrewCSV,
  labels: {
    infoTitle: 'Members',
    infoCounts(rows, project) {
      return [
        { label: 'Members', count: rows.length },
        { label: 'Roles', count: (project.crewRoles || []).length },
      ];
    },
    importTitle: 'Import Crew CSV',
    importNoun: 'crew members',
    importSummary: 'Members matching an existing role + name have their phone/email updated (non-empty values only); everyone else is added.',
    exportNoun: 'Crew',
    goToManager: row => `Go to Crew Manager → ${row.categoryLabel}`,
  },
  renderHeaderActions: ({ readOnly }) => React.createElement(CrewLinksButton, { readOnly }),
};
