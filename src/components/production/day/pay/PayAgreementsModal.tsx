import React, { useMemo, useState } from 'react';
import { Handshake } from 'lucide-react';
import type { Project } from '../../../../types';
import type { PayRate, PaySettings } from '../../../../lib/payTypes';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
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

  return (
    <Modal
      open
      onClose={onClose}
      title="Pay agreements"
      icon={<Handshake className="h-3.5 w-3.5" />}
      width="max-w-2xl"
      footer={
        <ModalFooter>
          <ModalFooterButton onClick={onClose}>Done</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="space-y-3 px-5 py-4" data-pay-agreements-modal data-pay-agreements-locked={locked ? 'true' : 'false'}>
        <p className="text-xs text-[color:var(--ui-text-muted)]">
          Changes apply to new reports. Existing reports keep their original rates and profiles.
        </p>
        {locked && (
          <div
            className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-2.5 py-2 text-[11px] text-[color:var(--ui-text-muted)]"
            data-agreement-locked-note
          >
            View only — pay agreements are locked in this view.
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[color:var(--ui-border)] pb-3">
          <span className="text-xs font-semibold text-[color:var(--ui-text-strong)]">Department or person</span>
            <AgreementTargetPicker
              targets={targets}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />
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
          <p className="text-xs text-[color:var(--ui-text-muted)]" data-agreement-empty>
            Choose a department to set overtime rules, or a person to set their rate and overtime rules.
          </p>
        )}
      </div>
    </Modal>
  );
}

export default PayAgreementsModal;
