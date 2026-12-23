import React, { useMemo } from 'react';
import { SearchMenu, useKitTheme } from '@gabriel/ui-kit';
import type { SearchMenuItem } from '@gabriel/ui-kit';
import type { PayProfile, PaySettings } from '../../../../lib/payTypes';
import Button from '../../../Button';
import { activeProfiles, findProfile } from './AgreementModel';
import { formatDuration } from '../../../../lib/utils';

function defaultBadge(profile: PayProfile): string | null {
  if (profile.id === 'crew') return 'Crew default';
  if (profile.id === 'cast') return 'Cast default';
  return null;
}

function profileDetail(profile: PayProfile, current: boolean): string {
  const parts: string[] = [];
  if (profile.retired) parts.push(current ? 'Retired · current agreement' : 'Retired');
  const badge = defaultBadge(profile);
  if (badge) parts.push(badge);
  else if (!profile.retired) parts.push(`${Number((profile.dayMinutes / 60).toFixed(2))}h day`);
  return parts.join(' · ');
}

/**
 * Profile picker for one target. Only ACTIVE profiles are assignable; a
 * retired profile already referenced by this target stays visible so its
 * historical terms can be inspected and replaced or cleared to inherit.
 */
export function AgreementProfilePicker({
  settings,
  currentProfileId,
  resolved,
  locked,
  onPick,
  onClear,
}: {
  settings: PaySettings;
  currentProfileId?: string;
  resolved: { profile: PayProfile; source: string };
  locked: boolean;
  onPick: (profileId: string) => void;
  onClear: () => void;
}) {
  const current = findProfile(settings, currentProfileId);
  const theme = useKitTheme()?.mode;
  const items = useMemo<SearchMenuItem[]>(() => {
    const active = activeProfiles(settings);
    const list = [...active];
    if (current?.retired && !list.some(profile => profile.id === current.id)) list.push(current);
    return list.map(profile => ({
      id: profile.id,
      label: profile.name,
      detail: profileDetail(profile, profile.id === currentProfileId),
      disabled: locked || !!profile.retired,
      keywords: defaultBadge(profile) || undefined,
    }));
  }, [settings, current, currentProfileId, locked]);

  const triggerLabel = current
    ? `${current.name}${current.retired ? ' (retired)' : ''}`
    : `${resolved.profile.name} (inherited)`;

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <div className="min-w-0" data-agreement-profile-picker>
          <SearchMenu
            theme={theme}
            mode="expandable"
            triggerVariant="outline"
            items={items}
            browseAll
            selectedId={current?.id}
            triggerLabel={triggerLabel}
            placeholder="Search active overtime profiles…"
            collapsedWidth={240}
            expandedWidth={280}
            panelWidth={300}
            panelMinWidth={240}
            emptyTitle="No active overtime profiles"
            emptyHint="Create or restore a profile in Overtime Profiles first."
            onSelect={item => {
              if (locked || item.disabled) return;
              const picked = settings.profiles.find(profile => profile.id === item.id);
              if (!picked || picked.retired) return;
              onPick(picked.id);
            }}
          />
        </div>
        {currentProfileId && (
          <Button
            variant="outline"
            size="minimal"
            onClick={onClear}
            disabled={locked}
            title="Remove the profile override so this inherits from the level above"
            data-agreement-profile-clear
          >
            Use default
          </Button>
        )}
      </div>
      <p className="text-xs text-[color:var(--ui-text-muted)]" data-agreement-profile-effective>
        {formatDuration(resolved.profile.dayMinutes)} day · {resolved.source}
        {current?.retired && (
          <span className="block text-amber-600">
            This profile is retired. Existing agreements keep it until you choose an active profile or clear to inherit.
          </span>
        )}
      </p>
    </div>
  );
}
