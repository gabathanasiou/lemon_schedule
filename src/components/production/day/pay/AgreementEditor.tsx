import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import type { Project } from '../../../../types';
import type { PayRate, PaySettings } from '../../../../lib/payTypes';
import Button from '../../../Button';
import {
  InspectorGroupCard, InspectorRow, InspectorSection, InspectorSurfaceContext,
} from '../../../inspector';
import { AgreementProfilePicker } from './AgreementProfilePicker';
import { AgreementLinkedRate } from './AgreementLinkedRate';
import { AgreementRateFields } from './AgreementRateFields';
import {
  currentProfileIdOf, currentRateOf, defaultPersonalRate, linkedBudgetRateOf,
  resolvedProfileOf, type AgreementTarget,
} from './AgreementModel';

const LABEL_WIDTH = '4.5rem';

/**
 * Editor for one selected department or person agreement: active-profile
 * assignment, clear-to-inherit, linked Budget rate readout and an optional
 * explicit personal rate (hour/day/flat with base FX 1 or inherited Budget FX).
 */
export function AgreementEditor({
  project,
  settings,
  target,
  locked,
  onSetProfile,
  onSetRate,
}: {
  project: Project;
  settings: PaySettings;
  target: AgreementTarget;
  locked: boolean;
  onSetProfile: (profileId: string | null) => void;
  onSetRate: (rate: PayRate | null) => void;
}) {
  const currentProfileId = currentProfileIdOf(settings, target);
  const resolved = resolvedProfileOf(settings, target);
  const rate = currentRateOf(settings, target);
  const linked = linkedBudgetRateOf(project, target);
  const isIndividual = target.kind !== 'department';
  // "Add personal rate" opens an unsaved draft; nothing is written until the
  // user commits a valid amount or explicitly chooses unpaid (0).
  const [draft, setDraft] = useState<PayRate | null>(null);

  return (
    <InspectorSurfaceContext.Provider value="panel">
      <div className="min-w-0 space-y-3" data-agreement-editor={target.id} data-agreement-kind={target.kind}>
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[color:var(--ui-border)] pb-2">
          <div className="min-w-0">
            <h3 className="truncate text-xs font-semibold text-[color:var(--ui-text-strong)]" data-agreement-target-title>
              {target.label}
            </h3>
            <p className="text-[10px] text-[color:var(--ui-text-muted)]">
              {target.detail}
              {target.kind === 'department' ? ' agreement' : ' · individual agreement'}
            </p>
          </div>
          <span
            className="inline-flex shrink-0 items-center rounded-full border border-[color:var(--ui-border)] bg-[var(--ui-panel-bg)] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-muted)]"
            data-agreement-status={currentProfileId || rate ? 'agreement' : 'inherited'}
          >
            {currentProfileId || rate ? 'Agreement' : 'Inherited'}
          </span>
        </div>

        {target.stale && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[10px] leading-relaxed text-amber-600" data-agreement-stale>
            This key is no longer in the project roster. Its stored terms remain visible so they can be cleared to inherit.
          </p>
        )}

        <InspectorGroupCard label="Overtime profile">
          <InspectorSection label={target.kind === 'department' ? 'Department agreement' : 'Individual agreement'}>
            <InspectorRow label="Profile" labelWidth={LABEL_WIDTH} tall>
              <AgreementProfilePicker
                settings={settings}
                currentProfileId={currentProfileId}
                resolved={resolved}
                locked={locked}
                onPick={profileId => onSetProfile(profileId)}
                onClear={() => onSetProfile(null)}
              />
            </InspectorRow>
          </InspectorSection>
        </InspectorGroupCard>

        {isIndividual ? (
          <InspectorGroupCard label="Pay rate">
            <InspectorSection label="Linked Budget rate">
              {target.stale ? (
                <p className="text-[11px] leading-relaxed text-[color:var(--ui-text-muted)]">
                  No linked Budget rate can be resolved for a roster-missing person.
                </p>
              ) : (
                <AgreementLinkedRate project={project} target={target} />
              )}
            </InspectorSection>
            <InspectorSection label="Personal rate">
              {rate ? (
                <AgreementRateFields
                  project={project}
                  rate={rate}
                  linked={linked?.rate}
                  locked={locked}
                  onChange={next => onSetRate(next)}
                  onClear={() => onSetRate(null)}
                />
              ) : draft ? (
                <div className="flex min-w-0 flex-col gap-2" data-agreement-rate-draft>
                  <AgreementRateFields
                    project={project}
                    rate={draft}
                    linked={linked?.rate}
                    locked={locked}
                    clearLabel="Cancel"
                    onChange={next => {
                      if (locked) return;
                      setDraft(next);
                      if (next.cents > 0) {
                        onSetRate(next);
                        setDraft(null);
                      }
                    }}
                    onMarkUnpaid={() => {
                      if (locked) return;
                      onSetRate({ ...draft, cents: 0 });
                      setDraft(null);
                    }}
                    onClear={() => setDraft(null)}
                  />
                  <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]" data-agreement-rate-draft-note>
                    Not saved yet — enter an amount, or choose Save as unpaid (0), to create the personal rate. Nothing is saved by opening this form.
                  </p>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="minimal"
                    disabled={locked}
                    onClick={() => setDraft(defaultPersonalRate(project, linked?.rate))}
                    title="Add an explicit individual agreement rate"
                    data-agreement-rate-add
                  >
                    <Plus className="h-3 w-3" /> Add personal rate
                  </Button>
                  <p className="text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]">
                    No personal rate · the linked Budget rate applies. Missing both is flagged on the report, never treated as unpaid.
                  </p>
                </div>
              )}
            </InspectorSection>
          </InspectorGroupCard>
        ) : (
          <p className="rounded-md border border-[color:var(--ui-border)] bg-[var(--ui-card-band)] px-2.5 py-2 text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]" data-agreement-dept-note>
            Applies to crew in {target.label} who have no individual profile override. Personal rates are set per person.
          </p>
        )}
      </div>
    </InspectorSurfaceContext.Provider>
  );
}
