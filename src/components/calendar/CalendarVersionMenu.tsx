import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useProject } from '../../store';
import { generateUUID } from '../../lib/utils';
import { useDialog } from '../Dialog';
import { ItemManagerDropdown } from '../DropdownMenu';
import Button from '../Button';

export function CalendarVersionMenu() {
  const { state, dispatch, locked, activeCalendarVersion } = useProject();
  const project = state.present;
  const dialog = useDialog();
  const [open, setOpen] = useState(false);
  return (
    <ItemManagerDropdown
      open={open}
      onClose={setOpen}
      items={project.calendarVersions.map(v => ({ id: v.id, name: v.name }))}
      activeId={project.activeCalendarVersionId}
      closeOnSelect
      onSelect={(id) => dispatch({ type: 'SET_ACTIVE_CALENDAR_VERSION', payload: id })}
      onRename={(id, name) => dispatch({ type: 'RENAME_CALENDAR_VERSION', payload: { id, name } })}
      onDuplicate={(id) => {
        const v = project.calendarVersions.find(x => x.id === id);
        if (!v) return;
        const name = `${v.name} Copy`;
        const newId = generateUUID();
        dispatch({ type: 'NEW_CALENDAR_VERSION', payload: { name, cloneFromId: id, id: newId } });
        return newId;
      }}
      onDelete={async (id) => {
        const ok = await dialog.confirm({ title: 'Delete Calendar Version?', message: 'This can be restored from Trash.', danger: true, suppressKey: 'lemon_schedule_dnwa_delete_calendar_version' });
        if (ok) dispatch({ type: 'DELETE_CALENDAR_VERSION', payload: id });
      }}
      onCreate={() => {
        const name = `C${String(project.calendarVersions.length + 1).padStart(2, '0')}`;
        const newId = generateUUID();
        dispatch({ type: 'NEW_CALENDAR_VERSION', payload: { name, cloneFromId: null, id: newId } });
        return newId;
      }}
      readOnly={locked}
      theme="light"
      label="Calendar"
      header="CALENDAR VERSIONS"
      itemLabel="Calendar"
      trigger={
        <Button theme="light" title="Calendar version" data-presence-anchor="toolbar:calendar:versions">
          <span className="max-w-10 @lg:max-w-32 truncate text-xs font-semibold text-[color:var(--ui-text-strong)]">{activeCalendarVersion?.name || 'Select Calendar'}</span>
          <ChevronDown className="w-3 h-3 text-[color:var(--ui-text-muted)]" />
        </Button>
      }
    />
  );
}
