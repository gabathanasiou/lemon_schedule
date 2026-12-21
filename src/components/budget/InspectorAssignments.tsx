import { Plus } from 'lucide-react';
import Button from '../Button';
import { InspectorSection } from '../inspector';
import { useInspectorRows } from './useBudgetLibraryRows';
import React from 'react';
import type { BudgetFringe, BudgetGroup, Project } from '../../types';
import { flatBudgetLines, type BudgetModel, type ComputedBudgetLine } from '../../lib/budget/calc';
import { formatMoney } from '../../lib/budget/format';
import { fringeAssignment } from '../../lib/budget/fringes';
import { planBudgetGroupToggle } from '../../lib/budget/groups';
import { commitBudgetFringeEdits, commitBudgetGroupEdits, isLibraryCommitError } from '../../lib/budget/libraryInputs';
import { BudgetLibraryTable, type LibraryRow } from './BudgetLibraryTable';

type Props = {
  model: BudgetModel;
  project?: Project;
  line?: ComputedBudgetLine;
  readOnly: boolean;
  onToggle?: (id: string, checked: boolean) => void;
  onEdit: (id: string) => void;
} & (
  | { kind: 'groups'; onSet: (groups: BudgetGroup[]) => void }
  | { kind: 'fringes'; onSet: (fringes: BudgetFringe[]) => void }
);

const tick = { key: 'checked', label: '✓', width: 36, editable: true };
const name = { key: 'name', label: 'Name', width: 128, editable: true };
const cost = { key: 'cost', label: 'Cost', width: 86, align: 'right' as const };
const rate = { key: 'rate', label: 'Rate', width: 68, align: 'right' as const, editable: true };
const groupColumns = [tick, name, { ...cost, label: 'Subtotal', width: 112 }];
const fringeColumns = [tick, name, rate, cost];
const totalColumns = [name, rate, cost];

export function InspectorAssignments(props: Props) {
  const { model, project, line, kind, readOnly, onToggle, onEdit } = props;
  const { budget, settings } = model;
  const [error, setError] = React.useState<{ message: string; nonce: number }>();
  const rows = React.useMemo<LibraryRow[]>(() => {
    if (kind === 'groups') {
      return model.groupSummaries.flatMap(summary => {
        if (line && summary.kind !== 'custom') return [];
        const { id, name, excluded } = summary;
        const plan = project && excluded ? planBudgetGroupToggle(project, id, model.version.id) : null;
        const cost = plan && summary.toggleLineCount
          ? `${plan.deltaGrandTotalCents > 0 ? '+' : ''}${formatMoney(plan.deltaGrandTotalCents, settings)}`
          : formatMoney(summary.subtotalCents, settings);
        return [{
          id, key: id, name, cost, checked: String(line ? !!line.line.groups?.includes(id) : !excluded),
          hint: plan && summary.toggleLineCount ? 'Change in the net estimate if included' : '',
        }];
      });
    }
    const totals = new Map<string, number>();
    for (const entry of line ? [line] : flatBudgetLines(model)) {
      if (!line && !entry.included) continue;
      for (const item of entry.fringes) totals.set(item.id, (totals.get(item.id) ?? 0) + item.cents);
    }
    return budget.fringes.map(fringe => {
      const assignment = line && fringeAssignment(fringe, line.line);
      const via = assignment?.groupIds.map(id => budget.groups.find(group => group.id === id)?.name ?? id).join(', ');
      const percent = fringe.calc === 'percent';
      const basis = budget.units.find(unit => unit.id === fringe.basisUnit)?.name ?? 'line unit';
      return {
        id: fringe.id, key: fringe.id, name: fringe.name, checked: String(!!assignment?.applied),
        locked: via || '', rateKey: percent ? 'percent' : 'amount',
        rate: percent ? String(fringe.percent ?? 0) : ((fringe.amountCents ?? 0) / 100).toFixed(2),
        cost: formatMoney(totals.get(fringe.id) ?? 0, settings),
        hint: fringe.calc === 'fixedPerUnit' ? `Per ${basis}` : '',
      };
    });
  }, [model, kind, line, project, budget, settings]);
  const locked = readOnly || !!model.version.locked;
  const { add, table } = useInspectorRows(budget, locked, kind, rows.length, line ? id => onToggle?.(id, true) : undefined);
  const title = kind === 'fringes' ? 'Fringes' : line ? 'Groups' : 'Included groups';
  return (
    <InspectorSection flat label={title} action={!locked && (
      <Button variant="subtle" onClick={add}>
        <Plus className="size-3.5" aria-hidden="true" /> {kind === 'groups' ? 'New group' : 'New fringe'}
      </Button>
    )}>
      <BudgetLibraryTable {...table} compact hideHeader scopeKey={kind} title={title}
        columns={kind === 'groups' ? groupColumns : line ? fringeColumns : totalColumns}
        rows={rows} readOnly={locked} onEdit={onEdit}
        checked={onToggle && (row => row.checked === 'true')}
        cellReadOnly={(row, key) => key === 'checked' && !!row.locked}
        cellDisplayData={(row, key) => key === 'rate' && row.rateKey === 'percent' ? { text: `${row.rate}%` } : undefined}
        rowTooltip={(row, _, key) => {
          if (key === 'checked' && row.locked) return `Applied via ${row.locked}`;
          return key === (kind === 'groups' ? 'cost' : 'rate') && row.hint ? row.hint : null;
        }}
        error={error?.message} errorNonce={error?.nonce} onDismissError={() => setError(undefined)}
        onCommit={edits => {
          const reject = (message: string) => setError({ message, nonce: Date.now() });
          if (edits.some(edit => edit.colKey === 'checked')) {
            if (edits.length !== 1) return reject('Toggle one assignment at a time.');
            const { row, value } = edits[0];
            if (!rows[row].locked && (value === 'true' || value === 'false')) onToggle?.(rows[row].id, value === 'true');
            return;
          }
          const mapped = edits.map(edit => {
            const row = rows[edit.row];
            const colKey = edit.colKey === 'rate' ? row.rateKey : edit.colKey;
            return { row: budget[kind].findIndex(item => item.id === row.id), colKey,
              value: colKey === 'percent' ? edit.value.replace(/%$/, '') : edit.value };
          });
          if (props.kind === 'groups') {
            const result = commitBudgetGroupEdits(budget.groups, mapped);
            if (isLibraryCommitError(result)) return reject(result.error);
            props.onSet(result.value);
          } else {
            const result = commitBudgetFringeEdits(budget.fringes, mapped, new Map(), budget.units);
            if (isLibraryCommitError(result)) return reject(result.error);
            props.onSet(result.value);
          }
          setError(undefined);
        }}
      />
    </InspectorSection>
  );
}
