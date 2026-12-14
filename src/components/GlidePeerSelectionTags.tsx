import React from 'react';
import type { DataEditorRef } from '@glideapps/glide-data-grid';
import { shortNameOf } from '../lib/avatarIdentity';
import type { GlidePeerActivity, GlidePeerSelectionRange } from '../lib/useGlidePeerSelection';
import { PresenceDots } from './PresenceDots';

/**
 * Peer cell-selection border + editing name tag (docs/PRESENCE.md — peer
 * selections; exact layout resolution roadmap 401).
 *
 * No background fill: a peer's selected range is marked by a 2px border in
 * their deterministic colour. The name tag appears ONLY while the peer is
 * actively editing a cell — the live cursor already identifies an idle
 * selection — and carries the animated editing dots. Their live cursor is
 * hidden while the editor is open (PresenceOverlay).
 *
 * Hidden-target activity (roadmap 401): a peer on a hidden column gets a
 * quiet coloured dot in the header (NEVER a ring on a neighbouring column); a
 * peer on a row hidden by a collapsed heading gets a subdued dashed-style
 * marker on that heading row (NEVER a ring on a sibling/neighbouring account).
 * Full-column selections get a quiet coloured tick along the header.
 *
 * Geometry is measured through the SAME `DataEditorRef.getBounds` the pointer
 * anchors use, so it follows the receiver's own scroll, column widths and font
 * scale. A range whose first cell has scrolled out keeps its visible border
 * but drops the tag (hide, don't fake). `pointer-events-none` +
 * `data-presence-chrome`: never steals a click and never counts as covering
 * the grid for the presence hit tests.
 */

/** Tag height + gap above the selected range (px). */
const TAG_HEIGHT = 18;
const TAG_GAP = 3;
/** Re-measure cadence — the grid canvas scrolls without a DOM scroll event. */
const MEASURE_MS = 80;

interface MountedTag {
  key: string;
  kind: 'cell' | 'collapsed' | 'header-mark';
  name: string;
  color: string;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Null = show no tag (idle selection, or the first cell scrolled out). */
  tagTop: number | null;
  tagMaxWidth: number;
}

function sameTags(a: MountedTag[], b: MountedTag[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.key !== y.key || x.kind !== y.kind || x.name !== y.name || x.color !== y.color
      || x.left !== y.left || x.top !== y.top || x.width !== y.width
      || x.height !== y.height || x.tagTop !== y.tagTop || x.tagMaxWidth !== y.tagMaxWidth) return false;
  }
  return true;
}

export function GlidePeerSelectionTags({
  gridRef, selections, activities = [], headerHeight = 0,
}: {
  gridRef: React.RefObject<DataEditorRef | null>;
  selections: GlidePeerSelectionRange[];
  /** Quiet hidden-target activity (hidden column / collapsed ancestor). */
  activities?: GlidePeerActivity[];
  /** The grid's header height — the tag/border never paint over it. */
  headerHeight?: number;
}) {
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const selectionsRef = React.useRef(selections);
  selectionsRef.current = selections;
  const activitiesRef = React.useRef(activities);
  activitiesRef.current = activities;
  const [tags, setTags] = React.useState<MountedTag[]>([]);

  const signature = React.useMemo(
    () => [
      ...selections.map(s => `${s.userId}:${s.name}:${s.range.x},${s.range.y},${s.range.width},${s.range.height}:${s.fullColumn ? 'f' : ''}`),
      ...activities.map(a => `a:${a.userId}:${a.kind}:${a.row ?? ''}:${(a.colKeys || []).join(',')}`),
    ].join('|'),
    [selections, activities],
  );

  React.useEffect(() => {
    if (!signature) {
      setTags(prev => (prev.length === 0 ? prev : []));
      return;
    }
    let raf = 0;
    let cancelled = false;
    let last = 0;
    const measure = () => {
      const grid = gridRef.current;
      const overlay = overlayRef.current;
      if (!grid || !overlay) return [];
      const ob = overlay.getBoundingClientRect();
      const viewTop = ob.top + headerHeight;
      const out: MountedTag[] = [];
      // Peers on the exact same rectangle nest their rings by 2px so every
      // colour stays visible instead of the last one painting over the rest.
      const rectCounts = new Map<string, number>();
      for (const s of selectionsRef.current) {
        const { range } = s;
        const start = grid.getBounds(range.x, range.y);
        const end = grid.getBounds(range.x + range.width - 1, range.y + range.height - 1);
        if (!start || !end) continue;
        // Clamp to the visible data area (below the header). A range whose
        // first cell scrolled out still shows its visible border, but no tag
        // (hide, don't fake a tag on a cell the peer didn't start on).
        const left = Math.max(start.x, ob.left);
        const top = Math.max(start.y, viewTop);
        const right = Math.min(end.x + end.width, ob.right);
        const bottom = Math.min(end.y + end.height, ob.bottom);
        const width = right - left;
        const height = bottom - top;
        // Full-column activity gets a quiet header mark even if the rows
        // scrolled a little; keep the header mark independent of the body
        // visibility check below.
        if (s.fullColumn && headerHeight > 0) {
          const headStart = grid.getBounds(range.x, range.y);
          const headEnd = grid.getBounds(range.x + range.width - 1, range.y);
          if (headStart && headEnd) {
            const hLeft = Math.max(headStart.x, ob.left);
            const hRight = Math.min(headEnd.x + headEnd.width, ob.right);
            if (hRight - hLeft >= 4) {
              out.push({
                key: `mark:${s.userId}`,
                kind: 'header-mark',
                name: shortNameOf(s.name),
                color: s.color,
                left: hLeft - ob.left,
                top: Math.max(0, headerHeight - 5),
                width: hRight - hLeft,
                height: 3,
                tagTop: null,
                tagMaxWidth: 0,
              });
            }
          }
        }
        if (width < 4 || height < 4) continue;
        const rectKey = `${left}|${top}|${width}|${height}`;
        const stack = rectCounts.get(rectKey) ?? 0;
        rectCounts.set(rectKey, stack + 1);
        const inset = stack * 2;
        const ringLeft = left - ob.left + inset;
        const ringTop = top - ob.top + inset;
        const ringWidth = width - inset * 2;
        const ringHeight = height - inset * 2;
        if (ringWidth < 4 || ringHeight < 4) continue;
        const startVisible = start.x >= ob.left - 1 && start.y >= viewTop - 1;
        const tagLift = (TAG_HEIGHT + TAG_GAP) + stack * (TAG_HEIGHT + 2);
        const tagAbove = ringTop >= tagLift ? ringTop - tagLift : ringTop + 2 + stack * (TAG_HEIGHT + 2);
        out.push({
          key: s.userId,
          kind: 'cell',
          name: shortNameOf(s.name),
          color: s.color,
          left: ringLeft,
          top: ringTop,
          width: ringWidth,
          height: ringHeight,
          // Idle selections are already identified by the live cursor — only
          // an ACTIVE editor gets the name tag (with the editing dots).
          tagTop: s.editing && startVisible ? tagAbove : null,
          tagMaxWidth: Math.max(56, Math.min(180, ob.width - ringLeft - 4)),
        });
      }
      for (const a of activitiesRef.current) {
        if (a.kind !== 'collapsed-row' || a.row == null) continue;
        const start = grid.getBounds(0, a.row);
        if (!start) continue;
        const top = Math.max(start.y, viewTop);
        const bottom = Math.min(start.y + start.height, ob.bottom);
        if (bottom - top < 4) continue;
        out.push({
          key: `collapsed:${a.userId}`,
          kind: 'collapsed',
          name: shortNameOf(a.name),
          color: a.color,
          left: 0,
          top: top - ob.top,
          width: ob.width,
          height: bottom - top,
          tagTop: null,
          tagMaxWidth: 0,
        });
      }
      return out;
    };
    const tick = (t: number) => {
      if (cancelled) return;
      if (t - last >= MEASURE_MS) {
        last = t;
        const next = measure();
        setTags(prev => (sameTags(prev, next) ? prev : next));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [gridRef, headerHeight, signature]);

  const hiddenColumnActivities = activities.filter(a => a.kind === 'hidden-column');
  const hasAnything = tags.length > 0 || hiddenColumnActivities.length > 0;
  if (!hasAnything) return <div ref={overlayRef} className="pointer-events-none absolute inset-0 overflow-hidden" data-presence-chrome aria-hidden />;

  return (
    <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-20 overflow-hidden" data-presence-chrome aria-hidden>
      {tags.map(tag => {
        if (tag.kind === 'collapsed') {
          return (
            <div
              key={tag.key}
              data-presence-peer-activity="collapsed-row"
              className="absolute rounded-[2px]"
              style={{
                left: tag.left,
                top: tag.top,
                width: tag.width,
                height: tag.height,
                boxSizing: 'border-box',
                border: `1px dashed ${tag.color}`,
                opacity: 0.65,
              }}
            />
          );
        }
        if (tag.kind === 'header-mark') {
          return (
            <div
              key={tag.key}
              data-presence-peer-activity="column-header"
              className="absolute rounded-full"
              style={{
                left: tag.left,
                top: tag.top,
                width: tag.width,
                height: tag.height,
                backgroundColor: tag.color,
                opacity: 0.75,
              }}
            />
          );
        }
        return (
          <React.Fragment key={tag.key}>
            <div
              className="absolute rounded-[2px]"
              style={{ left: tag.left, top: tag.top, width: tag.width, height: tag.height, boxShadow: `inset 0 0 0 2px ${tag.color}` }}
            />
            {tag.tagTop != null && (
              <div
                className="absolute flex items-center gap-1 overflow-hidden whitespace-nowrap rounded px-1.5 font-semibold text-white shadow-sm"
                style={{
                  left: tag.left,
                  top: tag.tagTop,
                  maxWidth: tag.tagMaxWidth,
                  height: TAG_HEIGHT,
                  backgroundColor: tag.color,
                  fontSize: 10,
                  lineHeight: `${TAG_HEIGHT}px`,
                  textShadow: '0 1px 1px rgba(0,0,0,0.35)',
                }}
              >
                <span className="overflow-hidden text-ellipsis">{tag.name}</span>
                <PresenceDots />
              </div>
            )}
          </React.Fragment>
        );
      })}
      {hiddenColumnActivities.length > 0 && (
        <div
          data-presence-peer-activity="hidden-column"
          className="absolute right-1.5 top-1.5 flex items-center gap-1"
        >
          {hiddenColumnActivities.map(a => (
            <span
              key={a.userId}
              title={`${a.name} — hidden column`}
              className="block h-2.5 w-2.5 rounded-full ring-2 ring-white/70"
              style={{ backgroundColor: a.color }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
