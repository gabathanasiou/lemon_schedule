/**
 * Shared Help & Shortcuts modal chrome + primitives (Schedule, Budget,
 * Calendar). One recipe — never copy the Modal/Kbd/Section/Row markup into a
 * second help surface.
 *
 * When adding new controls, shortcuts or interactions to a tab, update that
 * tab's help modal (and `HelpGeneralSection` for app-wide shortcuts).
 */

import React from 'react';
import { CircleHelp } from 'lucide-react';
import { IS_COARSE } from '../../lib/device';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Button from '../Button';

const HM_KBD = IS_COARSE ? 'inline-flex items-center justify-center min-w-[2rem] h-6 px-1.5 rounded bg-[var(--ui-input-bg)] border border-[color:var(--ui-border-strong)] text-xs font-medium text-[color:var(--ui-input-text)] font-sans' : 'inline-flex items-center justify-center min-w-[1.5rem] h-5 px-1 rounded bg-[var(--ui-input-bg)] border border-[color:var(--ui-border-strong)] text-[10px] font-medium text-[color:var(--ui-input-text)] font-sans';
const HM_SECTION_TITLE = IS_COARSE ? 'text-xs' : 'text-[10px]';
const HM_TABLE_CELL = IS_COARSE ? 'text-sm py-2' : 'text-xs py-1.5';
const HM_CONTENT = IS_COARSE ? 'px-7 py-5 space-y-6' : 'px-6 py-4 space-y-5';

export const HelpKbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className={HM_KBD}>{children}</kbd>
);

export const HelpSection: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div>
    <h3 className={`${HM_SECTION_TITLE} font-semibold text-[color:var(--ui-text-muted)] uppercase tracking-wider border-b border-[color:var(--ui-border)] pb-1.5 mb-2`}>{title}</h3>
    <table className={`w-full ${IS_COARSE ? 'text-sm' : 'text-xs'}`}>
      <tbody>{children}</tbody>
    </table>
  </div>
);

export const HelpRow: React.FC<{ keys: React.ReactNode; action: string }> = ({ keys, action }) => (
  <tr className="border-b border-[color:var(--ui-border)] last:border-b-0">
    <td className={`${HM_TABLE_CELL} pr-3 text-[color:var(--ui-text)] whitespace-nowrap align-top w-[130px]`}>{keys}</td>
    <td className={`${HM_TABLE_CELL} text-[color:var(--ui-text-muted)]`}>{action}</td>
  </tr>
);

/** The one Help & Shortcuts modal shell — title, tab bar, footer, scroll + key legend. */
export function HelpModalShell({
  open, onClose, tabs, scrollKey, children,
}: {
  open: boolean;
  onClose: () => void;
  /** Optional Seg tab bar pinned above the scrolling content. */
  tabs?: React.ReactNode;
  /** Changes reset the scrolling content back to the top (tab switches). */
  scrollKey?: string;
  children: React.ReactNode;
}) {
  const scrollRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (open) scrollRef.current?.scrollTo({ top: 0 });
  }, [open, scrollKey]);
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Help & Shortcuts"
      width="max-w-xl"
      footer={
        <ModalFooter>
          <ModalFooterButton onClick={onClose}>Close</ModalFooterButton>
        </ModalFooter>
      }
    >
      {tabs && <div className={IS_COARSE ? 'px-7 pt-5 pb-2' : 'px-6 pt-4 pb-2'}>{tabs}</div>}
      <div ref={scrollRef} className={`${HM_CONTENT} overflow-y-auto max-h-[65vh]`}>
        {children}
        <div className="text-[10px] text-[color:var(--ui-text-faint)] pt-2 border-t border-[color:var(--ui-border)]">
          <HelpKbd>⌘</HelpKbd> = Command (Mac) / Ctrl (Win) · <HelpKbd>⌥</HelpKbd> = Option (Mac) / Alt (Win) · <HelpKbd>⇧</HelpKbd> = Shift
        </div>
      </div>
    </Modal>
  );
}

/** App-wide shortcuts shared by every Help & Shortcuts modal. */
export function HelpGeneralSection() {
  return (
    <HelpSection title="App & General">
      <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>1</HelpKbd>…<HelpKbd>8</HelpKbd></>} action="Jump to a header tab (Breakdown → Reports, left to right)" />
      <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>[</HelpKbd> / browser back</>} action="Back to the previous tab or sub-tab — browser forward (⌘]) goes the other way; the Day Manager and Call Sheet are separate steps" />
      <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>Z</HelpKbd> / <HelpKbd>⌘</HelpKbd> + <HelpKbd>⇧</HelpKbd> + <HelpKbd>Z</HelpKbd></>} action="Undo / redo the last change (works in pop-out windows too)" />
      <HelpRow keys={<>Leave a field</>} action="Enter, Tab or clicking away commits the edit — every edit saves, there is no Save button" />
    </HelpSection>
  );
}

/** The `?` button every toolbar hosts to open its Help & Shortcuts modal. */
export function HelpButton({ onClick, anchor }: { onClick: () => void; anchor: string }) {
  return (
    <Button
      variant="subtle"
      iconOnly
      onClick={onClick}
      data-presence-anchor={anchor}
      className="rounded-full!"
      title="Help & Shortcuts"
      aria-label="Help & Shortcuts"
    >
      <CircleHelp className="w-4 h-4" />
    </Button>
  );
}
