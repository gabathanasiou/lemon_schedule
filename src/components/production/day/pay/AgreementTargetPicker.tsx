import React, { useMemo } from 'react';
import { SearchMenu } from '@gabriel/ui-kit';
import type { SearchMenuGroup, SearchMenuItem } from '@gabriel/ui-kit';
import { groupLabelOf, type AgreementTarget } from './AgreementModel';

/**
 * Searchable assignment picker for the pay agreements manager: departments
 * first, then crew grouped by department, then cast (Board ID as string).
 * A thin adapter over the kit SearchMenu — never a second search control.
 */
export function AgreementTargetPicker({
  targets,
  selectedId,
  locked,
  onSelect,
}: {
  targets: AgreementTarget[];
  selectedId: string | null;
  locked: boolean;
  onSelect: (id: string) => void;
}) {
  const { items, groups } = useMemo(() => {
    const items: SearchMenuItem[] = targets.map(target => ({
      id: target.id,
      label: target.label,
      group: target.groupKey,
      detail: target.detail,
      disabled: locked,
      keywords: [target.settingsKey, target.detail, target.personId, target.roleKey]
        .filter(Boolean)
        .join(' '),
      fields: target.kind === 'cast' && target.personId
        ? [{ label: 'Board ID', value: target.personId }]
        : undefined,
    }));
    const order: string[] = [];
    for (const target of targets) {
      if (!order.includes(target.groupKey)) order.push(target.groupKey);
    }
    const groups: SearchMenuGroup[] = order.map(key => ({
      key,
      label: groupLabelOf(targets.find(t => t.groupKey === key)!),
      count: targets.filter(t => t.groupKey === key).length,
    }));
    return { items, groups };
  }, [targets, locked]);

  const selected = targets.find(target => target.id === selectedId);
  return (
    <div className="min-w-0" data-agreement-target-picker>
      <SearchMenu
        mode="expandable"
        triggerVariant="outline"
        items={items}
        groups={groups}
        selectedId={selectedId ?? undefined}
        triggerLabel={selected ? selected.label : 'Choose department or person…'}
        placeholder="Search departments, crew or cast…"
        collapsedWidth={260}
        expandedWidth={340}
        panelWidth={380}
        panelMinWidth={300}
        expandableGroups
        groupExpandMode="single"
        emptyTitle="No matching department or person"
        emptyHint="Try a name, role, department or Board ID."
        onSelect={item => {
          if (locked) return;
          onSelect(item.id);
        }}
      />
    </div>
  );
}
