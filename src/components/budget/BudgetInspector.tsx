import React from 'react';
import { ExternalLink, Pencil, Plus, X } from 'lucide-react';
import type { BudgetFringe, BudgetGroup, BudgetUnit, Project } from '../../types';
import { excludedDependencyLineNames, type BudgetModel, type ComputedBudgetLine } from '../../lib/budget/calc';
import { combinedGroupSubtotalCents, planBudgetGroupToggle } from '../../lib/budget/groups';
import { formatMoney } from '../../lib/budget/format';
import { uniqueGeneratedName } from '../../lib/budget/libraryInputs';
import { GroupColorDot } from './GroupColorDot';
import Button from '../Button';
import Checkbox from '../Checkbox';
import Modal from '../Modal';
import Seg from '../Seg';
import {
  BudgetCreateModal, BudgetFringeFormModal, BudgetGroupFormModal, type BudgetCreateRequest,
} from './BudgetEntityForms';

type InspectorTab = 'groups' | 'fringes';

export interface BudgetInspectorProps {
  open: boolean;
  narrow: boolean;
  project: Project;
  model: BudgetModel;
  readOnly: boolean;
  selectedLine?: ComputedBudgetLine | null;
  onClose: () => void;
  onOpenLibrary: (section: InspectorTab) => void;
  onSetGroupExcluded: (groupId: string, excluded: boolean) => void;
  onSetLibraryGroups: (groups: BudgetGroup[]) => void;
  onSetLibraryFringes: (fringes: BudgetFringe[]) => void;
  onAssignLineGroups: (lineId: string, groups: string[]) => void;
  onAssignLineFringes: (lineId: string, fringes: string[]) => void;
}

function signedMoney(cents: number, settings: Parameters<typeof formatMoney>[1]): string {
  const abs = formatMoney(Math.abs(cents), settings);
  return cents > 0 ? `+${abs}` : cents < 0 ? `−${abs}` : formatMoney(0, settings);
}

function fringeRateLabel(fringe: BudgetFringe, units: readonly BudgetUnit[], settings: Parameters<typeof formatMoney>[1]): string {
  if (fringe.calc === 'percent') return `${fringe.percent ?? 0}%`;
  const amount = formatMoney(fringe.amountCents ?? 0, settings);
  if (fringe.calc === 'flat') return `${amount} flat`;
  const basis = units.find(unit => unit.id === fringe.basisUnit)?.name;
  return `${amount} per ${basis || 'line unit'}`;
}

function InspectorContent({
  project, model, readOnly, selectedLine, tab, onTabChange, onOpenLibrary,
  onSetGroupExcluded, onSetLibraryGroups, onSetLibraryFringes, onAssignLineGroups, onAssignLineFringes,
}: Omit<BudgetInspectorProps, 'open' | 'narrow' | 'onClose'> & {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
}) {
  const settings = model.settings;
  const groups = model.budget.groups || [];
  const fringes = model.budget.fringes || [];
  const units = model.budget.units || [];
  const selectedDependencyNames = selectedLine ? excludedDependencyLineNames(model, selectedLine) : [];
  const [pendingCreate, setPendingCreate] = React.useState<BudgetCreateRequest | null>(null);
  const [editingGroupId, setEditingGroupId] = React.useState<string | null>(null);
  const [editingFringeId, setEditingFringeId] = React.useState<string | null>(null);

  const plans = React.useMemo(() => {
    const map = new Map<string, ReturnType<typeof planBudgetGroupToggle>>();
    for (const summary of model.groupSummaries) {
      map.set(summary.id, planBudgetGroupToggle(project, summary.id, model.version.id));
    }
    return map;
  }, [project, model]);

  const selectedLineId = selectedLine?.line.id;
  const selectedLineGroups = selectedLine?.line.groups || [];
  const selectedLineFringes = selectedLine?.line.fringes || [];
  const selectedGroupMatching = React.useMemo(() => {
    const result = new Set<string>();
    if (!selectedLine) return result;
    for (const summary of model.groupSummaries) {
      if (summary.rollupKind) {
        if (summary.rollupKind === selectedLine.category.group) result.add(summary.id);
      } else if (selectedLineGroups.includes(summary.id)) result.add(summary.id);
    }
    return result;
  }, [model.groupSummaries, selectedLine, selectedLineGroups]);

  const fringeImpact = React.useMemo(() => {
    const map = new Map<string, { cents: number; lines: number }>();
    for (const cat of model.categories) {
      for (const acc of cat.accounts) {
        for (const line of acc.lines) {
          if (!line.included) continue;
          for (const item of line.fringes) {
            const current = map.get(item.id) || { cents: 0, lines: 0 };
            current.cents += item.cents;
            current.lines += 1;
            map.set(item.id, current);
          }
        }
      }
    }
    return map;
  }, [model]);

  const selectedCombinedSubtotal = selectedLineGroups.length > 0
    ? combinedGroupSubtotalCents(model, selectedLineGroups).subtotalCents
    : 0;
  const editingGroup = editingGroupId ? groups.find(group => group.id === editingGroupId) : undefined;
  const editingFringe = editingFringeId ? fringes.find(fringe => fringe.id === editingFringeId) : undefined;

  const toggleSelectedGroup = (groupId: string, checked: boolean) => {
    if (!selectedLineId) return;
    const next = checked
      ? [...new Set([...selectedLineGroups, groupId])]
      : selectedLineGroups.filter(id => id !== groupId);
    onAssignLineGroups(selectedLineId, next);
  };
  const toggleSelectedFringe = (fringeId: string, checked: boolean) => {
    if (!selectedLineId) return;
    const next = checked
      ? [...new Set([...selectedLineFringes, fringeId])]
      : selectedLineFringes.filter(id => id !== fringeId);
    onAssignLineFringes(selectedLineId, next);
  };

  return (
    <div className="flex flex-col gap-3 min-h-0" data-budget-inspector-content>
      <Seg
        variant="track"
        value={tab}
        options={[{ v: 'groups', l: 'Groups' }, { v: 'fringes', l: 'Fringes' }]}
        onChange={value => onTabChange(value as InspectorTab)}
      />
      <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]">
        <span className="font-medium text-[color:var(--ui-text-strong)]">This version</span> — include, exclude, subtotal and net effect for {model.version.name}.
        Names, colours and fringe rates are <span className="font-medium text-[color:var(--ui-text-strong)]">shared Library</span> settings.
      </p>

      {tab === 'groups' && (model.excludedSpendCents !== 0 || model.excludedSpendLineIds.length > 0 || model.excludedSpendAccountIds.length > 0) && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-2 text-[11px] leading-snug text-amber-800" data-budget-inspector-spend-warning>
          Excluded lines or accounts still have recorded spending ({formatMoney(model.excludedSpendCents, settings)} net) — kept visible in Cost Report actuals.
        </div>
      )}

      {tab === 'groups' && (
        <>
          <div className="rounded-md border border-[var(--ui-border)] px-2.5 py-2 text-[11px]" data-budget-inspector-selected-line>
            {selectedLine ? (
              <>
                <div className="font-medium text-[color:var(--ui-text-strong)] truncate" title={selectedLine.line.description}>
                  Selected line: {selectedLine.line.description || 'Untitled line'}
                </div>
                <div className="mt-0.5 text-[color:var(--ui-text-muted)] tabular-nums">
                  {formatMoney(selectedLine.totalCents, { ...settings, currencySymbol: selectedLine.currencySymbol })}
                  {!selectedLine.included ? ' · excluded in this version' : ' · included'}
                  {selectedLineGroups.length > 0 ? ` · groups subtotal ${formatMoney(selectedCombinedSubtotal, settings)}` : ''}
                </div>
                {selectedDependencyNames.length > 0 && (
                  <div className="mt-1.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[10px] leading-snug text-amber-800" data-budget-inspector-dependency>
                    Uses excluded totals from {selectedDependencyNames.join(', ')}. Those values stay effective while excluded.
                  </div>
                )}
                {!readOnly && (
                  <p className="mt-1 text-[10px] text-[color:var(--ui-text-muted)]">
                    “On selected line” toggles only this line’s membership; “In this version” changes every line.
                  </p>
                )}
              </>
            ) : (
              <span className="text-[color:var(--ui-text-muted)]">Select a budget line to see and assign its group membership here.</span>
            )}
          </div>

          <div className="space-y-2" role="list" aria-label="Budget groups">
            {model.groupSummaries.map(summary => {
              const group = groups.find(item => item.id === summary.id) || { id: summary.id, name: summary.name, color: summary.color };
              const plan = plans.get(summary.id);
              const disabled = readOnly || !!plan?.locked;
              const delta = plan?.deltaGrandTotalCents ?? 0;
              const onLine = !!selectedLine && selectedGroupMatching.has(summary.id);
              return (
                <div
                  key={summary.id}
                  role="listitem"
                  className={`rounded-md border px-2.5 py-2 ${summary.excluded ? 'border-[var(--ui-border)] bg-[var(--ui-panel-bg)] opacity-80' : 'border-[var(--ui-border)]'}`}
                  data-budget-inspector-group={summary.id}
                  data-excluded={summary.excluded ? '1' : ''}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <GroupColorDot color={group.color} />
                    <span className="min-w-0 flex-1 truncate text-xs font-medium text-[color:var(--ui-text-strong)]" title={summary.name}>
                      {summary.name}
                    </span>
                    <span className="rounded bg-[var(--ui-chip-bg,var(--ui-panel-bg))] px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-[color:var(--ui-text-faint)]">
                      {summary.kind === 'section' ? 'Section' : 'Group'}
                    </span>
                    <button
                      type="button"
                      aria-label={`Edit shared group ${summary.name}`}
                      title="Edit shared group details"
                      disabled={readOnly}
                      onClick={() => setEditingGroupId(summary.id)}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
                    >
                      <Pencil className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="mt-1 text-[11px] leading-snug text-[color:var(--ui-text-muted)] tabular-nums" data-budget-inspector-impact>
                    {summary.excluded ? (
                      <>
                        <span className="font-medium text-[color:var(--ui-text-strong)]">Excluded</span>
                        {summary.toggleLineCount > 0 && plan ? (
                          <> · restoring adds {signedMoney(delta, settings)} total ({formatMoney(summary.toggleSubtotalCents, settings)} before markups)</>
                        ) : (
                          <> · no lines return while another exclusion applies</>
                        )}
                      </>
                    ) : (
                      <>
                        Subtotal {formatMoney(summary.subtotalCents, settings)} before markups
                        {summary.toggleLineCount > 0 && plan ? (
                          <> · excluding changes total by {signedMoney(delta, settings)}</>
                        ) : <> · no included lines match</>}
                      </>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Checkbox
                      variant="plain"
                      checked={!summary.excluded}
                      disabled={disabled}
                      onChange={checked => onSetGroupExcluded(summary.id, !checked)}
                      label={<span className="text-[11px] text-[color:var(--ui-text-strong)]">In this version</span>}
                      labelClassName="text-[11px]!"
                    />
                    {summary.kind === 'custom' && selectedLine && (
                      <Checkbox
                        variant="plain"
                        checked={onLine}
                        disabled={readOnly}
                        onChange={checked => toggleSelectedGroup(summary.id, checked)}
                        label={<span className="text-[11px] text-[color:var(--ui-text-muted)]">On selected line</span>}
                        labelClassName="text-[11px]!"
                      />
                    )}
                    {summary.kind === 'section' && selectedLine && (
                      <span className="text-[10px] text-[color:var(--ui-text-faint)]">
                        {onLine ? 'Selected line is in this section' : 'Selected line is outside this section'}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={readOnly}
              onClick={() => setPendingCreate({
                groupNames: [uniqueGeneratedName('New Group', groups.map(group => group.name))],
                fringeNames: [],
              })}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New group
            </Button>
            <Button variant="subtle" onClick={() => onOpenLibrary('groups')}>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Open Library
            </Button>
          </div>
        </>
      )}

      {tab === 'fringes' && (
        <>
          <div className="rounded-md border border-[var(--ui-border)] px-2.5 py-2 text-[11px]" data-budget-inspector-selected-line>
            {selectedLine ? (
              <span className="text-[color:var(--ui-text-muted)]">
                Selected line: <span className="font-medium text-[color:var(--ui-text-strong)]">{selectedLine.line.description || 'Untitled line'}</span>
                {' '}· its fringe assignment is separate from the shared rate.
              </span>
            ) : (
              <span className="text-[color:var(--ui-text-muted)]">Select a budget line to assign its fringe membership here.</span>
            )}
          </div>

          {fringes.length === 0 ? (
            <p className="text-[11px] text-[color:var(--ui-text-muted)]">No fringes in the shared Library yet.</p>
          ) : (
            <div className="space-y-2" role="list" aria-label="Budget fringes">
              {fringes.map(fringe => {
                const impact = fringeImpact.get(fringe.id);
                const onLine = selectedLineFringes.includes(fringe.id);
                return (
                  <div key={fringe.id} className="rounded-md border border-[var(--ui-border)] px-2.5 py-2" role="listitem" data-budget-inspector-fringe={fringe.id}>
                    <div className="flex items-center gap-1.5 min-w-0">
                      <GroupColorDot color={fringe.color} />
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-[color:var(--ui-text-strong)]" title={fringe.name}>
                        {fringe.name}
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-[color:var(--ui-text-muted)]">
                        {fringeRateLabel(fringe, units, settings)}
                      </span>
                      <button
                        type="button"
                        aria-label={`Edit shared fringe ${fringe.name}`}
                        title="Edit shared fringe rate and cap"
                        disabled={readOnly}
                        onClick={() => setEditingFringeId(fringe.id)}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
                      >
                        <Pencil className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="mt-1 text-[11px] leading-snug text-[color:var(--ui-text-muted)] tabular-nums" data-budget-inspector-impact>
                      {impact && impact.cents !== 0
                        ? <>This version: {formatMoney(impact.cents, settings)} across {impact.lines} included line{impact.lines === 1 ? '' : 's'}</>
                        : <>No calculated impact on included lines in this version.</>}
                    </div>
                    {selectedLine && (
                      <div className="mt-1.5">
                        <Checkbox
                          variant="plain"
                          checked={onLine}
                          disabled={readOnly}
                          onChange={checked => toggleSelectedFringe(fringe.id, checked)}
                          label={<span className="text-[11px] text-[color:var(--ui-text-muted)]">On selected line</span>}
                          labelClassName="text-[11px]!"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              disabled={readOnly}
              onClick={() => setPendingCreate({
                groupNames: [],
                fringeNames: [uniqueGeneratedName('New Fringe', fringes.map(fringe => fringe.name))],
              })}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New fringe
            </Button>
            <Button variant="subtle" onClick={() => onOpenLibrary('fringes')}>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" /> Open Library
            </Button>
          </div>
        </>
      )}

      <BudgetCreateModal
        open={!!pendingCreate}
        request={pendingCreate}
        groups={groups}
        fringes={fringes}
        units={units}
        settingsPosting={settings.fringePosting}
        readOnly={readOnly}
        onCancel={() => setPendingCreate(null)}
        onConfirm={({ groups: createdGroups, fringes: createdFringes }) => {
          setPendingCreate(null);
          if (createdGroups.length > 0) onSetLibraryGroups([...groups, ...createdGroups]);
          if (createdFringes.length > 0) onSetLibraryFringes([...fringes, ...createdFringes]);
        }}
      />
      {editingGroup && (
        <BudgetGroupFormModal
          open
          group={editingGroup}
          groups={groups}
          readOnly={readOnly}
          onClose={() => setEditingGroupId(null)}
          onSave={patch => {
            onSetLibraryGroups(groups.map(group => (group.id === editingGroup.id ? { ...group, ...patch } : group)));
            setEditingGroupId(null);
          }}
        />
      )}
      {editingFringe && (
        <BudgetFringeFormModal
          open
          fringe={editingFringe}
          fringes={fringes}
          units={units}
          settingsPosting={settings.fringePosting}
          readOnly={readOnly}
          onClose={() => setEditingFringeId(null)}
          onSave={patch => {
            onSetLibraryFringes(fringes.map(fringe => (fringe.id === editingFringe.id ? { ...fringe, ...patch, id: fringe.id } : fringe)));
            setEditingFringeId(null);
          }}
        />
      )}
    </div>
  );
}

/** RM-446 optional sheet-side inspector. Desktop = collapsible right panel;
 *  narrow = the same content in a modal overlay. Inclusion lives per version
 *  and is visually separate from the selected line's membership. */
export function BudgetInspector(props: BudgetInspectorProps) {
  const { open, narrow, onClose } = props;
  const [tab, setTab] = React.useState<InspectorTab>('groups');
  React.useEffect(() => {
    if (!open) return;
    try {
      const stored = localStorage.getItem('lemon_schedule_budget_inspector_tab');
      if (stored === 'groups' || stored === 'fringes') setTab(stored);
    } catch { /* ignore */ }
  }, [open]);
  const changeTab = (next: InspectorTab) => {
    setTab(next);
    try { localStorage.setItem('lemon_schedule_budget_inspector_tab', next); } catch { /* ignore */ }
  };
  if (!open) return null;
  const content = (
    <InspectorContent
      {...props}
      tab={tab}
      onTabChange={changeTab}
    />
  );
  if (narrow) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        title="Budget inspector"
        width="max-w-md"
        footer={null}
      >
        <div className="px-4 py-3 max-h-[min(70vh,600px)] overflow-y-auto scrollbar-custom" data-budget-inspector="overlay">
          {content}
        </div>
      </Modal>
    );
  }
  return (
    <aside
      id="budget-inspector"
      className="w-[300px] shrink-0 border-l border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] flex flex-col min-h-0"
      aria-label="Budget inspector"
      data-budget-inspector="side"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[color:var(--ui-border)] shrink-0">
        <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Inspector</span>
        <button
          type="button"
          aria-label="Close inspector"
          title="Collapse inspector"
          onClick={onClose}
          className="inline-flex h-6 w-6 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto scrollbar-custom px-3 py-3">
        {content}
      </div>
    </aside>
  );
}
