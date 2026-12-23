import React, { useState } from 'react';
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Eye, ListFilter, Settings, Tags } from 'lucide-react';
import { useToolbarOverflow } from '../../lib/useToolbarOverflow';
import { settingsCommands } from '../../lib/workspaceSettings';
import Button from '../Button';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import DropdownSubmenu from '../DropdownSubmenu';
import PageToolbar from '../PageToolbar';
import Seg from '../Seg';
import ToolbarMoreButton from '../ToolbarMoreButton';
import { HelpButton } from '../help/HelpShell';
import { CalendarVersionMenu } from './CalendarVersionMenu';

const priority = ['settings', 'view', 'mode'] as const;
const modes = [
  { v: 'strips', l: 'Strips', title: 'Strips view', dataProps: { 'data-presence-anchor': 'toolbar:calendar:strips' } },
  { v: 'events', l: 'Events', title: 'Events view', dataProps: { 'data-presence-anchor': 'toolbar:calendar:events' } },
];

export function CalendarToolbar({ toggle, range, prev, next, today, mode, changeMode, help,
  productionDates, dayTypes, filters, filtered, view, viewOpen, setViewOpen }: {
  toggle: React.ReactNode;
  range: string;
  prev: () => void;
  next: () => void;
  today: () => void;
  mode: string;
  changeMode: (mode: string) => void;
  help: () => void;
  productionDates: () => void;
  dayTypes: () => void;
  filters: React.ReactNode;
  filtered: boolean;
  view: React.ReactNode;
  viewOpen: boolean;
  setViewOpen: (open: boolean) => void;
}) {
  const { ref, folded } = useToolbarOverflow(priority);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const settings = settingsCommands('calendar', { productionDates, dayTypes }).map(command => {
    const Icon = command.id === 'dayTypes' ? Tags : CalendarDays;
    return <DropdownItem key={command.id} icon={<Icon className="size-3.5" />}
      data-presence-anchor={`toolbar:calendar:${command.id === 'dayTypes' ? 'day-types' : 'production-dates'}`}
      onClick={() => { setMoreOpen(false); setSettingsOpen(false); command.open(); }}>
      {command.label}
    </DropdownItem>;
  });
  return (
    <div className="@container shrink-0">
      <PageToolbar theme="light" justify="between" rightContent={
        <div ref={ref} className="flex items-center gap-1 @2xl:gap-2">
          {!folded.has('mode') && <div data-fold="mode" className="contents">
            <Seg variant="track" dense value={mode} options={modes} onChange={changeMode} ariaLabel="Calendar view" />
          </div>}
          <CalendarVersionMenu />
          <DropdownMenu open={filterOpen} onOpenChange={setFilterOpen} width="w-56" theme="light"
            trigger={<Button iconOnly aria-label="Filter" title={filtered ? 'Filter (active)' : 'Filter'}
              data-presence-anchor="toolbar:calendar:filter" className={filtered ? 'ring-1 ring-blue-500' : ''}>
              <ListFilter className="size-3.5" />
            </Button>}>{filters}</DropdownMenu>
          {!folded.has('view') && <div data-fold="view" className="contents">
            <DropdownMenu open={viewOpen} onOpenChange={setViewOpen} width="w-56" maxMenuHeight={320} theme="light"
              trigger={<Button iconOnly aria-label="View" title="View" data-presence-anchor="toolbar:calendar:view">
                <Eye className="size-3.5" />
              </Button>}>{view}</DropdownMenu>
          </div>}
          {!folded.has('settings') && <div data-fold="settings" className="contents">
            <DropdownMenu open={settingsOpen} onOpenChange={setSettingsOpen} theme="light" align="right" width="w-52"
              trigger={<Button data-presence-anchor="toolbar:calendar:settings" title="Calendar settings">
                Settings <ChevronDown className="size-3" />
              </Button>}>{settings}</DropdownMenu>
          </div>}
          {!folded.has('settings') && <div data-fold="settings" className="contents">
            <HelpButton onClick={help} anchor="toolbar:calendar:help" />
          </div>}
          {folded.size > 0 && <DropdownMenu open={moreOpen} onOpenChange={setMoreOpen} theme="light" align="right" width="w-52"
            trigger={<ToolbarMoreButton title="Calendar actions" data-presence-anchor="toolbar:calendar:more" />}>
            {folded.has('mode') && modes.map(({ v, l }) => (
              <DropdownItem key={v} icon={mode === v ? <Check className="size-3.5" /> : undefined}
                onClick={() => { setMoreOpen(false); changeMode(v); }}>{l}</DropdownItem>
            ))}
            {folded.has('view') && <DropdownSubmenu id="calendar-view" label="View" icon={<Eye className="size-3.5" />} width="w-56">{view}</DropdownSubmenu>}
            {folded.has('settings') && <DropdownSubmenu id="calendar-settings" label="Settings" icon={<Settings className="size-3.5" />} width="w-52">{settings}</DropdownSubmenu>}
            <DropdownItem icon={<CircleHelp className="size-3.5" />} onClick={() => { setMoreOpen(false); help(); }}>Help</DropdownItem>
          </DropdownMenu>}
        </div>
      }>
        <div className="flex items-center gap-1 @2xl:gap-2">
          {toggle}
          <Button iconOnly onClick={prev} title="Previous month" aria-label="Previous month" data-presence-anchor="toolbar:calendar:prev"><ChevronLeft className="size-4" /></Button>
          <h2 title={range} className="font-semibold text-sm whitespace-nowrap max-w-16 truncate @lg:max-w-none">{range}</h2>
          <Button iconOnly onClick={next} title="Next month" aria-label="Next month" data-presence-anchor="toolbar:calendar:next"><ChevronRight className="size-4" /></Button>
          <Button onClick={today} title="Jump to today" aria-label="Jump to today" data-presence-anchor="toolbar:calendar:today">Today</Button>
        </div>
      </PageToolbar>
    </div>
  );
}
