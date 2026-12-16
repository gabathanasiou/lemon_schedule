import React, { useMemo, useState } from 'react';
import { Handshake } from 'lucide-react';
import type { Project } from '../../../../types';
import type { PayRate, PaySettings } from '../../../../lib/payTypes';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
import Button from '../../../Button';
import { AgreementTargetPicker } from './AgreementTargetPicker';
import { AgreementEditor } from './AgreementEditor';
import {
  buildAgreementTargets, isValidAgreementSettings, setDepartmentProfile,
  setPersonProfile, setPersonRate, type AgreementTarget,
} from './AgreementModel';

export interface PayAgreementsModalProps {
  project: Project;
  settings: PaySettings;
  locked: boolean;
  onChange: (value: PaySettings) => void;
  onClose: () => void;
}

/**
 * Pay agreements manager (RM-361 wave 3, plan §7): assign ACTIVE overtime
 * profiles to departments or individuals (`crew:<personId>` / `cast:<boardId>`),
 * add an optional explicit personal rate (hour/day/flat, base currency FX 1 or
 * linked Budget FX) and show the linked Budget rate's amount/source. Clearing
 * a profile or rate falls back to inherit. Retired profiles stay visible when
 * referenced but are never newly selectable. Changes are defaults for future
 * report snapshots only — confirmed reports keep captured terms and Budget is
 * never rewritten. Money stays out of ordinary production prints.
 */
export function PayAgreementsModal({
  project, settings, locked, onChange, onClose,
}: PayAgreementsModalProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const pickerRef = React.useRef<HTMLDivElement>(null);
  const targets = useMemo(() => buildAgreementTargets(project, settings), [project, settings]);
  const selected = targets.find(target => target.id === selectedId) ?? null;

  const emit = (next: PaySettings) => {
    if (locked || !isValidAgreementSettings(next)) return;
    onChange(next);
  };

  const handleSetProfile = (target: AgreementTarget, profileId: string | null) => {
    if (locked) return;
    const next = target.kind === 'department'
      ? setDepartmentProfile(settings, target.settingsKey, profileId)
      : setPersonProfile(settings, target.settingsKey, profileId);
    emit(next);
  };

  const handleSetRate = (target: AgreementTarget, rate: PayRate | null) => {
    if (locked || target.kind === 'department') return;
    emit(setPersonRate(settings, target.settingsKey, rate));
  };

  const departmentCount = Object.keys(settings.departments || {}).length;
  const peopleAgreements = Object.values(settings.people || {}).filter(assignment =>
    Boolean(assignment?.profileId || assignment?.rate)).length;

  return (
    <Modal
      open
      onClose={onClose}
      title="Pay agreements"
      icon={<Handshake className="h-3.5 w-3.5" />}
      width="max-w-3xl"
      footer={
        <ModalFooter>
          <ModalFooterButton onClick={onClose}>Done</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="space-y-3 px-5 py-4" data-pay-agreements-modal data-pay-agreements-locked={locked ? 'true' : 'false'}>
        <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
          Future-capture defaults for a department or person. Confirmed reports keep their captured terms; ordinary prints omit money.
        </p>
        {locked && (
          <div
            className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-2.5 py-2 text-[11px] text-[color:var(--ui-text-muted)]"
            data-agreement-locked-note
          >
            View only — pay agreements are locked in this view.
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div ref={pickerRef} className="min-w-0 flex-1">
            <AgreementTargetPicker
              targets={targets}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
          </div>
          <span className="shrink-0 text-[10px] tabular-nums text-[color:var(--ui-text-faint)]" data-agreement-counts>
            {departmentCount} department{departmentCount === 1 ? '' : 's'} · {peopleAgreements} individual{peopleAgreements === 1 ? '' : 's'}
          </span>
        </div>

        {selected ? (
          <AgreementEditor
            key={selected.id}
            project={project}
            settings={settings}
            target={selected}
            locked={locked}
            onSetProfile={profileId => handleSetProfile(selected, profileId)}
            onSetRate={rate => handleSetRate(selected, rate)}
          />
        ) : (
          <div className="flex min-w-0 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-[color:var(--ui-border)] px-4 py-6 text-center text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]" data-agreement-empty>
            <span>No department or person selected. Pick one to set their overtime profile and personal rate.</span>
            <Button
              variant="outline"
              size="minimal"
              onClick={() => pickerRef.current?.querySelector<HTMLButtonElement>('button')?.click()}
              data-agreement-empty-pick
            >
              Choose department or person
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}

export default PayAgreementsModal;
