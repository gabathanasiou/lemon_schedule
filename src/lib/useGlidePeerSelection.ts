import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { GridSelection, Rectangle } from '@glideapps/glide-data-grid';
import { usePresenceActions, usePresenceSelections } from './supabase/presenceContext';
import { useCurrentWindow } from './popoutTarget';
import { avatarColor } from './avatarIdentity';
import { effectiveGridRange, peerSelectionPublishDecision, resolveGlideSelection, selectionRangeToWire } from './glideSelection';
import { isItemSelection, selectionKey } from './supabase/presence';

/**
 * Peer selection highlights on ONE Glide grid instance (roadmap 234, exact
 * across different layouts roadmap 401).
 *
 * Every instance participates on its own: the hook PUBLISHES this grid's
 * selection (keyed by `scope`, throttled/idle-skipped in the channel) and
 * RESOLVES the peers' selections for the same scope into cell ranges for
 * `GlidePeerSelectionTags` (peer-colour border; the name tag appears while
 * they edit). Because both halves are per-instance and use the instance's own
 * geometry, the highlight works in every mounted instance — the main window, a
 * pop-out window, a portalled canvas — with that client's own scroll, column
 * widths and font scale.
 *
 * Exactness (roadmap 401): a known target resolves by stable row + column KEY
 * only. A missing key NEVER falls back to the sender's index (which used to
 * clamp onto a neighbour — hiding Rate moved a peer's outline onto Total).
 * Hidden columns and collapsed ancestors produce quiet activity hints instead
 * of a ring; filtered/deleted/ambiguous targets produce nothing. The local
 * selection is reconciled by the grids before it is re-published; this hook
 * also skips publishing a stale-render selection on the frame the layout keys
 * changed so peers never see a transient wrong cell.
 *
 * Lifecycle rules (docs/PRESENCE.md): ephemeral only; a cleared
 * selection, a blurred/hidden window and unmounting the grid all publish the
 * clear EDGE. Only the instance that last held a non-empty selection may
 * clear (the provider's owner check), so closing one window never wipes the
 * selection another window is still holding.
 *
 * `scope` is the stable id of the LOGICAL grid shared across clients
 * (`breakdown-glide`, `crew-glide`, `day:3:times:cast`, `budget:detail:<versionId>`
 * — never per-instance). Pass `undefined` for a grid that must not participate
 * (e.g. a modal-owned template editor). The colour is the peer's deterministic
 * avatar colour, so the highlight, the pointer and the header bubble agree.
 */

/** One peer's selected cell range, resolved in THIS grid's coordinates. */
export interface GlidePeerSelectionRange {
  userId: string;
  name: string;
  /** Opaque avatar colour — the border and the name tag share it. */
  color: string;
  range: Rectangle;
  /** The peer has a cell editor open — the name tag with editing dots appears
   *  and their live pointer is hidden (docs/PRESENCE.md). */
  editing: boolean;
  /** The range spans every visible row — the renderer adds a quiet header mark. */
  fullColumn?: boolean;
}

/** Quiet activity for a peer whose exact cell is hidden on THIS client
 *  (hidden column or collapsed ancestor) — never painted as a ring on a
 *  neighbouring cell. */
export interface GlidePeerActivity {
  userId: string;
  name: string;
  color: string;
  kind: 'collapsed-row' | 'hidden-column';
  /** Visible collapsed heading row (kind `collapsed-row`). */
  row?: number;
  /** Known hidden column keys (kind `hidden-column`). */
  colKeys?: string[];
  editing: boolean;
}

export interface GlidePeerSelectionResult {
  ranges: GlidePeerSelectionRange[];
  activities: GlidePeerActivity[];
}

export function useGlidePeerSelection(opts: {
  /** Stable logical-surface id; falsy = this instance stays out of presence. */
  scope?: string | null;
  /** The grid's own selection state (what `onGridSelectionChange` sets). */
  selection: GridSelection;
  /** Row keys in grid order (stable across clients). */
  rowKeys: string[];
  /** Column keys in grid order (stable across clients). */
  colKeys: string[];
  /** All logical column keys including hidden ones (roadmap 401). Omit when
   *  hidden columns are not possible on this grid. */
  knownColKeys?: readonly string[] | null;
  /** Row hidden by collapse → visible heading key; null for filtered/deleted. */
  collapsedRowAnchor?: ((rowKey: string) => string | null) | null;
  /** This grid has a cell editor open right now. */
  editing?: boolean;
}): GlidePeerSelectionResult {
  const {
    scope, selection, rowKeys, colKeys, knownColKeys = null, collapsedRowAnchor = null, editing = false,
  } = opts;
  const actions = usePresenceActions();
  const peers = usePresenceSelections();
  // One stable identity per hook instance for the provider's owner check.
  const ownerRef = useRef<object>({});
  const win = useCurrentWindow();

  // The publish path reads the freshest geometry through a ref so the
  // effect deps stay (selection, keys) — never a stale closure.
  const latestRef = useRef({ selection, rowKeys, colKeys, editing });
  latestRef.current = { selection, rowKeys, colKeys, editing };

  const publish = useCallback(() => {
    if (!scope) return;
    const latest = latestRef.current;
    const range = effectiveGridRange(latest.selection, latest.rowKeys.length, latest.colKeys.length);
    actions.publishSelection(
      ownerRef.current,
      range ? selectionRangeToWire(scope, range, latest.rowKeys, latest.colKeys, latest.editing) : null,
    );
  }, [actions, scope]);

  // Layout-change guard: on the render where row/column keys changed, the
  // adapter's reconciliation may not have committed its state yet. Skip this
  // publish so peers never see a transient stale position; the reconciled
  // selection renders next and publishes. A SCOPE change publishes right away
  // (the grid adopts its cached selection render-phase) — keying the guard by
  // (scope, layoutSig) keeps scope switches from being swallowed when they
  // also change the row/column keys (roadmap 416 R2).
  const layoutSig = `${rowKeys.join('\u0001')}\u0002${colKeys.join('\u0001')}`;
  const prevPublishRef = useRef<{ scope: string; layoutSig: string } | null>(null);
  // (Reset on a disabled scope lives in peerSelectionPublishDecision.)

  // Publish on every selection change (the channel idle-skips repeats). When
  // the scope is disabled the decision resets the guard (`next: null`), so an
  // off→on re-enable with a changed layout publishes immediately.
  useEffect(() => {
    const decision = peerSelectionPublishDecision(prevPublishRef.current, scope, layoutSig);
    prevPublishRef.current = decision.next;
    if (!decision.publish) return;
    publish();
  }, [publish, scope, selection, rowKeys, colKeys, editing, layoutSig]);

  // Clear while the owning window is away (user decision: blur/window switch
  // hides the selection; returning republishes it), and on grid unmount.
  useEffect(() => {
    if (!scope || !win) return;
    const doc = win.document;
    const owner = ownerRef.current;
    const clear = () => actions.releaseSelection(owner);
    const onVisibility = () => {
      if (doc.hidden) clear();
      else publish();
    };
    win.addEventListener('blur', clear);
    doc.addEventListener('visibilitychange', onVisibility);
    return () => {
      win.removeEventListener('blur', clear);
      doc.removeEventListener('visibilitychange', onVisibility);
    };
  }, [scope, win, publish, actions]);

  useEffect(() => {
    if (!scope) return;
    const owner = ownerRef.current;
    return () => actions.releaseSelection(owner);
  }, [scope, actions]);

  // Signature of the peers selecting on THIS scope only — the highlight array
  // keeps its identity (no needless canvas redraw) when another grid's
  // selection changed. Item selections (DOM surfaces, stage 2) are skipped.
  const signature = useMemo(() => {
    if (!scope) return '';
    return peers
      .filter(p => p.selection.scope === scope && !isItemSelection(p.selection))
      .map(p => `${p.userId}§${p.name}§${selectionKey(p.selection)}`)
      .sort()
      .join('|');
  }, [peers, scope]);

  const peersRef = useRef(peers);
  peersRef.current = peers;
  const knownColSig = knownColKeys ? knownColKeys.join('\u0001') : '';
  const knownColRef = useRef(knownColKeys);
  knownColRef.current = knownColKeys;
  const collapsedRowAnchorRef = useRef(collapsedRowAnchor);
  collapsedRowAnchorRef.current = collapsedRowAnchor;

  // Exposing the layout as dependency signatures keeps the memo stable on
  // incidental array identity churn while still recomputing when the keys or
  // the collapse mapping change.
  const rowSig = rowKeys.join('\u0001');
  const colSig = colKeys.join('\u0001');
  const rowKeysRef = useRef(rowKeys);
  rowKeysRef.current = rowKeys;
  const colKeysRef = useRef(colKeys);
  colKeysRef.current = colKeys;

  return useMemo<GlidePeerSelectionResult>(() => {
    if (!scope || !signature) return { ranges: [], activities: [] };
    const out: GlidePeerSelectionRange[] = [];
    const activities: GlidePeerActivity[] = [];
    const rows = rowKeysRef.current;
    const cols = colKeysRef.current;
    for (const p of peersRef.current) {
      if (p.selection.scope !== scope || isItemSelection(p.selection)) continue;
      const resolved = resolveGlideSelection(p.selection, {
        rowKeys: rows,
        colKeys: cols,
        knownColKeys: knownColRef.current,
        collapsedRowAnchor: collapsedRowAnchorRef.current,
      });
      const color = avatarColor(p.userId);
      if (resolved.range) {
        out.push({
          userId: p.userId,
          name: p.name,
          color,
          range: resolved.range,
          editing: p.selection.editing === true,
          ...(resolved.fullColumn ? { fullColumn: true } : {}),
        });
      }
      if (resolved.activity) {
        activities.push({
          userId: p.userId,
          name: p.name,
          color,
          kind: resolved.activity.kind,
          ...(resolved.activity.kind === 'collapsed-row'
            ? { row: resolved.activity.row }
            : { colKeys: resolved.activity.colKeys }),
          editing: p.selection.editing === true,
        });
      }
    }
    return { ranges: out, activities };
    // Key/collapse values are read via refs; their signatures + collapse-map identity drive recompute.
  }, [scope, signature, rowSig, colSig, knownColSig, collapsedRowAnchor]);
}
