import { useEffect, useRef, useState } from 'react';
import type { Project, CrewPerson, CrewRole } from '../types';
import { generateUUID } from './utils';
import { crewRoleGroup, CREW_DEPARTMENT_NAMES } from './crewCatalog';
import { CrewLinksButton } from '../components/crew/CrewLinksButton';
import { MT_INPUT, useManagerTableSizes } from './managerTable';
import {
  PAY_RATE_UNIT_OPTIONS,
  crewPayPatch,
  crewPayRow,
  parsePayGuarantee,
  parsePayRate,
  parsePayRateUnit,
} from './crewPay';
import {
  computeManagerDiff,
  type ManagerRow,
  type ManagerShellConfig,
  type ManagerSavePlan,
} from './managerShell';

function buildCrewRows(project: Project, role: string): ManagerRow[] {
  return (project.crew?.[role] || []).map(p => ({
    key: p.id,
    id: p.id,
    name: p.name,
    phone: p.phone || '',
    email: p.email || '',
    // Phase 3 overtime pay basis (dollars/hours at the field, integer cents at the boundary).
    ...crewPayRow(p),
  }));
}

/** Per cell — fixed Hour / Day / Flat choices (never free text like "week"). */
function PerCell({ row, update, readOnly }: {
  row: ManagerRow;
  update: (field: string, value: string) => void;
  readOnly: boolean;
}) {
  const sizes = useManagerTableSizes();
  const parsed = parsePayRateUnit(row.rateUnit || '');
  const value = parsed.valid && parsed.value ? parsed.value : '';
  return (
    <select
      aria-label="Per"
      value={value}
      disabled={readOnly}
      onChange={e => update('rateUnit', e.target.value)}
      style={sizes.input}
      className={`${MT_INPUT} cursor-pointer disabled:cursor-not-allowed`}
    >
      <option value="">—</option>
      {PAY_RATE_UNIT_OPTIONS.map(option => (
        <option key={option.value} value={option.value}>{option.label}</option>
      ))}
    </select>
  );
}

const perField = (row: ManagerRow, update: (field: string, value: string) => void, readOnly: boolean) => (
  <PerCell row={row} update={update} readOnly={readOnly} />
);

/**
 * Draft-backed text editor for Rate/Guarantee. Text is local until blur;
 * an invalid draft reverts to the committed value (never left on screen as if
 * saved, and never dispatched). Valid drafts commit through the shared parser.
 */
function PayDraftCell({ field, label, row, update, readOnly }: {
  field: 'rate' | 'guarantee';
  label: string;
  row: ManagerRow;
  update: (field: string, value: string) => void;
  readOnly: boolean;
}) {
  const sizes = useManagerTableSizes();
  const committed = row[field] || '';
  const [draft, setDraft] = useState(committed);
  const focusedRef = useRef(false);
  useEffect(() => {
    if (!focusedRef.current) setDraft(committed);
  }, [committed]);
  const commitDraft = () => {
    focusedRef.current = false;
    const parsed = field === 'rate' ? parsePayRate(draft) : parsePayGuarantee(draft);
    if (!parsed.valid) {
      // Rejected input visibly reverts to the stored/committed value.
      setDraft(committed);
      return;
    }
    if (draft !== committed) update(field, draft);
    else setDraft(committed);
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={draft}
      placeholder={label}
      readOnly={readOnly}
      onFocus={() => { focusedRef.current = true; }}
      onChange={e => setDraft(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      onBlur={commitDraft}
      style={sizes.input}
      className={MT_INPUT}
    />
  );
}

const rateField = (row: ManagerRow, update: (field: string, value: string) => void, readOnly: boolean) => (
  <PayDraftCell field="rate" label="Rate" row={row} update={update} readOnly={readOnly} />
);

const guaranteeField = (row: ManagerRow, update: (field: string, value: string) => void, readOnly: boolean) => (
  <PayDraftCell field="guarantee" label="Guarantee" row={row} update={update} readOnly={readOnly} />
);

function slugifyRole(label: string): string {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '') || generateUUID().slice(0, 8);
}

function commitCrewPlan(dispatch: (action: any) => void, plan: ManagerSavePlan, role: string, project: Project) {
  for (const id of plan.removes) dispatch({ type: 'DELETE_CREW_PERSON', payload: { role, id } });
  for (const row of plan.adds) {
    dispatch({
      type: 'ADD_CREW_PERSON',
      payload: {
        role,
        person: {
          id: row.id || generateUUID(), name: row.name || '', phone: row.phone || '', email: row.email || '',
          ...crewPayPatch({ rate: row.rate, rateUnit: row.rateUnit, guarantee: row.guarantee }, { clears: false }),
        },
      },
    });
  }
  for (const u of plan.updates) {
    const { rate, rateUnit, guarantee, ...rest } = u.updates as Record<string, string>;
    const updates = { ...rest, ...crewPayPatch({ rate, rateUnit, guarantee }) } as unknown as Partial<CrewPerson>;
    // Invalid pay-only edits preserve the stored values and dispatch nothing.
    if (Object.keys(updates).length === 0) continue;
    dispatch({
      type: 'UPDATE_CREW_PERSON',
      payload: { role, id: u.id, updates },
    });
  }
}

export const crewManagerConfig: ManagerShellConfig = {
  title: 'Crew',
  nounSingular: 'member',
  nounPlural: 'members',
  addNoun: 'Member',
  categorySingular: 'role',
  categoryPlural: 'roles',
  sidebarTitle: 'Roles',
  addScopeLabel: 'Add Role',
  renameScopeLabel: 'Rename Role',
  mergeTitle: 'Merge Members',
  mergeIntro: 'The following crew members now share a name within this role. Merging collapses each set into a single member and combines their contact details.',
  mergeSummary: 'contacts combined',
  fields: [
    { key: 'name', label: 'Name', width: 'min-w-44 max-w-56', uppercase: true },
    { key: 'phone', label: 'Phone', width: 'min-w-36' },
    { key: 'email', label: 'Email', width: 'min-w-[140px]' },
    { key: 'rate', label: 'Rate', width: 'min-w-20', render: rateField },
    { key: 'rateUnit', label: 'Per', width: 'min-w-16', render: perField },
    { key: 'guarantee', label: 'Guarantee', width: 'min-w-20', render: guaranteeField },
  ],
  mergeableFields: ['phone', 'email', 'rate', 'rateUnit', 'guarantee'],
  categories: project => project.crewRoles || [],
  categoryGroup: role => crewRoleGroup(role),
  categoryGroupOptions: CREW_DEPARTMENT_NAMES,
  addCategory(dispatch, label, categories, department) {
    const trimmed = label.trim();
    if (!trimmed) return null;
    const key = slugifyRole(trimmed);
    if (categories.some(r => r.key === key)) return null;
    const role: CrewRole = { key, label: trimmed };
    // "Other" (the fallback) isn't stored — missing department groups there.
    if (department && department !== 'Other') role.department = department;
    dispatch({ type: 'ADD_CREW_ROLE', payload: { role } });
    return key;
  },
  renameCategory(dispatch, key, label) {
    dispatch({ type: 'RENAME_CREW_ROLE', payload: { key, label } });
  },
  deleteCategoryConfirm(category, peopleCount) {
    return {
      title: `Delete "${category.label}"?`,
      message: peopleCount > 0
        ? `This role has ${peopleCount} person${peopleCount !== 1 ? 's' : ''}. Removing it also removes them from the crew.`
        : 'This role will be removed from the catalog.',
      suppressKey: 'lemon_schedule_dnwa_delete_crew_role',
    };
  },
  deleteCategory(dispatch, key) {
    dispatch({ type: 'DELETE_CREW_ROLE', payload: key });
  },
  loadRows: buildCrewRows,
  makeBlankRow: () => ({ key: String(Date.now()), id: '', name: '', phone: '', email: '', rate: '', rateUnit: '', guarantee: '' }),
  commitPlan: commitCrewPlan,
  sortModes: [
    { key: 'name', label: 'By Name', comparator: (a, b) => (a.name || a.id).toLowerCase().localeCompare((b.name || b.id).toLowerCase()) },
    { key: 'phone', label: 'By Phone', comparator: (a, b) => (a.phone || a.name).toLowerCase().localeCompare((b.phone || b.name).toLowerCase()) },
  ],
  renderHeaderActions: ({ readOnly }) => <CrewLinksButton readOnly={readOnly} />,
};

export { computeManagerDiff };
