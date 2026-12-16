import React from 'react';
import { Archive, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { TB_INPUT } from '@gabriel/ui-kit';
import type { PayProfile, PaySettings } from '../../../../lib/payTypes';
import { CommitInput } from '../../../CommitInput';
import Checkbox from '../../../Checkbox';
import Button from '../../../Button';
import { SettingSelect } from '../../../budget/SettingSelect';
import { InspectorGroupCard, InspectorRow, InspectorSection, InspectorSurfaceContext } from '../../../inspector';
import { ProfilePreview } from './ProfilePreview';
import {
  ProfileNumberField, formatMinutes, formatMinutesAsHours, parseHoursText, parseMinutesText,
  parseMultiplierText, profileUsageCounts, usageLabel,
} from './ProfileFields';

const LABEL_WIDTH = '5.5rem';
const STAGE_OPTIONS = [
  { v: 'call', l: 'Call' },
  { v: 'arrival', l: 'Arrival' },
];

function isDefaultProfile(profile: PayProfile): boolean {
  return profile.id === 'crew' || profile.id === 'cast';
}

function profileRole(profile: PayProfile): string {
  if (profile.id === 'crew') return 'Crew default';
  if (profile.id === 'cast') return 'Cast default';
  return 'Custom profile';
}

/**
 * Right-hand editor for one overtime profile. Every field commits on blur /
 * Enter into the parent's settings patch; a retired or locked profile is kept
 * visible read-only so its historic terms can always be inspected.
 */
export function ProfileEditor({
  profile, settings, locked, onChange, onRetire, onRestore,
}: {
  profile: PayProfile;
  settings: PaySettings;
  locked: boolean;
  onChange: (patch: Partial<PayProfile>) => void;
  onRetire: () => void;
  onRestore: () => void;
}) {
  const readOnly = locked || !!profile.retired;
  const usage = profileUsageCounts(settings, profile.id);
  const usageCount = usage.departments + usage.people;
  const stageOptions = STAGE_OPTIONS.some(option => option.v === profile.startStage)
    ? STAGE_OPTIONS
    : [...STAGE_OPTIONS, { v: profile.startStage, l: profile.startStage }];

  const setTier = (index: number, patch: Partial<PayProfile['tiers'][number]>) => {
    onChange({ tiers: profile.tiers.map((tier, i) => (i === index ? { ...tier, ...patch } : tier)) });
  };
  const addTier = () => {
    const last = profile.tiers[profile.tiers.length - 1];
    onChange({
      tiers: [
        ...profile.tiers,
        {
          afterMinutes: last ? last.afterMinutes + 120 : profile.dayMinutes,
          multiplier: last ? Math.max(2, last.multiplier) : 1.5,
        },
      ],
    });
  };
  const removeTier = (index: number) => {
    if (profile.tiers.length <= 1) return;
    onChange({ tiers: profile.tiers.filter((_, i) => i !== index) });
  };

  return (
    <InspectorSurfaceContext.Provider value="panel">
      <div className="min-w-0 flex-1 space-y-3" data-pay-profile-editor={profile.id}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-xs font-semibold text-[color:var(--ui-text-strong)]" data-pay-profile-title>
              {profile.name}
            </h3>
            <p className="text-[10px] text-[color:var(--ui-text-muted)]">
              {profileRole(profile)} · ID <span className="font-mono">{profile.id}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {profile.retired ? (
              <Button
                variant="outline"
                size="minimal"
                onClick={onRestore}
                disabled={locked}
                title="Restore this profile for future assignments"
                data-pay-profile-restore
              >
                <RotateCcw className="h-3 w-3" /> Restore
              </Button>
            ) : !isDefaultProfile(profile) && (
              <Button
                variant="outline"
                size="minimal"
                onClick={onRetire}
                disabled={locked}
                title="Retire this profile — existing references and historical snapshots stay intact"
                data-pay-profile-retire
              >
                <Archive className="h-3 w-3" /> Retire
              </Button>
            )}
          </div>
        </div>

        <div
          className={`rounded-md border px-2.5 py-2 text-[10px] leading-relaxed ${
            profile.retired
              ? 'border-[color:var(--ui-border)] bg-[var(--ui-card-band)] text-[color:var(--ui-text-muted)]'
              : 'border-[color:var(--ui-border)] bg-[var(--ui-card-band)] text-[color:var(--ui-text-muted)]'
          }`}
          data-pay-affected-counts
        >
          {profile.retired
            ? `Retired terms stay in historical snapshots${usageCount > 0 ? ` and remain referenced by ${usageLabel(usage).toLowerCase()}` : ''}. Restore to make this profile selectable again.`
            : `Terms apply to future calculations only — confirmed reports and snapshots keep the terms they captured. ${
              usageCount > 0 ? `Currently affects ${usageLabel(usage)}.` : 'No department or person settings reference it yet.'
            }`}
        </div>

        <InspectorGroupCard label="General">
          <InspectorSection label="Paid terms">
            <InspectorRow label="Name" labelWidth={LABEL_WIDTH}>
              <CommitInput
                value={profile.name}
                readOnly={readOnly}
                ariaLabel="Profile name"
                className={`${TB_INPUT} w-full max-w-56`}
                onCommit={value => {
                  const trimmed = value.trim();
                  if (trimmed && trimmed !== profile.name) onChange({ name: trimmed });
                }}
              />
            </InspectorRow>
            <InspectorRow label="Paid day" labelWidth={LABEL_WIDTH}>
              <ProfileNumberField
                label="Paid day hours"
                value={profile.dayMinutes}
                format={formatMinutesAsHours}
                parse={text => {
                  const parsed = parseHoursText(text, { label: 'paid day hours' });
                  if (!parsed.ok) return parsed;
                  const minutes = parsed.value as number;
                  const first = profile.tiers[0];
                  if (first && minutes > first.afterMinutes) {
                    return {
                      ok: false,
                      error: `Cannot exceed the first overtime threshold (${formatMinutesAsHours(first.afterMinutes)}h).`,
                    };
                  }
                  return { ok: true, value: minutes };
                }}
                onCommit={minutes => onChange({ dayMinutes: minutes })}
                readOnly={readOnly}
                suffix="h"
                width="w-20"
              />
            </InspectorRow>
            <InspectorRow label="Guarantee" labelWidth={LABEL_WIDTH}>
              <ProfileNumberField
                label="Guarantee hours"
                value={profile.guaranteeMinutes}
                format={formatMinutesAsHours}
                parse={text => parseHoursText(text, { optional: true, label: 'guarantee hours' })}
                onCommit={minutes => onChange({ guaranteeMinutes: minutes })}
                readOnly={readOnly}
                placeholder="Use paid day"
                suffix="h"
                width="w-20"
              />
            </InspectorRow>
            <InspectorRow label="Start stage" labelWidth={LABEL_WIDTH}>
              <span className="w-36">
                <SettingSelect
                  value={profile.startStage}
                  options={stageOptions}
                  onChange={value => onChange({ startStage: value })}
                  disabled={readOnly}
                  ariaLabel="Paid start stage"
                />
              </span>
            </InspectorRow>
            <InspectorRow label="Paid breaks" labelWidth={LABEL_WIDTH}>
              <Checkbox
                checked={profile.paidBreaks}
                onChange={checked => onChange({ paidBreaks: checked })}
                disabled={readOnly}
                label="Paid breaks stay paid"
                variant="plain"
              />
            </InspectorRow>
          </InspectorSection>
        </InspectorGroupCard>

        <InspectorGroupCard label="Overtime">
          <InspectorSection label="Tiers">
            <InspectorRow label="Tiers" labelWidth={LABEL_WIDTH} tall>
              <div className="flex min-w-0 flex-col gap-1.5">
                <span className="text-[10px] text-[color:var(--ui-text-faint)]">
                  After hours → multiplier. Thresholds must not start before the paid day or overlap.
                </span>
                {profile.tiers.map((tier, index) => {
                  const previous = index > 0 ? profile.tiers[index - 1].afterMinutes : null;
                  const next = index + 1 < profile.tiers.length ? profile.tiers[index + 1].afterMinutes : null;
                  return (
                    <div key={`tier-${index}`} className="flex flex-wrap items-start gap-1.5">
                      <ProfileNumberField
                        label={`Tier ${index + 1} after hours`}
                        value={tier.afterMinutes}
                        format={formatMinutesAsHours}
                        parse={text => {
                          const parsed = parseHoursText(text, { label: `tier ${index + 1} threshold` });
                          if (!parsed.ok) return parsed;
                          const minutes = parsed.value as number;
                          if (minutes < profile.dayMinutes) {
                            return {
                              ok: false,
                              error: `Must be at least the paid day (${formatMinutesAsHours(profile.dayMinutes)}h).`,
                            };
                          }
                          if (previous !== null && minutes <= previous) {
                            return { ok: false, error: `Must be after ${formatMinutesAsHours(previous)}h.` };
                          }
                          if (next !== null && minutes >= next) {
                            return { ok: false, error: `Must be before ${formatMinutesAsHours(next)}h.` };
                          }
                          return { ok: true, value: minutes };
                        }}
                        onCommit={minutes => setTier(index, { afterMinutes: minutes })}
                        readOnly={readOnly}
                        suffix="h"
                        width="w-16"
                      />
                      <span className="pt-1 text-[10px] text-[color:var(--ui-text-faint)]">×</span>
                      <ProfileNumberField
                        label={`Tier ${index + 1} multiplier`}
                        value={tier.multiplier}
                        format={value => String(value)}
                        parse={parseMultiplierText}
                        onCommit={multiplier => setTier(index, { multiplier })}
                        readOnly={readOnly}
                        width="w-14"
                      />
                      {!readOnly && profile.tiers.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeTier(index)}
                          className="mt-0.5 rounded p-1 text-[color:var(--ui-text-faint)] transition-colors hover:bg-[var(--ui-card-hover)] hover:text-[color:var(--ui-danger-text)]"
                          title={`Remove tier ${index + 1}`}
                          aria-label={`Remove tier ${index + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
                {!readOnly && (
                  <Button
                    variant="subtle"
                    size="minimal"
                    className="self-start"
                    onClick={addTier}
                    title="Add an overtime tier"
                    data-pay-tier-add
                  >
                    <Plus className="h-3 w-3" /> Add tier
                  </Button>
                )}
                {profile.tiers.length === 0 && (
                  <p className="text-[10px] text-[color:var(--ui-text-muted)]">Add a tier to calculate overtime.</p>
                )}
              </div>
            </InspectorRow>
            <InspectorRow label="Rounding" labelWidth={LABEL_WIDTH}>
              <ProfileNumberField
                label="Overtime rounding minutes"
                value={profile.roundMinutes}
                format={formatMinutes}
                parse={text => parseMinutesText(text, { label: 'rounding minutes' })}
                onCommit={minutes => onChange({ roundMinutes: minutes })}
                readOnly={readOnly}
                suffix="min"
                width="w-16"
              />
            </InspectorRow>
            <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]">
              Overtime is rounded up once to this increment; changing a tier threshold never changes the day-rate divisor.
            </p>
          </InspectorSection>
        </InspectorGroupCard>

        <InspectorGroupCard label="Turnaround">
          <InspectorSection label="Rest">
            <InspectorRow label="Minimum rest" labelWidth={LABEL_WIDTH}>
              <ProfileNumberField
                label="Minimum rest hours"
                value={profile.minimumRestMinutes}
                format={formatMinutesAsHours}
                parse={text => parseHoursText(text, { optional: true, label: 'minimum rest hours' })}
                onCommit={minutes => onChange({ minimumRestMinutes: minutes })}
                readOnly={readOnly}
                placeholder="No minimum"
                suffix="h"
                width="w-20"
              />
            </InspectorRow>
            <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-faint)]" data-pay-profile-rest-hint>
              Optional. When set, the Daily Report compares each reported wrap with that person&rsquo;s next planned call on a later day and shows a live shortfall warning.
              Leave blank for no minimum — no statutory rest rule is applied.
            </p>
          </InspectorSection>
        </InspectorGroupCard>

        <InspectorGroupCard label="Worked example">
          <div className="rounded-[var(--ui-radius-btn)] border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] p-3">
            <ProfilePreview profile={profile} />
          </div>
        </InspectorGroupCard>
      </div>
    </InspectorSurfaceContext.Provider>
  );
}
