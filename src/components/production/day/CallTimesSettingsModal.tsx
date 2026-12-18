import React, { useMemo, useState } from 'react';
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Clock, GripVertical, Plus, X } from 'lucide-react';
import { useProject } from '../../../store';
import { callRefOptions, getCallTimeSettings } from '../../../lib/callTimes';
import { CREW_DEPARTMENTS } from '../../../lib/crewCatalog';
import { assignSlotPerson, buildDefaultSlots, departmentOrder, templateSlots, validateTemplateDepartmentDraft } from '../../../lib/dayCrew';
import { locationFromPick } from '../../../lib/locations';
import type { PickedLocation } from '../../../lib/places';
import { ELEMENT_CATEGORIES, CAT_ICONS, getCustomIcon, getLabel } from '../../../lib/categories';
import { isResourceTracked } from '../../../lib/dailyReportResources';
import type { CallStageDef, CallTimeSettings, CrewTemplate } from '../../../types';
import Checkbox from '../../Checkbox';
import TimeField from '../../TimeField';
import GroupedSelect, { GroupedSelectItem } from './GroupedSelect';
import CrewRosterEditor, { CrewAddRoleMenu } from './CrewRosterEditor';
import AddCrewMemberModal from '../../crew/AddCrewMemberModal';
import { CategoryDropdown } from '../../rules/CategoryDropdown';
import Modal, { ModalFooter } from '../../Modal';
import ModalFooterButton from '../../ModalFooterButton';
import Seg from '../../Seg';
import { CommitInput } from '../../CommitInput';
import Button from '../../Button';
import { ruleModalSizes } from '../../rules/ColorRuleFormParts';

/**
 * Call Times modal (roadmap 103) — the optional 1st-AD helper settings + the
 * project-level usual-crew template. Formerly the Production tab's Call Times
 * sub-tab; now a draggable kit `Modal` opened from the Day Manager header.
 * Pure form over `productionInfo.callTimes` and `project.crewTemplate`.
 *
 * Roadmap 110: the four concerns live on their own tabs (stages / category
 * defaults / department precalls / usual crew); the stage list is a contained
 * ImportDialog-style table; category defaults are per-category stage dropdowns
 * with a remove X (cast is locked — it is always staged). Stage drag-reorder
 * is roadmap 104.
 */
const PLAIN_INPUT = 'w-full px-1.5 py-0.5 rounded bg-transparent text-xs text-left text-[color:var(--ui-text-strong)] placeholder:text-[color:var(--ui-text-faint)] outline-none cursor-text transition-colors hover:bg-[var(--ui-card-hover)] hover:ring-1 hover:ring-[color:var(--ui-border)] focus:bg-[var(--ui-card-hover)] focus:ring-2 focus:ring-[color:var(--ui-border-strong)] disabled:opacity-50';
/** Contained grouped list — the ImportDialog "Board ID Assignment" table
 *  language (bordered container, header row, zebra rows). */
const CONTAINER = 'rounded-lg border border-[color:var(--ui-border)] overflow-hidden';

type TabKey = 'stages' | 'categories' | 'precalls' | 'crew';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'stages', label: 'Call stages' },
  { key: 'categories', label: 'Category defaults' },
  { key: 'precalls', label: 'Department precalls' },
  { key: 'crew', label: 'Crew template' },
];

const Hint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-[11px] text-[color:var(--ui-text-faint)] leading-relaxed">{children}</p>
);

/** One draggable call-stage row (roadmap 104) — the table row is the sortable
 *  node; the grip reorders via dnd-kit, the fields edit in place. */
interface StageRowProps {
  stage: CallStageDef;
  index: number;
  count: number;
  readOnly?: boolean;
  onChange: (index: number, patch: Partial<CallStageDef>) => void;
  onRemove: (index: number) => void;
}

const StageRow: React.FC<StageRowProps> = ({ stage, index, count, readOnly, onChange, onRemove }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: stage.key });
  const isLast = index === count - 1;

  return (
    <tr
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 30 : undefined }}
      className={`border-b border-[color:var(--ui-border)] last:border-b-0 ${index % 2 === 0 ? 'bg-[var(--ui-card-band)]' : 'bg-[var(--ui-card-bg)]'} ${isDragging ? 'opacity-80 shadow-lg' : ''}`}
    >
      <td className="pl-1 pr-0 py-1.5 w-8">
        <button
          type="button"
          disabled={readOnly}
          {...attributes}
          {...listeners}
          aria-label={`Drag ${stage.label} to reorder`}
          title="Drag to reorder"
          className={`flex mx-auto p-1 rounded text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-card-hover)] transition-colors ${readOnly ? 'cursor-not-allowed opacity-40' : 'cursor-grab active:cursor-grabbing'}`}
          style={{ touchAction: 'none' }}
        >
          <GripVertical className="w-3.5 h-3.5" />
        </button>
      </td>
      <td className="px-3 py-2 text-[color:var(--ui-text)] text-xs font-mono w-10">{index + 1}</td>
      <td className="px-3 py-1.5">
        <CommitInput
          value={stage.label}
          onCommit={v => onChange(index, { label: v })}
          readOnly={readOnly}
          className={PLAIN_INPUT}
        />
      </td>
      <td className="px-3 py-1.5 w-32">
        {isLast ? (
          <span className="block text-center text-[11px] text-[color:var(--ui-text-faint)]">anchor</span>
        ) : (
          <TimeField
            value={stage.lead || ''}
            onChange={v => onChange(index, { lead: v || undefined })}
            readOnly={readOnly}
            placeholder="-1h"
            className="w-full"
            hideOverrideDot
          />
        )}
      </td>
      <td className="px-2 py-1.5 w-10">
        <button
          type="button"
          disabled={readOnly || count <= 1}
          onClick={() => onRemove(index)}
          className="flex mx-auto p-1 rounded text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-danger-text)] hover:bg-[var(--ui-card-hover)] disabled:opacity-30 transition-colors"
          aria-label={`Remove ${stage.label}`}
          title="Remove stage"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </td>
    </tr>
  );
};

export const CallTimesSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { state, dispatch, locked } = useProject();
  const project = state.present;
  const sizes = ruleModalSizes();
  const { CREM_TEXT } = sizes;
  const settings = useMemo(() => getCallTimeSettings(project), [project]);
  const template = project.crewTemplate || {};
  const [tab, setTab] = useState<TabKey>('stages');
  const [catOpen, setCatOpen] = useState(false);
  // Open Add Crew Member modal state: role-only from the section button, or
  // role + typed name + slot from the Person dropdown ("Add new crew member…").
  const [addCrew, setAddCrew] = useState<{ role?: string; name?: string; slotId?: string } | null>(null);

  const setCallTimes = (patch: Partial<CallTimeSettings>) =>
    dispatch({ type: 'SET_PRODUCTION_INFO', payload: { callTimes: { ...settings, ...patch } } });
  const setTemplate = (patch: Partial<CrewTemplate>) =>
    dispatch({ type: 'UPDATE_PROJECT', payload: { crewTemplate: { ...template, ...patch } } });

  /** Item 156 — the crew "Report to" picker's create path (shared mapping). */
  const createLocation = (picked: PickedLocation, type: string): string => {
    const location = locationFromPick(picked, type);
    dispatch({ type: 'ADD_LOCATION', payload: { location } });
    return location.id;
  };

  const setStage = (index: number, patch: Partial<CallStageDef>) =>
    setCallTimes({ stages: settings.stages.map((s, i) => i === index ? { ...s, ...patch } : s) });
  const removeStage = (index: number) => setCallTimes({ stages: settings.stages.filter((_, i) => i !== index) });
  const addStage = () => setCallTimes({ stages: [...settings.stages, { key: `stage${settings.stages.length + 1}`, label: 'New stage', lead: '-30m' }] });

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const onStageDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const from = settings.stages.findIndex(s => s.key === active.id);
    const to = settings.stages.findIndex(s => s.key === over.id);
    if (from < 0 || to < 0) return;
    setCallTimes({ stages: arrayMove(settings.stages, from, to) });
  };

  const stageItems: GroupedSelectItem[] = useMemo(
    () => settings.stages.map(s => ({ id: s.key, name: s.label })),
    [settings.stages],
  );

  const setCategoryStages = (category: string, keys: string[]) =>
    setCallTimes({ categoryStages: { ...settings.categoryStages, [category]: keys } });

  // Resource tracking (RM-361): effective view includes the persisted overrides
  // even if a read path hasn't merged them yet.
  const storedResourceTracking = project.productionInfo?.callTimes?.resourceTracking;
  const trackingSettings = useMemo<CallTimeSettings>(
    () => storedResourceTracking ? { ...settings, resourceTracking: storedResourceTracking } : settings,
    [settings, storedResourceTracking],
  );
  const isTrackable = (category: string) => category !== 'cast' && category !== 'backgroundActors';
  const setCategoryTracking = (category: string, checked: boolean) => {
    const next = { ...(project.productionInfo?.callTimes?.resourceTracking || {}) };
    if (checked === isResourceTracked(category, undefined)) delete next[category];
    else next[category] = checked;
    setCallTimes({ resourceTracking: Object.keys(next).length ? next : undefined });
  };

  // Configured = has at least one stage. An empty array is an explicit removal:
  // it overrides the built-in default on the settings merge, so the category
  // falls back to the Day Manager's stage-less DOOD grid (roadmap 107) and
  // reappears in the add list below.
  const configuredCategories = useMemo(
    () => Object.entries(settings.categoryStages).filter(([, keys]) => keys.length > 0),
    [settings.categoryStages],
  );
  const templateRefOptions = useMemo(() => callRefOptions(departmentOrder(project)), [project]);

  const addCategoryKeys: { key: string; isCustom: boolean }[] = useMemo(() => {
    const keys: { key: string; isCustom: boolean }[] = [];
    const seen = new Set<string>();
    for (const c of ELEMENT_CATEGORIES) { if (!seen.has(c.key)) { seen.add(c.key); keys.push({ key: c.key, isCustom: false }); } }
    for (const c of project.customCategories || []) { if (!seen.has(c.key)) { seen.add(c.key); keys.push({ key: c.key, isCustom: true }); } }
    return keys;
  }, [project.customCategories]);

  const categoryLabelLookup = useMemo(() => {
    const map: Record<string, string> = {};
    for (const c of ELEMENT_CATEGORIES) map[c.key] = getLabel(c.key, c.label, project.categoryLabels);
    for (const c of project.customCategories || []) map[c.key] = c.label;
    return map;
  }, [project.categoryLabels, project.customCategories]);

  const configuredKeySet = useMemo(
    () => new Set(configuredCategories.map(([key]) => key)),
    [configuredCategories],
  );

  // Trackable categories that don't list stages yet — still togglable without
  // being forced to configure stages first.
  const otherCategories = useMemo(
    () => addCategoryKeys
      .map(c => c.key)
      .filter(key => isTrackable(key) && !configuredKeySet.has(key)),
    [addCategoryKeys, configuredKeySet],
  );

  const catIcon = (category: string, className: string) => {
    const custom = (project.customCategories || []).find(c => c.key === category);
    if (custom) {
      const I = getCustomIcon(custom.icon || 'Tag');
      return <I className={className} />;
    }
    const I = CAT_ICONS[category];
    return I ? <I className={className} /> : null;
  };

  const addCategory = (category: string) => {
    // New categories start on the anchor stage (the last one) — fall back to
    // the legacy 'onSet' key if the stage list has been customized.
    const anchor = settings.stages.some(s => s.key === 'onSet')
      ? 'onSet'
      : settings.stages[settings.stages.length - 1]?.key;
    setCategoryStages(category, anchor ? [anchor] : []);
  };

  const templateSlotsList = useMemo(
    () => templateSlots(project) ?? buildDefaultSlots(project),
    [project],
  );

  return (
    <>
    <Modal open onClose={onClose} title="Call Times" icon={<Clock className="w-4 h-4" />} width="max-w-2xl"
      footer={
        <ModalFooter>
          <ModalFooterButton onClick={onClose}>Close</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className={sizes.CREM_BODY}>
        <Seg
          variant="track"
          stretch
          value={tab}
          options={TABS.map(t => ({ v: t.key, l: t.label }))}
          onChange={v => setTab(v as TabKey)}
          ariaLabel="Call times sections"
        />

        {tab === 'stages' && (
          <div className="space-y-3">
            <Hint>Drag to reorder earliest → latest; the last stage (anchor) is the element's first scene. A lead is relative to the next stage.</Hint>
            <div className={CONTAINER}>
              <table className="w-full">
                <caption className="sr-only">Call time stages</caption>
                <thead>
                  <tr className="bg-[var(--ui-card-bg)] border-b border-[color:var(--ui-border)]">
                    <th scope="col" className="w-8" />
                    <th scope="col" className="px-3 py-2 text-left text-[10px] font-semibold text-[color:var(--ui-text-muted)] uppercase tracking-wider w-10">#</th>
                    <th scope="col" className="px-3 py-2 text-left text-[10px] font-semibold text-[color:var(--ui-text-muted)] uppercase tracking-wider">Stage</th>
                    <th scope="col" className="px-3 py-2 text-left text-[10px] font-semibold text-[color:var(--ui-text-muted)] uppercase tracking-wider w-32">Lead to next</th>
                    <th scope="col" className="px-2 py-2 w-10" />
                  </tr>
                </thead>
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onStageDragEnd}>
                  <SortableContext items={settings.stages.map(s => s.key)} strategy={verticalListSortingStrategy}>
                    <tbody>
                      {settings.stages.map((stage, i) => (
                        <StageRow
                          key={stage.key}
                          stage={stage}
                          index={i}
                          count={settings.stages.length}
                          readOnly={locked}
                          onChange={setStage}
                          onRemove={removeStage}
                        />
                      ))}
                    </tbody>
                  </SortableContext>
                </DndContext>
              </table>
            </div>
            <Button variant="subtle" onClick={addStage} disabled={locked} className="flex items-center gap-1">
              <Plus className="w-3 h-3" /> Add stage
            </Button>
          </div>
        )}

        {tab === 'categories' && (
          <div className="space-y-3">
            <Hint>Which stages apply to each element category. Cast always carries every stage; other categories can be removed and fall back to the DOOD + first-scene view. Track on Daily Report defaults on for called categories.</Hint>
            <div className={CONTAINER}>
              {configuredCategories.map(([category, keys], i) => {
                const trackable = isTrackable(category);
                return (
                  <div
                    key={category}
                    data-call-category={category}
                    className={`flex items-center gap-2 px-3 py-2 border-b border-[color:var(--ui-border)] last:border-b-0 ${i % 2 === 0 ? 'bg-[var(--ui-card-band)]' : 'bg-[var(--ui-card-bg)]'}`}
                  >
                    <span className="flex items-center gap-1.5 w-44 shrink-0 min-w-0">
                      {catIcon(category, 'w-3.5 h-3.5 shrink-0 text-[color:var(--ui-text-muted)]')}
                      <span className={`${CREM_TEXT} text-[color:var(--ui-text)] truncate`}>{getLabel(category, category, project.categoryLabels)}</span>
                    </span>
                    <GroupedSelect
                      className="flex-1 min-w-0"
                      items={stageItems}
                      mode="multi"
                      selectedIds={keys}
                      disabled={locked}
                      placeholder="No stages"
                      onChange={ids => setCategoryStages(category, ids)}
                    />
                    <Checkbox
                      variant="plain"
                      checked={trackable && isResourceTracked(category, trackingSettings)}
                      onChange={checked => setCategoryTracking(category, checked)}
                      disabled={locked || !trackable}
                      label={trackable ? 'Track on Daily Report' : 'Not tracked'}
                      labelClassName="whitespace-nowrap"
                      className="shrink-0"
                    />
                    {category === 'cast' ? (
                      <span className="w-7 shrink-0" />
                    ) : (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => setCategoryStages(category, [])}
                        className="p-1 rounded text-[color:var(--ui-text-faint)] hover:text-[color:var(--ui-danger-text)] hover:bg-[var(--ui-card-hover)] disabled:opacity-30 transition-colors shrink-0"
                        aria-label={`Remove ${getLabel(category, category, project.categoryLabels)} default`}
                        title="Remove category default"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            {otherCategories.length > 0 && (
              <div className={CONTAINER}>
                <div className="px-3 py-1.5 bg-[var(--ui-card-band)] border-b border-[color:var(--ui-border)] text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]">
                  Track on Daily Report · other categories
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1 px-3 py-2">
                  {otherCategories.map(category => {
                    const label = getLabel(category, category, project.categoryLabels);
                    return (
                      <span
                        key={category}
                        data-call-track-category={category}
                        className="flex items-center justify-between gap-2 min-w-0"
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          {catIcon(category, 'w-3.5 h-3.5 shrink-0 text-[color:var(--ui-text-muted)]')}
                          <span className={`${CREM_TEXT} text-[color:var(--ui-text)] truncate`}>{label}</span>
                        </span>
                        <Checkbox
                          variant="plain"
                          checked={isResourceTracked(category, trackingSettings)}
                          onChange={checked => setCategoryTracking(category, checked)}
                          disabled={locked}
                          label={<span className="sr-only">Track {label} on Daily Report</span>}
                          labelClassName="sr-only"
                          className="shrink-0"
                        />
                      </span>
                    );
                  })}
                </div>
              </div>
            )}
            {!locked && (
              <CategoryDropdown
                value=""
                onChange={addCategory}
                allCategoryKeys={addCategoryKeys}
                categoryLabelLookup={categoryLabelLookup}
                customCategories={project.customCategories}
                disabledKeys={configuredKeySet}
                open={catOpen}
                onOpenChange={setCatOpen}
                btnClass="text-xs"
                minWidth="min-w-[200px]"
                placeholder="Add category…"
              />
            )}
          </div>
        )}

        {tab === 'precalls' && (
          <div className="space-y-3">
            <Hint>Default call for a whole department, relative to the general call (e.g. -30m).</Hint>
            <div className={CONTAINER}>
              {CREW_DEPARTMENTS.map((dept, i) => (
                <div
                  key={dept.name}
                  className={`flex items-center gap-2 px-3 py-2 border-b border-[color:var(--ui-border)] last:border-b-0 ${i % 2 === 0 ? 'bg-[var(--ui-card-band)]' : 'bg-[var(--ui-card-bg)]'}`}
                >
                  <span className={`${CREM_TEXT} text-[color:var(--ui-text)] flex-1`}>{dept.name}</span>
                  <TimeField
                    value={template.departmentPrecalls?.[dept.name] || ''}
                    onChange={v => {
                      const next = { ...(template.departmentPrecalls || {}) };
                      if (v.trim()) next[dept.name] = v.trim(); else delete next[dept.name];
                      setTemplate({ departmentPrecalls: Object.keys(next).length ? next : undefined });
                    }}
                    callRefs={templateRefOptions}
                    resolveExpression={raw => validateTemplateDepartmentDraft(
                      project,
                      template.departmentPrecalls || {},
                      dept.name,
                      raw,
                    )}
                    ariaLabel={`${dept.name} template pre-call`}
                    readOnly={locked}
                    placeholder="-30m"
                    className="w-36"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'crew' && (
          <div className="space-y-3">
            <div className="flex items-start gap-3">
              <div className="flex-1">
                <Hint>The default crew arrangement every day inherits until it is customized. Roles default to one slot each (first person); add more slots or a whole department toggle per day.</Hint>
              </div>
              <CrewAddRoleMenu
                className="shrink-0"
                project={project}
                slots={templateSlotsList}
                onSlotsChange={slots => setTemplate({ slots })}
                readOnly={locked}
              />
            </div>
            <CrewRosterEditor
              dataAttr="data-crew-template-editor"
              slots={templateSlotsList}
              excludedDepts={template.excludedCrewDepts || []}
              effectivePrecalls={template.departmentPrecalls || {}}
              templatePrecalls={template.departmentPrecalls || {}}
              dayCall=""
              project={project}
              readOnly={locked}
              onSlotsChange={slots => setTemplate({ slots })}
              onExcludedChange={depts => setTemplate({ excludedCrewDepts: depts.length ? depts : undefined })}
              onDeptPrecallChange={(dept, expr) => {
                const next = { ...(template.departmentPrecalls || {}) };
                const value = expr.trim();
                if (value) next[dept] = value; else delete next[dept];
                setTemplate({ departmentPrecalls: Object.keys(next).length ? next : undefined });
              }}
              reportToId={template.reportToId || ''}
              deptReportTo={template.departmentReportTo}
              onReportToChange={id => setTemplate({ reportToId: id || undefined })}
              onDeptReportToChange={(dept, id) => {
                const next = { ...(template.departmentReportTo || {}) };
                if (id) next[dept] = id; else delete next[dept];
                setTemplate({ departmentReportTo: Object.keys(next).length ? next : undefined });
              }}
              onCreateLocation={createLocation}
              onAddCrewMember={role => setAddCrew({ role })}
              onCreatePerson={(role, name, slotId) => setAddCrew({ role, name, slotId })}
            />
          </div>
        )}
      </div>
    </Modal>
    {addCrew && (
      <AddCrewMemberModal
        defaultRole={addCrew.role}
        defaultName={addCrew.name}
        onClose={() => setAddCrew(null)}
        onCreated={personId => {
          if (!addCrew.slotId) return;
          setTemplate({ slots: assignSlotPerson(templateSlotsList, addCrew.slotId, personId) });
        }}
      />
    )}
    </>
  );
};

export default CallTimesSettingsModal;
