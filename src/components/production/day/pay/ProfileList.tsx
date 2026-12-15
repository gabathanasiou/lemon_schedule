import React from 'react';
import { Plus } from 'lucide-react';
import type { PayProfile, PaySettings } from '../../../../lib/payTypes';
import Button from '../../../Button';
import { profileUsageCounts } from './ProfileFields';

function defaultBadge(profile: PayProfile): string | null {
  if (profile.id === 'crew') return 'Crew default';
  if (profile.id === 'cast') return 'Cast default';
  return null;
}

/**
 * Left rail of the overtime-profile manager: the built-in crew/cast defaults
 * plus custom profiles, with the number of department/person settings that
 * still reference each one. Retired profiles stay listed so history and
 * references remain visible.
 */
export function ProfileList({
  settings, selectedId, onSelect, onAdd, locked,
}: {
  settings: PaySettings;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
  locked: boolean;
}) {
  const activeCount = settings.profiles.filter(profile => !profile.retired).length;
  const retiredCount = settings.profiles.length - activeCount;
  return (
    <aside className="flex min-w-0 flex-col gap-2 sm:w-56 sm:shrink-0" aria-label="Overtime profiles">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div className="min-w-0">
          <h3 className="text-[11px] font-semibold uppercase tracking-wide text-[color:var(--ui-text)]">Profiles</h3>
          <p className="text-[10px] text-[color:var(--ui-text-faint)]" data-pay-profile-counts>
            {activeCount} active{retiredCount > 0 ? ` · ${retiredCount} retired` : ''}
          </p>
        </div>
        <Button
          variant="outline"
          size="minimal"
          onClick={onAdd}
          disabled={locked}
          title="Create a custom overtime profile"
          data-pay-profile-add
        >
          <Plus className="h-3 w-3" /> New
        </Button>
      </div>

      <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] p-1 sm:max-h-none sm:flex-1">
        {settings.profiles.length === 0 && (
          <p className="px-2 py-3 text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]">
            No profiles yet. Create one to set the overtime terms.
          </p>
        )}
        {settings.profiles.map(profile => {
          const selected = profile.id === selectedId;
          const usage = profileUsageCounts(settings, profile.id);
          const badge = defaultBadge(profile);
          const refs = usage.departments + usage.people;
          return (
            <button
              key={profile.id}
              type="button"
              onClick={() => onSelect(profile.id)}
              aria-pressed={selected}
              data-pay-profile-row={profile.id}
              className={`w-full rounded-md border px-2 py-1.5 text-left transition-colors ${
                selected
                  ? 'border-[color:var(--ui-accent-focus)] bg-[var(--ui-card-hover)]'
                  : 'border-transparent hover:bg-[var(--ui-card-hover)]'
              } ${profile.retired ? 'opacity-70' : ''}`}
            >
              <span className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-[color:var(--ui-text-strong)]">
                  {profile.name}
                </span>
                {profile.retired && (
                  <span className="shrink-0 rounded border border-[color:var(--ui-border)] px-1 py-0.5 text-[8px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-faint)]">
                    Retired
                  </span>
                )}
              </span>
              {badge && (
                <span className="mt-0.5 block text-[9px] font-semibold uppercase tracking-wide text-[color:var(--ui-text-muted)]">
                  {badge}
                </span>
              )}
              <span className="mt-0.5 block text-[10px] tabular-nums text-[color:var(--ui-text-faint)]">
                {refs > 0 ? `${usage.departments} dept · ${usage.people} ${usage.people === 1 ? 'person' : 'people'}` : 'Unassigned'}
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
