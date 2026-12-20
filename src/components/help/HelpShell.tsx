/**
 * Shared Help & Shortcuts modal chrome + primitives (Schedule, Calendar,
 * Budget). One recipe — never copy the Modal/Kbd/Card/Row markup into a
 * second help surface.
 *
 * Each tab keeps its OWN help modal (`HelpModal.tsx`, `BudgetHelpModal.tsx`,
 * `CalendarHelpModal.tsx`), whose internal Seg tab bar switches between its
 * own section groups. When adding new controls, shortcuts or interactions to a
 * tab, update that tab's content module (and `HelpGeneralCard` for app-wide
 * shortcuts).
 */

import React from 'react';
import { CircleHelp } from 'lucide-react';
import { IS_COARSE } from '../../lib/device';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import Seg from '../Seg';
import Button from '../Button';

const HM_KBD = IS_COARSE ? 'inline-flex items-center justify-center min-w-[2rem] h-6 px-1.5 rounded bg-[var(--ui-input-bg)] border border-[color:var(--ui-border-strong)] text-xs font-medium text-[color:var(--ui-input-text)] font-sans' : 'inline-flex items-center justify-center min-w-[1.5rem] h-5 px-1 rounded bg-[var(--ui-input-bg)] border border-[color:var(--ui-border-strong)] text-[10px] font-medium text-[color:var(--ui-input-text)] font-sans';
const HM_TITLE = IS_COARSE ? 'text-xs' : 'text-[10px]';
const HM_TEXT = IS_COARSE ? 'text-sm leading-6' : 'text-xs leading-5';
const HM_ROW_COLS = IS_COARSE ? 'grid-cols-[168px_minmax(0,1fr)]' : 'grid-cols-[140px_minmax(0,1fr)]';
const HM_CONTENT = IS_COARSE ? 'px-7 py-5 space-y-4' : 'px-6 py-4 space-y-3';

export const HelpKbd: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className={HM_KBD}>{children}</kbd>
);

function nodeText(node: React.ReactNode): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) return nodeText(node.props.children);
  return '';
}

/** One distinct section card — surface, border, header and separated rows. */
export const HelpCard: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section data-help-card={title} className="rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] overflow-hidden">
    <h3 className={`${HM_TITLE} font-semibold text-[color:var(--ui-text-muted)] uppercase tracking-wider px-3 pt-2.5 pb-2 border-b border-[color:var(--ui-border)]`}>{title}</h3>
    <div>{children}</div>
  </section>
);

/** One aligned help row: fixed key column + flexible description column. */
export const HelpRow: React.FC<{ keys: React.ReactNode; action: string }> = ({ keys, action }) => (
  <div
    data-help-row="true"
    data-help-title={nodeText(keys).replace(/\s+/g, ' ').trim()}
    data-help-body={action}
    className={`grid ${HM_ROW_COLS} items-start gap-3 px-3 py-2 border-b border-[color:var(--ui-border)] last:border-b-0 data-[help-highlighted=true]:bg-[var(--ui-seg-hover)] data-[help-highlighted=true]:ring-2 data-[help-highlighted=true]:ring-inset data-[help-highlighted=true]:ring-[color:var(--ui-accent-focus)]`}
  >
    <div className={`flex flex-wrap items-center gap-1 font-medium text-[color:var(--ui-text-strong)] ${HM_TEXT}`}>{keys}</div>
    <div className={`text-[color:var(--ui-text-muted)] ${HM_TEXT}`}>{action}</div>
  </div>
);

/** The one Help & Shortcuts modal shell — title, tab bar, footer, scroll + key legend. */
export function HelpModalShell({
  open, onClose, tabs, scrollKey, children, modalName, search,
}: {
  open: boolean;
  onClose: () => void;
  /** Optional Seg tab bar pinned above the scrolling content. */
  tabs?: React.ReactNode;
  /** Changes reset the scrolling content back to the top (tab switches). */
  scrollKey?: string;
  /** Shared search field at the top of the modal (RM-415). */
  search?: React.ReactNode;
  /** Owning help modal name for search-result highlighting. */
  modalName?: string;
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
      {search && <div className={IS_COARSE ? 'px-7 pt-5 pb-1' : 'px-6 pt-4 pb-1'}>{search}</div>}
      {tabs && <div className={IS_COARSE ? 'px-7 pt-3 pb-2' : 'px-6 pt-3 pb-2'}>{tabs}</div>}
      <div ref={scrollRef} data-help-modal={modalName} className={`${HM_CONTENT} overflow-y-auto max-h-[65vh]`}>
        {children}
        <div className={`text-[10px] text-[color:var(--ui-text-faint)] pt-1 px-1`}>
          <HelpKbd>⌘</HelpKbd> = Command (Mac) / Ctrl (Win) · <HelpKbd>⌥</HelpKbd> = Option (Mac) / Alt (Win) · <HelpKbd>⇧</HelpKbd> = Shift
        </div>
      </div>
    </Modal>
  );
}

/** Shared internal section tab bar (one active section group at a time). */
export function HelpTabBar({
  value, options, onChange, ariaLabel,
}: {
  value: string;
  options: { v: string; l: string }[];
  onChange: (value: string) => void;
  ariaLabel: string;
}) {
  return (
    <Seg
      variant="track"
      stretch
      tablist
      ariaLabel={ariaLabel}
      value={value}
      options={options}
      onChange={onChange}
    />
  );
}

/** App-wide shortcuts shared by every help modal. */
export function HelpGeneralCard() {
  return (
    <HelpCard title="App & General">
      <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>1</HelpKbd>…<HelpKbd>8</HelpKbd></>} action="Jump to a header tab (Breakdown → Reports)" />
      <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>[</HelpKbd> / back</>} action="Previous tab or sub-tab (⌘] goes forward)" />
      <HelpRow keys={<><HelpKbd>⌘</HelpKbd> + <HelpKbd>Z</HelpKbd> / <HelpKbd>⇧</HelpKbd> + <HelpKbd>Z</HelpKbd></>} action="Undo / redo the last change" />
      <HelpRow keys={<>Leave a field</>} action="Saves — Enter, Tab or click away; there is no Save button" />
    </HelpCard>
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
