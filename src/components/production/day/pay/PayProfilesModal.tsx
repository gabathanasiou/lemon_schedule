import React, { useState } from 'react';
import { Clock } from 'lucide-react';
import type { PayProfile, PaySettings } from '../../../../lib/payTypes';
import { isPaySettings } from '../../../../lib/payProfiles';
import Modal, { ModalFooter } from '../../../Modal';
import ModalFooterButton from '../../../ModalFooterButton';
import { ProfileList } from './ProfileList';
import { ProfileEditor } from './ProfileEditor';

/** Fresh custom profile seeded from the crew default (or a neutral starter). */
function makeCustomProfile(profiles: PayProfile[]): PayProfile {
  const ids = new Set(profiles.map(profile => profile.id));
  const names = new Set(profiles.map(profile => profile.name.trim().toLowerCase()));
  let n = 1;
  while (ids.has(`custom-${n}`) || names.has(`custom profile ${n}`)) n += 1;
  const source = profiles.find(profile => profile.id === 'crew');
  const dayMinutes = source?.dayMinutes ?? 600;
  const sourceTiers = source?.tiers.length
    ? source.tiers
    : [
        { afterMinutes: dayMinutes, multiplier: 1.5 },
        { afterMinutes: dayMinutes + 120, multiplier: 2 },
      ];
  return {
    id: `custom-${n}`,
    name: `Custom profile ${n}`,
    dayMinutes,
    tiers: sourceTiers.map(tier => ({ ...tier })),
    roundMinutes: source?.roundMinutes ?? 1,
    paidBreaks: source?.paidBreaks ?? false,
    startStage: source?.startStage ?? 'call',
  };
}

/**
 * Overtime profile manager (RM-361 wave 3, plan §7) — the one maintenance
 * surface for project pay terms, opened from Budget → Library → Overtime and
 * the Daily Report settings. Crew and Cast defaults are selectable built-ins;
 * custom profiles can be created and retired. Every edit commits on blur into
 * `onChange`; retired profiles stay in settings so historic references remain
 * readable, and no change rewrites terms already captured by a report.
 */
export function PayProfilesModal({
  settings, onChange, onClose, locked, initialProfileId,
}: {
  settings: PaySettings;
  onChange: (settings: PaySettings) => void;
  onClose: () => void;
  locked: boolean;
  /** Optional opener preference (e.g. the Library's Crew vs Cast card). */
  initialProfileId?: string;
}) {
  const fallbackId = settings.profiles.some(profile => profile.id === 'crew')
    ? 'crew'
    : (settings.profiles[0]?.id ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(() => (
    initialProfileId && settings.profiles.some(profile => profile.id === initialProfileId)
      ? initialProfileId
      : fallbackId
  ));
  const selected = settings.profiles.find(profile => profile.id === selectedId)
    ?? settings.profiles.find(profile => profile.id === fallbackId)
    ?? settings.profiles[0]
    ?? null;
  const effectiveSelectedId = selected?.id ?? null;

  const emit = (next: PaySettings) => {
    if (locked || !isPaySettings(next)) return;
    onChange(next);
  };

  const updateProfile = (patch: Partial<PayProfile>) => {
    if (!selected || locked || selected.retired) return;
    const nextProfile: PayProfile = { ...selected, ...patch };
    if (Object.prototype.hasOwnProperty.call(patch, 'guaranteeMinutes') && patch.guaranteeMinutes === undefined) {
      delete nextProfile.guaranteeMinutes;
    }
    emit({
      ...settings,
      profiles: settings.profiles.map(profile => (profile.id === selected.id ? nextProfile : profile)),
    });
  };

  const addProfile = () => {
    if (locked) return;
    const profile = makeCustomProfile(settings.profiles);
    emit({ ...settings, profiles: [...settings.profiles, profile] });
    setSelectedId(profile.id);
  };

  const retireProfile = () => {
    if (!selected || locked || selected.id === 'crew' || selected.id === 'cast') return;
    emit({
      ...settings,
      profiles: settings.profiles.map(profile => (
        profile.id === selected.id ? { ...profile, retired: true } : profile
      )),
    });
  };

  const restoreProfile = () => {
    if (!selected || locked) return;
    emit({
      ...settings,
      profiles: settings.profiles.map(profile => {
        if (profile.id !== selected.id) return profile;
        const restored = { ...profile };
        delete restored.retired;
        return restored;
      }),
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Overtime profiles"
      icon={<Clock className="h-3.5 w-3.5" />}
      width="max-w-3xl"
      footer={
        <ModalFooter>
          <ModalFooterButton onClick={onClose}>Done</ModalFooterButton>
        </ModalFooter>
      }
    >
      <div className="space-y-3 px-5 py-4" data-pay-profiles-modal>
        <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
          Crew and Cast defaults set the terms for new assignments; custom profiles cover individual agreements.
          Edits commit when you leave a field, apply to future calculations only, and never rewrite a confirmed
          report or snapshot. Retire referenced terms instead of deleting them.
        </p>
        <div className="flex min-w-0 flex-col gap-4 sm:flex-row">
          <ProfileList
            settings={settings}
            selectedId={effectiveSelectedId}
            onSelect={setSelectedId}
            onAdd={addProfile}
            locked={locked}
          />
          {selected ? (
            <ProfileEditor
              profile={selected}
              settings={settings}
              locked={locked}
              onChange={updateProfile}
              onRetire={retireProfile}
              onRestore={restoreProfile}
            />
          ) : (
            <div className="flex min-w-0 flex-1 items-center justify-center rounded-lg border border-dashed border-[color:var(--ui-border)] px-4 py-8 text-center text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
              No overtime profiles yet. Use New to create the first profile.
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
