import React from 'react';
import { isImeConfirm } from '../../lib/keys';
import { registerInFlightEdits } from '../../lib/inFlightEdits';
import { Check, Layers, Palette, Percent, X } from 'lucide-react';
import { inputCls } from '@gabriel/ui-kit';
import type { BudgetFringe, BudgetGroup, BudgetUnit } from '../../types';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Button from '../Button';
import ColorField from '../ColorField';
import { BudgetField } from './fields';
import { SettingSelect } from './SettingSelect';
import { FRINGE_CALC_OPTIONS, FRINGE_POSTING_OPTIONS } from '../../lib/budget/libraryCatalog';
import { makeBudgetFringe, makeBudgetGroup } from '../../lib/budget/model';
import {
  fringeDraftFrom, fringeDraftFromName, groupDraftFrom, groupDraftFromName,
  validateFringeDraft, validateGroupDraft, validatePendingCreates,
  type FringeDraft, type GroupDraft,
} from '../../lib/budget/creationDrafts';

/** Controlled draft input on the kit's tokenised field. Commits nothing on
 *  blur — create/edit modals only write when the producer clicks Save. */
function DraftInput({
  value, onChange, placeholder, ariaLabel, autoFocus, inputMode, onEnter,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel: string;
  autoFocus?: boolean;
  inputMode?: 'decimal' | 'numeric';
  onEnter?: () => void;
}) {
  return (
    <input
      className={`${inputCls('md')} w-full`}
      value={value}
      onChange={event => onChange(event.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      autoFocus={autoFocus}
      inputMode={inputMode}
      onKeyDown={event => {
        if (event.key === 'Enter' && !event.shiftKey && onEnter && !isImeConfirm(event)) {
          event.preventDefault();
          onEnter();
        }
      }}
    />
  );
}

export function GroupDraftFields({
  draft, onChange, autoFocusName, idPrefix,
}: {
  draft: GroupDraft;
  onChange: (next: GroupDraft) => void;
  autoFocusName?: boolean;
  idPrefix: string;
}) {
  return (
    <div className="space-y-2.5">
      <BudgetField label="Name">
        <DraftInput
          value={draft.name}
          onChange={name => onChange({ ...draft, name })}
          placeholder="e.g. Optional equipment"
          ariaLabel={`${idPrefix} group name`}
          autoFocus={autoFocusName}
        />
      </BudgetField>
      <BudgetField label="Colour">
        <ColorField value={draft.color} onChange={color => onChange({ ...draft, color })} />
      </BudgetField>
      <BudgetField label="Notes">
        <DraftInput
          value={draft.notes}
          onChange={notes => onChange({ ...draft, notes })}
          placeholder="Optional details"
          ariaLabel={`${idPrefix} group notes`}
        />
      </BudgetField>
    </div>
  );
}

const GROUP_ACCENTS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#14b8a6'];

/** Inline, modal-free group creation shared by the Inspector, Library and
 *  sheet flows: autofocus name, Enter/✓ creates with a default accent colour,
 *  Escape/Cancel writes nothing. Colour/notes stay in the separate Edit modal.
 *  No placeholder entity is written before confirmation. */
export function GroupQuickCreateRow({
  groups, readOnly, onCreate, onCancel, ariaLabel = 'New group name', idPrefix = 'New',
}: {
  groups: readonly BudgetGroup[];
  readOnly?: boolean;
  onCreate: (group: BudgetGroup) => void;
  onCancel: () => void;
  ariaLabel?: string;
  idPrefix?: string;
}) {
  const [name, setName] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const dirtyRef = React.useRef(false);
  dirtyRef.current = name.trim() !== '';
  React.useEffect(() => registerInFlightEdits(() => dirtyRef.current), []);
  const submit = () => {
    if (readOnly) return;
    const result = validateGroupDraft({ name, color: '', notes: '' }, groups);
    if (!result.ok || !result.value) {
      setError(result.errors?.[0] || 'Enter a group name.');
      return;
    }
    setError(null);
    const color = GROUP_ACCENTS[groups.length % GROUP_ACCENTS.length];
    onCreate(makeBudgetGroup({ ...result.value, color }));
  };
  return (
    <div className="space-y-1" data-budget-group-quick-create>
      <div className="flex items-center gap-1.5">
        <input
          className={`${inputCls('md')} min-w-0 flex-1`}
          value={name}
          onChange={event => { setName(event.target.value); setError(null); }}
          placeholder="Group name"
          aria-label={ariaLabel}
          aria-invalid={!!error}
          disabled={readOnly}
          autoFocus
          onKeyDown={event => {
            if (event.key === 'Enter' && !isImeConfirm(event)) { event.preventDefault(); submit(); }
            else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel(); }
          }}
        />
        <button
          type="button"
          aria-label="Create group"
          title="Create group (Enter)"
          disabled={readOnly}
          onClick={submit}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded border border-[color:var(--ui-border)] text-[color:var(--ui-text-strong)] hover:bg-[var(--ui-card-hover)] disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Cancel new group"
          title="Cancel (Esc)"
          onClick={onCancel}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded text-[color:var(--ui-text-faint)] hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-text-strong)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-accent-focus)]"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
      {error && <p className="text-[10px] text-rose-600" role="alert" data-budget-group-quick-error>{error}</p>}
    </div>
  );
}

const CALC_WITH_PLACEHOLDER = [
  { v: '', l: 'Choose calculation…' },
  ...FRINGE_CALC_OPTIONS,
];

function fringeValueLabel(calc: FringeDraft['calc']): string {
  if (calc === 'percent') return 'Rate (%)';
  if (calc === 'fixedPerUnit') return 'Amount per unit';
  if (calc === 'flat') return 'Flat amount';
  return 'Rate or amount';
}

export function FringeDraftFields({
  draft, onChange, units, settingsPosting, autoFocusName, idPrefix,
}: {
  draft: FringeDraft;
  onChange: (next: FringeDraft) => void;
  units: readonly BudgetUnit[];
  settingsPosting?: 'topsheet' | 'category' | 'account';
  autoFocusName?: boolean;
  idPrefix: string;
}) {
  const timeUnits = units.filter(unit => unit.type === 'time');
  const valueText = draft.calc === 'percent' ? draft.percent : draft.amount;
  const showAdditional = !!draft.cutoff || !!draft.notes || !!draft.color
    || (draft.posting !== 'topsheet' && !!draft.posting && draft.posting !== settingsPosting);
  // Keep Additional settings open once revealed while editing: changing
  // Posting back to Top sheet (or clearing notes) must not collapse the section
  // under the user's cursor. Reset only for a different form instance/prefix.
  const [additionalOpen, setAdditionalOpen] = React.useState<boolean>(() => showAdditional);
  React.useEffect(() => {
    setAdditionalOpen(showAdditional);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idPrefix]);
  const setValue = (value: string) => {
    if (draft.calc === 'percent') onChange({ ...draft, percent: value });
    else onChange({ ...draft, amount: value });
  };
  const basisOptions = [
    { v: '', l: 'Line unit (legacy)' },
    ...timeUnits.map(unit => ({ v: unit.id, l: `${unit.name}${unit.hours != null ? ` (${unit.hours}h)` : ''}` })),
  ];
  return (
    <div className="space-y-2.5">
      <BudgetField label="Name">
        <DraftInput
          value={draft.name}
          onChange={name => onChange({ ...draft, name })}
          placeholder="e.g. Employer Insurance"
          ariaLabel={`${idPrefix} fringe name`}
          autoFocus={autoFocusName}
        />
      </BudgetField>
      <BudgetField label="Colour">
        <ColorField value={draft.color} onChange={color => onChange({ ...draft, color })} />
      </BudgetField>
      <BudgetField label="Calculation">
        <SettingSelect
          value={draft.calc}
          options={CALC_WITH_PLACEHOLDER}
          onChange={value => onChange({
            ...draft,
            calc: value as FringeDraft['calc'],
            // Keep a deliberate value when switching between fixed modes; clear
            // the other mode's text so a stale number can never be submitted.
            percent: value === 'percent' ? draft.percent : '',
            amount: value === 'percent' ? '' : draft.amount,
            ...(value === 'fixedPerUnit' ? {} : { basisUnit: '' }),
          })}
          ariaLabel={`${idPrefix} fringe calculation`}
        />
      </BudgetField>
      <BudgetField label={fringeValueLabel(draft.calc)}>
        <DraftInput
          value={valueText}
          onChange={setValue}
          placeholder={draft.calc === 'percent' ? 'e.g. 12.5 — use 0 if deliberately free' : 'e.g. 2.50 — use 0 if deliberately zero'}
          ariaLabel={`${idPrefix} fringe value`}
          inputMode="decimal"
        />
      </BudgetField>
      {draft.calc === 'fixedPerUnit' && (
        <>
          <BudgetField label="Per unit basis">
            <SettingSelect
              value={draft.basisUnit}
              options={basisOptions}
              onChange={basisUnit => onChange({ ...draft, basisUnit })}
              ariaLabel={`${idPrefix} fringe per-unit basis`}
            />
          </BudgetField>
          <p className="pl-[104px] text-[10px] leading-snug text-[color:var(--ui-text-muted)]">
            Converts effective Qty × Mult into this unit. Leave as Line unit for the legacy per-line-unit rule.
          </p>
        </>
      )}
      <details
        className="rounded-md border border-[var(--ui-border)] px-3 py-2"
        open={additionalOpen || undefined}
        onToggle={event => {
          const nextOpen = event.currentTarget.open;
          if (nextOpen !== additionalOpen) setAdditionalOpen(nextOpen);
        }}
      >
        <summary className="cursor-pointer select-none text-[11px] font-medium text-[color:var(--ui-text-muted)]">
          Additional settings
        </summary>
        <div className="mt-2 space-y-2.5">
          <BudgetField label="Cutoff">
            <DraftInput
              value={draft.cutoff}
              onChange={cutoff => onChange({ ...draft, cutoff })}
              placeholder="No cutoff"
              ariaLabel={`${idPrefix} fringe cutoff`}
              inputMode="decimal"
            />
          </BudgetField>
          <BudgetField label="Posting">
            <SettingSelect
              value={draft.posting}
              options={FRINGE_POSTING_OPTIONS}
              onChange={posting => onChange({ ...draft, posting: posting as FringeDraft['posting'] })}
              ariaLabel={`${idPrefix} fringe posting`}
            />
          </BudgetField>
          <BudgetField label="Notes">
            <DraftInput
              value={draft.notes}
              onChange={notes => onChange({ ...draft, notes })}
              placeholder="Optional details"
              ariaLabel={`${idPrefix} fringe notes`}
            />
          </BudgetField>
        </div>
      </details>
      {(draft.calc === 'percent' || draft.calc === 'fixedPerUnit' || draft.calc === 'flat') && (
        <p className="text-[10px] leading-snug text-[color:var(--ui-text-muted)]">
          A value is required, including a deliberate 0 — new fringes never start at an assumed rate.
        </p>
      )}
    </div>
  );
}

function ErrorList({ errors }: { errors: readonly string[] }) {
  if (errors.length === 0) return null;
  return (
    <ul className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-snug text-rose-700 space-y-0.5" role="alert" data-budget-form-errors>
      {errors.map(error => <li key={error}>{error}</li>)}
    </ul>
  );
}

export interface BudgetCreateRequest {
  groupNames: string[];
  fringeNames: string[];
}

/** Shared create modal: lightweight group(s) and/or explicitly configured
 *  fringe(s). Multiple unknowns from a paste are reviewed together; Cancel
 *  writes nothing and never leaves orphan library entries. */
export function BudgetCreateModal({
  open, request, groups, fringes, units, settingsPosting, readOnly, onCancel, onConfirm,
}: {
  open: boolean;
  request: BudgetCreateRequest | null;
  groups: readonly BudgetGroup[];
  fringes: readonly BudgetFringe[];
  units: readonly BudgetUnit[];
  settingsPosting?: 'topsheet' | 'category' | 'account';
  readOnly?: boolean;
  onCancel: () => void;
  onConfirm: (created: { groups: BudgetGroup[]; fringes: BudgetFringe[] }) => void;
}) {
  const [groupDrafts, setGroupDrafts] = React.useState<GroupDraft[]>([]);
  const [fringeDrafts, setFringeDrafts] = React.useState<FringeDraft[]>([]);
  const [errors, setErrors] = React.useState<string[]>([]);
  const requestKey = request ? `${request.groupNames.join('\u0000')}|${request.fringeNames.join('\u0000')}` : '';
  React.useEffect(() => {
    if (!open || !request) return;
    setGroupDrafts(request.groupNames.map(name => groupDraftFromName(name)));
    setFringeDrafts(request.fringeNames.map(name => fringeDraftFromName(name, settingsPosting || 'topsheet')));
    setErrors([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, requestKey]);

  if (!request) return null;
  const groupCount = groupDrafts.length;
  const fringeCount = fringeDrafts.length;
  const total = groupCount + fringeCount;
  if (total === 0) return null;
  const title = total === 1
    ? (groupCount === 1 ? 'New group' : 'New fringe')
    : `Create ${total} new library items`;
  const icon = fringeCount > 0 ? <Percent className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5" />;
  const submit = () => {
    if (readOnly) return;
    const result = validatePendingCreates({
      groupDrafts,
      fringeDrafts,
      groups,
      fringes,
      units,
    });
    if (!result.ok || !result.value) {
      setErrors(result.errors || []);
      return;
    }
    setErrors([]);
    // Factories fill fresh ids; the validated drafts carry the explicit terms.
    const createdGroups = result.value.groups.map(value => makeBudgetGroup(value));
    const createdFringes = result.value.fringes.map(value => makeBudgetFringe(value));
    onConfirm({ groups: createdGroups, fringes: createdFringes });
  };
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      icon={icon}
      width={total > 1 || fringeCount > 0 ? 'max-w-lg' : 'max-w-md'}
      footer={
        <ModalFooter>
          <Button variant="subtle" onClick={onCancel}>Cancel</Button>
          <ModalFooterButton onClick={submit} disabled={readOnly}>
            {total === 1 ? (groupCount === 1 ? 'Create group' : 'Create fringe') : `Create ${total} items`}
          </ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="px-5 py-4 space-y-3 max-h-[min(64vh,560px)] overflow-y-auto scrollbar-custom" data-budget-create-form>
        <ErrorList errors={errors} />
        <form onSubmit={event => { event.preventDefault(); submit(); }}>
          {groupCount > 0 && (
            <section className="space-y-2" aria-label="New groups">
              {groupCount > 1 && <h3 className="text-[11px] font-semibold text-[color:var(--ui-text-muted)]">New groups</h3>}
              {groupDrafts.map((draft, index) => (
                <div key={index} className={groupCount > 1 ? 'rounded-lg border border-[var(--ui-border)] p-3' : ''}>
                  <GroupDraftFields
                    draft={draft}
                    onChange={next => setGroupDrafts(prev => prev.map((item, i) => (i === index ? next : item)))}
                    autoFocusName={index === 0 && groupCount > 0}
                    idPrefix={groupCount > 1 ? `Group ${index + 1}` : 'New'}
                  />
                </div>
              ))}
            </section>
          )}
          {fringeCount > 0 && (
            <section className={`space-y-2 ${groupCount > 0 ? 'mt-3' : ''}`} aria-label="New fringes">
              {fringeCount > 1 && <h3 className="text-[11px] font-semibold text-[color:var(--ui-text-muted)]">New fringes</h3>}
              {fringeDrafts.map((draft, index) => (
                <div key={index} className={fringeCount > 1 ? 'rounded-lg border border-[var(--ui-border)] p-3' : ''}>
                  <FringeDraftFields
                    draft={draft}
                    onChange={next => setFringeDrafts(prev => prev.map((item, i) => (i === index ? next : item)))}
                    units={units}
                    settingsPosting={settingsPosting}
                    autoFocusName={groupCount === 0 && index === 0}
                    idPrefix={fringeCount > 1 ? `Fringe ${index + 1}` : 'New'}
                  />
                </div>
              ))}
            </section>
          )}
          <button type="submit" className="sr-only" tabIndex={-1}>Create</button>
        </form>
      </div>
    </Modal>
  );
}

/** Shared edit modal for an existing group definition (shared Library fields;
 *  inclusion stays per version in the inspector / Budget sheet). */
export function BudgetGroupFormModal({
  open, group, groups, readOnly, onClose, onSave, onDelete,
}: {
  open: boolean;
  group: BudgetGroup;
  groups: readonly BudgetGroup[];
  readOnly: boolean;
  onClose: () => void;
  onSave: (patch: { name: string; color?: string; notes?: string }) => void;
  onDelete?: () => void;
}) {
  const [draft, setDraft] = React.useState<GroupDraft>(() => groupDraftFrom(group));
  const [errors, setErrors] = React.useState<string[]>([]);
  React.useEffect(() => {
    if (!open) return;
    setDraft(groupDraftFrom(group));
    setErrors([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, group.id, group.name, group.color, group.notes]);
  const submit = () => {
    if (readOnly) return;
    const result = validateGroupDraft(draft, groups, group.id);
    if (!result.ok || !result.value) { setErrors(result.errors || []); return; }
    setErrors([]);
    onSave(result.value);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Group — ${group.name}`}
      icon={<Palette className="w-3.5 h-3.5" />}
      width="max-w-md"
      footer={
        <ModalFooter>
          {onDelete && (
            <Button variant="subtle" className="text-red-600 mr-auto" onClick={onDelete} disabled={readOnly}>Delete group</Button>
          )}
          <Button variant="subtle" onClick={onClose}>Cancel</Button>
          <ModalFooterButton onClick={submit} disabled={readOnly}>Save group</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="px-5 py-4 space-y-3" data-budget-group-form>
        <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]">
          Shared Library details. Include or exclude this group per budget version from the Budget sheet.
        </p>
        <ErrorList errors={errors} />
        <form onSubmit={event => { event.preventDefault(); submit(); }}>
          <GroupDraftFields draft={draft} onChange={setDraft} autoFocusName idPrefix="Edit" />
          <button type="submit" className="sr-only" tabIndex={-1}>Save group</button>
        </form>
      </div>
    </Modal>
  );
}

/** Shared edit modal for an existing fringe definition. */
export function BudgetFringeFormModal({
  open, fringe, fringes, units, settingsPosting, readOnly, onClose, onSave,
}: {
  open: boolean;
  fringe: BudgetFringe;
  fringes: readonly BudgetFringe[];
  units: readonly BudgetUnit[];
  settingsPosting?: 'topsheet' | 'category' | 'account';
  readOnly: boolean;
  onClose: () => void;
  onSave: (patch: Omit<BudgetFringe, 'id'>) => void;
}) {
  const [draft, setDraft] = React.useState<FringeDraft>(() => fringeDraftFrom(fringe));
  const [errors, setErrors] = React.useState<string[]>([]);
  React.useEffect(() => {
    if (!open) return;
    setDraft(fringeDraftFrom(fringe));
    setErrors([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fringe.id, fringe.name, fringe.calc, fringe.percent, fringe.amountCents, fringe.cutoffCents, fringe.basisUnit, fringe.posting, fringe.notes, fringe.color]);
  const submit = () => {
    if (readOnly) return;
    const result = validateFringeDraft(draft, fringes, units, fringe.id);
    if (!result.ok || !result.value) { setErrors(result.errors || []); return; }
    setErrors([]);
    onSave(result.value);
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Fringe — ${fringe.name}`}
      icon={<Percent className="w-3.5 h-3.5" />}
      width="max-w-md"
      footer={
        <ModalFooter>
          <Button variant="subtle" onClick={onClose}>Cancel</Button>
          <ModalFooterButton onClick={submit} disabled={readOnly}>Save fringe</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="px-5 py-4 space-y-3 max-h-[min(64vh,560px)] overflow-y-auto scrollbar-custom" data-budget-fringe-form>
        <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]">
          Shared Library rate and cap. Assignment and calculated impact are shown per version and per line in the inspector.
        </p>
        <ErrorList errors={errors} />
        <form onSubmit={event => { event.preventDefault(); submit(); }}>
          <FringeDraftFields draft={draft} onChange={setDraft} units={units} settingsPosting={settingsPosting} autoFocusName idPrefix="Edit" />
          <button type="submit" className="sr-only" tabIndex={-1}>Save fringe</button>
        </form>
      </div>
    </Modal>
  );
}
