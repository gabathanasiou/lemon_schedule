import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, CircleHelp, FileCog } from 'lucide-react';
import Modal, { ModalFooter } from '../Modal';
import ModalFooterButton from '../ModalFooterButton';
import DropdownMenu from '../DropdownMenu';
import DropdownItem from '../DropdownItem';
import Seg from '../Seg';
import Checkbox from '../Checkbox';
import Tooltip from '../Tooltip';
import { LiveNumberInput } from '../LiveNumberInput';
import { DD_TOKEN_TRIGGER_CLASS } from '../../lib/dropdown';
import {
  DEFAULT_PAGE_MARGINS,
  DEFAULT_PAGE_SETUP,
  MAX_MARGIN_MM,
  MAX_SCALE,
  MIN_MARGIN_MM,
  MIN_SCALE,
  PAPER_SIZES,
  REPORT_PAPER_ORDER,
  designPageSetup,
  normalizeReportPageSetup,
} from '../../lib/reportPage';
import type { ReportDesign, ReportPageMargins, ReportPageSetup } from '../../types';

// Page setup (item 160, phase 4) — the per-design print geometry editor.
// The geometry itself lives in lib/reportPage.ts; this modal edits a LOCAL
// draft (so Cancel/Escape discards) and commits ONE
// `UPDATE_REPORT_PAGE_SETUP` on Done — one undo entry, none for a no-op.

const SECTION_TITLE =
  'text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)] border-b border-[color:var(--ui-border)] pb-1.5';
const FIELD_LABEL = 'text-xs text-[color:var(--ui-text-muted)]';
const HINT = 'text-[10px] leading-relaxed text-[color:var(--ui-text-muted)]';
const CHIP_BASE = 'px-2 py-1 rounded border text-[11px] tabular-nums transition-colors disabled:opacity-40 disabled:pointer-events-none';
const CHIP_ON = 'bg-[var(--ui-input-bg)] border-[color:var(--ui-border-strong)] text-[color:var(--ui-text-strong)]';
const CHIP_OFF = 'border-[color:var(--ui-border)] text-[color:var(--ui-text-muted)] hover:text-[color:var(--ui-text-strong)] hover:border-[color:var(--ui-border-strong)]';

const SCALE_CHIPS = [75, 90, 100, 110, 125];
const MARGIN_SIDES: Array<{ key: keyof ReportPageMargins; label: string }> = [
  { key: 'top', label: 'Top' },
  { key: 'bottom', label: 'Bottom' },
  { key: 'left', label: 'Left' },
  { key: 'right', label: 'Right' },
];

/** mm label: whole numbers stay whole, fractional paper sizes keep one decimal. */
function mmText(v: number): string {
  const rounded = Math.round(v * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function marginsEqual(m: ReportPageMargins): boolean {
  return m.top === m.right && m.right === m.bottom && m.bottom === m.left;
}

function setupsEqual(a: ReportPageSetup, b: ReportPageSetup): boolean {
  return a.size === b.size
    && a.orientation === b.orientation
    && a.scale === b.scale
    && a.margins.top === b.margins.top
    && a.margins.right === b.margins.right
    && a.margins.bottom === b.margins.bottom
    && a.margins.left === b.margins.left;
}

/** Pure-CSS paper thumbnail: the page (white), the margin band (tinted) and the
 *  content box (white inset). The paper stays paper-white in every theme. */
const PaperThumbnail: React.FC<{ setup: ReportPageSetup }> = ({ setup }) => {
  const paper = PAPER_SIZES[setup.size];
  const landscape = setup.orientation === 'landscape';
  const widthMm = landscape ? paper.heightMm : paper.widthMm;
  const heightMm = landscape ? paper.widthMm : paper.heightMm;
  const contentW = Math.max(0, widthMm - setup.margins.left - setup.margins.right);
  const contentH = Math.max(0, heightMm - setup.margins.top - setup.margins.bottom);
  const pct = (v: number, total: number) => `${Math.min(100, Math.max(0, (v / total) * 100))}%`;
  const pageLabel = `${paper.label} ${setup.orientation}`;
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex w-[190px] items-center justify-center rounded-lg border border-[color:var(--ui-border)] bg-[var(--ui-card-bg)] p-3">
        <div
          className="relative overflow-hidden rounded-[2px] border border-zinc-400 bg-zinc-200 shadow-sm"
          style={{ height: landscape ? 100 : 148, aspectRatio: `${widthMm} / ${heightMm}` }}
          aria-hidden
        >
          <div
            className="absolute bg-white"
            style={{
              top: pct(setup.margins.top, heightMm),
              right: pct(setup.margins.right, widthMm),
              bottom: pct(setup.margins.bottom, heightMm),
              left: pct(setup.margins.left, widthMm),
            }}
          />
        </div>
      </div>
      <div className="text-center text-[10px] tabular-nums text-[color:var(--ui-text-muted)]">
        {pageLabel} · {mmText(contentW)} × {mmText(contentH)} mm of content
      </div>
    </div>
  );
};

export interface ReportPageSetupModalProps {
  open: boolean;
  design: ReportDesign;
  /** readOnly || !canEdit — inputs disabled, footer shows only Close. */
  locked?: boolean;
  onClose: () => void;
  /** ONE commit on Done, only when the draft differs from the stored setup. */
  onDone: (pageSetup: ReportPageSetup) => void;
}

export default function ReportPageSetupModal({ open, design, locked = false, onClose, onDone }: ReportPageSetupModalProps) {
  const current = useMemo(() => designPageSetup(design), [design]);
  const [draft, setDraft] = useState<ReportPageSetup>(() => designPageSetup(design));
  const [sameAll, setSameAll] = useState(() => marginsEqual(designPageSetup(design).margins));
  const [paperMenuOpen, setPaperMenuOpen] = useState(false);

  // Re-seed the draft each time the modal opens (a peer may have changed the
  // design while it was closed); edits made while open are never stomped.
  useEffect(() => {
    if (!open) return;
    const stored = designPageSetup(design);
    setDraft(stored);
    setSameAll(marginsEqual(stored.margins));
    setPaperMenuOpen(false);
    // Re-seed on OPEN (and design switch), not on every design update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, design.id]);

  const setMargin = (side: keyof ReportPageMargins, v: number) => {
    setDraft(prev => ({
      ...prev,
      margins: sameAll
        ? { top: v, right: v, bottom: v, left: v }
        : { ...prev.margins, [side]: v },
    }));
  };

  const toggleSameAll = (checked: boolean) => {
    setSameAll(checked);
    // Linking equalises immediately on the first field, so the promise holds
    // before the next edit (Cancel still discards it).
    if (checked) setDraft(prev => ({
      ...prev,
      margins: { top: prev.margins.top, right: prev.margins.top, bottom: prev.margins.top, left: prev.margins.top },
    }));
  };

  const handleDone = () => {
    const next = normalizeReportPageSetup(draft);
    if (!setupsEqual(next, current)) onDone(next);
    onClose();
  };

  const resetDraft = () => {
    setDraft(DEFAULT_PAGE_SETUP);
    setSameAll(marginsEqual(DEFAULT_PAGE_SETUP.margins));
  };

  /** Double-click a margin label: that side goes back to its default. With
   *  “Same on all sides” on, `setMargin` applies the default to all four. */
  const resetMargin = (side: keyof ReportPageMargins) => {
    if (locked) return;
    setMargin(side, DEFAULT_PAGE_MARGINS[side]);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Page setup"
      icon={<FileCog className="w-4 h-4" />}
      width="max-w-[560px]"
      onReset={locked ? undefined : resetDraft}
      footer={
        <ModalFooter>
          {locked ? (
            <ModalFooterButton onClick={onClose}>Close</ModalFooterButton>
          ) : (
            <>
              <ModalFooterButton variant="ghost" onClick={onClose}>Cancel</ModalFooterButton>
              <ModalFooterButton onClick={handleDone}>Done</ModalFooterButton>
            </>
          )}
        </ModalFooter>
      }
    >
      <div className="p-6 space-y-5">
        <section className="space-y-2">
          <h3 className={SECTION_TITLE}>Paper</h3>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <div className="flex items-center gap-2">
              <span className={FIELD_LABEL}>Size</span>
              <DropdownMenu
                open={paperMenuOpen}
                onOpenChange={setPaperMenuOpen}
                width="w-60"
                contentClassName="z-[10001]"
                trigger={
                  <button
                    type="button"
                    disabled={locked}
                    className={`${DD_TOKEN_TRIGGER_CLASS} text-xs justify-between min-w-[9.5rem] disabled:opacity-40 disabled:pointer-events-none`}
                  >
                    <span className="truncate">{PAPER_SIZES[draft.size].label}</span>
                    <ChevronDown className="w-3 h-3 shrink-0 text-[color:var(--ui-text-faint)]" />
                  </button>
                }
              >
                {REPORT_PAPER_ORDER.map(size => {
                  const paper = PAPER_SIZES[size];
                  const selected = draft.size === size;
                  return (
                    <DropdownItem
                      key={size}
                      selected={selected}
                      icon={selected ? <Check className="w-3.5 h-3.5" /> : undefined}
                      trailing={
                        <span className="text-[10px] tabular-nums text-[color:var(--ui-text-faint)]">
                          {mmText(paper.widthMm)} × {mmText(paper.heightMm)} mm
                        </span>
                      }
                      onClick={() => {
                        setPaperMenuOpen(false);
                        setDraft(prev => ({ ...prev, size }));
                      }}
                    >
                      {paper.label}
                    </DropdownItem>
                  );
                })}
              </DropdownMenu>
            </div>
            <div className="flex items-center gap-2">
              <span className={FIELD_LABEL}>Orientation</span>
              <Seg
                variant="track"
                stretch
                value={draft.orientation}
                disabled={locked}
                ariaLabel="Orientation"
                onChange={v => setDraft(prev => ({ ...prev, orientation: v === 'landscape' ? 'landscape' : 'portrait' }))}
                options={[
                  { v: 'portrait', l: 'Portrait' },
                  { v: 'landscape', l: 'Landscape' },
                ]}
              />
            </div>
          </div>
        </section>

        <section className="space-y-2">
          <div className="flex items-center gap-1.5 border-b border-[color:var(--ui-border)] pb-1.5">
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--ui-text-faint)]">Margins</h3>
            <Tooltip content="Keep margins at 10 mm or more — most printers can’t reach the paper edge.">
              <button
                type="button"
                aria-label="Margin guidance"
                className="text-[color:var(--ui-text-faint)] transition-colors hover:text-[color:var(--ui-text-muted)]"
              >
                <CircleHelp className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          </div>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-2.5">
              {MARGIN_SIDES.map(({ key, label }) => (
                <div key={key} className="flex items-center gap-2">
                  <span
                    className={`${FIELD_LABEL} w-14 select-none text-right`}
                    title="Double-click to reset"
                    onDoubleClick={() => resetMargin(key)}
                  >
                    {label}
                  </span>
                  <LiveNumberInput
                    value={draft.margins[key]}
                    min={MIN_MARGIN_MM}
                    max={MAX_MARGIN_MM}
                    step={1}
                    fallback={DEFAULT_PAGE_MARGINS[key]}
                    disabled={locked}
                    ariaLabel={`${label} margin (mm)`}
                    onCommit={v => setMargin(key, v)}
                  />
                  <span className="text-[10px] text-[color:var(--ui-text-faint)]">mm</span>
                </div>
              ))}
              <Checkbox
                variant="plain"
                checked={sameAll}
                disabled={locked}
                onChange={toggleSameAll}
                label="Same on all sides"
                labelClassName="text-xs text-[color:var(--ui-text-muted)]"
              />
            </div>
            <PaperThumbnail setup={draft} />
          </div>
        </section>

        <section className="space-y-2">
          <h3 className={SECTION_TITLE}>Scaling</h3>
          <div className="flex flex-wrap items-center gap-2">
            <LiveNumberInput
              value={draft.scale}
              min={MIN_SCALE}
              max={MAX_SCALE}
              step={5}
              fallback={100}
              disabled={locked}
              ariaLabel="Document scale (%)"
              onCommit={v => setDraft(prev => ({ ...prev, scale: v }))}
            />
            <span className="text-[10px] text-[color:var(--ui-text-faint)]">%</span>
            <div className="ml-1 flex flex-wrap items-center gap-1.5">
              {SCALE_CHIPS.map(chip => (
                <button
                  key={chip}
                  type="button"
                  disabled={locked}
                  aria-pressed={draft.scale === chip}
                  onClick={() => setDraft(prev => ({ ...prev, scale: chip }))}
                  className={`${CHIP_BASE} ${draft.scale === chip ? CHIP_ON : CHIP_OFF}`}
                >
                  {chip}
                </button>
              ))}
            </div>
          </div>
          <p className={HINT}>
            Document scale — 90% fits about 10% more on each page. This is not the canvas “Full width” view.
          </p>
        </section>
      </div>
    </Modal>
  );
}
