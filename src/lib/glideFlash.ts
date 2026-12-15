/**
 * Glide change flash (roadmap 364) — ONE stamp map for every grid wrapper.
 *
 * A changed cell carries `lastUpdated = stamp`; Glide fades the theme's
 * `bgSearchResult` underlay for 500 ms. Stamps are keyed by the row's STABLE
 * key + the column key (never the visible index, so filtering/reordering can
 * never move a flash onto another row).
 */

/** Glide's fade runs 500 ms; the clear repaint lands just after it. */
export const GLIDE_FLASH_TTL_MS = 1150;

export type GlideFlashMap = Map<string, number>;
export type GlideFlashTone = 'up' | 'down';

export interface GlideFlashCell {
  rowKey: string;
  colKey: string;
}

export interface GlideRowSnapshot {
  key: string;
  values: Record<string, string>;
}

export interface GlideRowChange {
  rowKey: string;
  colKeys: string[];
}

export const glideFlashKey = (rowKey: string, colKey: string) => `${rowKey}:${colKey}`;

/** Stamp every cell of one commit. `now` is injectable for tests. */
export function markGlideFlash(
  map: GlideFlashMap,
  cells: readonly GlideFlashCell[],
  now = performance.now(),
): void {
  for (const cell of cells) map.set(glideFlashKey(cell.rowKey, cell.colKey), now);
  pruneGlideFlash(map, now);
}

/** Drop expired stamps (the map only grows between repaints). */
export function pruneGlideFlash(map: GlideFlashMap, now = performance.now()): void {
  for (const [key, stamp] of map) {
    if (now - stamp >= GLIDE_FLASH_TTL_MS) map.delete(key);
  }
}

/** The stamp while the fade is still running, else undefined. */
export function glideFlashStamp(
  map: GlideFlashMap,
  rowKey: string,
  colKey: string,
  now = performance.now(),
): number | undefined {
  const stamp = map.get(glideFlashKey(rowKey, colKey));
  if (stamp === undefined || now - stamp >= GLIDE_FLASH_TTL_MS) return undefined;
  return stamp;
}

/**
 * Compare the CURRENTLY RENDERED rows only (row key → raw values) and return
 * the cells whose value changed. Rows present on one side only are structural
 * changes (add/delete) — they never flash. This is the peer-edit seam: a room
 * action, or a whole-baseline S3.5 reload, is marked from what actually
 * changed on screen, never from a guessed field list.
 */
export function diffGlideRows(
  prev: readonly GlideRowSnapshot[],
  next: readonly GlideRowSnapshot[],
  colKeys: readonly string[],
): GlideRowChange[] {
  const before = new Map(prev.map(row => [row.key, row.values]));
  const changes: GlideRowChange[] = [];
  for (const row of next) {
    const old = before.get(row.key);
    if (!old) continue;
    const changed = colKeys.filter(key => (old[key] ?? '') !== (row.values[key] ?? ''));
    if (changed.length > 0) changes.push({ rowKey: row.key, colKeys: changed });
  }
  return changes;
}

/**
 * Snapshot the currently rendered display values for flash diffing. Callers
 * with computed/resolved display text pass `valueFor` (e.g. a resolved stage
 * call time) so only visible changes flash — never raw formula/expression churn.
 * Without it, raw row cells are compared (the historical behavior).
 */
export function snapshotGlideRows(
  rows: readonly Record<string, string>[],
  rowKeyFor: (row: Record<string, string>, index: number) => string,
  colKeys: readonly string[],
  valueFor?: (row: Record<string, string>, index: number, colKey: string) => string,
): GlideRowSnapshot[] {
  return rows.map((row, index) => {
    const values: Record<string, string> = {};
    for (const colKey of colKeys) {
      const value = valueFor ? valueFor(row, index, colKey) : row[colKey];
      values[colKey] = String(value ?? '');
    }
    return { key: rowKeyFor(row, index), values };
  });
}

/**
 * Diff like `diffGlideRows`, then drop the directly edited cells an origin
 * grid already owns (single-cell typing stays unmarked; batch paste/fill/cut/
 * clear already paints those cells itself). Other grids pass no exclusions and
 * flash every cell whose displayed value changed as a consequence.
 */
export function diffGlideRowsExcluding(
  prev: readonly GlideRowSnapshot[],
  next: readonly GlideRowSnapshot[],
  colKeys: readonly string[],
  exclude: readonly GlideFlashCell[] = [],
): GlideRowChange[] {
  if (exclude.length === 0) return diffGlideRows(prev, next, colKeys);
  const excluded = new Set(exclude.map(cell => glideFlashKey(cell.rowKey, cell.colKey)));
  return diffGlideRows(prev, next, colKeys)
    .map(change => ({
      rowKey: change.rowKey,
      colKeys: change.colKeys.filter(colKey => !excluded.has(glideFlashKey(change.rowKey, colKey))),
    }))
    .filter(change => change.colKeys.length > 0);
}

// ---- Derived-flash ordering & stagger ---------------------------------------
// Local edits can recalculate a chain of dependent cells. Consequential cells
// flash one screenful at a time in propagation order, while direct edit cells
// keep their immediate flash. Planning is pure so it is unit-testable without
// timers/Glide.

export const GLIDE_FLASH_STAGGER_MS = 60;
/** Cap on accelerating stagger intervals (each interval shrinks ~22%). */
export const GLIDE_FLASH_MAX_STAGGER_STEPS = 14;
const GLIDE_FLASH_STAGGER_DECAY = 0.78;

export interface GlideFlashPosition {
  row: number;
  col: number;
}

export interface GlideFlashOrderOptions {
  /** Originating grid: order by distance from directly edited cell(s). */
  origin?: boolean;
  /** Directly edited cells on the originating grid (distance anchors). */
  direct?: readonly GlideFlashCell[];
  /** Current visible grid position for a cell; null when not visible. */
  positionOf?: (rowKey: string, colKey: string) => GlideFlashPosition | null;
}

/**
 * Flatten changed cells into flash order.
 * - Origin grid: Manhattan distance from the nearest directly edited cell
 *   ascending (so a Call Times chain flashes outward from the edited stage).
 * - Other grids: row-major (row then column natural order).
 * - Ties break by row/column natural order; unpositioned cells keep input order.
 */
export function orderGlideFlashCells(
  changes: readonly GlideRowChange[],
  opts: GlideFlashOrderOptions = {},
): GlideFlashCell[] {
  interface Entry {
    cell: GlideFlashCell;
    index: number;
    pos: GlideFlashPosition | null;
  }
  const entries: Entry[] = [];
  let index = 0;
  for (const change of changes) {
    for (const colKey of change.colKeys) {
      const cell = { rowKey: change.rowKey, colKey };
      entries.push({ cell, index: index++, pos: opts.positionOf?.(change.rowKey, colKey) ?? null });
    }
  }
  const directPositions = opts.origin
    ? (opts.direct ?? [])
      .map(cell => opts.positionOf?.(cell.rowKey, cell.colKey) ?? null)
      .filter((pos): pos is GlideFlashPosition => pos !== null)
    : [];
  const useDistance = !!opts.origin && directPositions.length > 0;
  const distance = (pos: GlideFlashPosition) => {
    let min = Number.POSITIVE_INFINITY;
    for (const direct of directPositions) {
      const d = Math.abs(pos.row - direct.row) + Math.abs(pos.col - direct.col);
      if (d < min) min = d;
    }
    return min;
  };
  entries.sort((a, b) => {
    if (useDistance) {
      const da = a.pos ? distance(a.pos) : Number.POSITIVE_INFINITY;
      const db = b.pos ? distance(b.pos) : Number.POSITIVE_INFINITY;
      if (da !== db) return da - db;
    }
    if (a.pos && b.pos) {
      if (a.pos.row !== b.pos.row) return a.pos.row - b.pos.row;
      if (a.pos.col !== b.pos.col) return a.pos.col - b.pos.col;
    }
    return a.index - b.index;
  });
  return entries.map(entry => entry.cell);
}

export interface GlideLocalPendingDiff {
  origin: boolean;
  exclude: readonly GlideFlashCell[];
}

export interface GlideRenderFlashPlan {
  /** Peer-changed cells (needs a peer signal), excluding local direct cells. */
  peer: GlideFlashCell[];
  /** Local derived cells in propagation order, excluding local direct cells
   *  and cells already handled by the peer wave. */
  localDerived: GlideFlashCell[];
}

/**
 * Decide what one rows render should flash.
 *
 * Local direct cells (the origin grid's `exclude`) are never re-stamped by a
 * peer diff that overlaps the same commit, and they are excluded from the
 * origin grid's derived diff too. Peer changes to every OTHER cell still
 * flash, and local derived cells that did not land in the peer wave are
 * ordered as before (propagation distance on the origin grid, row-major on
 * other grids).
 */
export function planGlideRenderFlash(args: {
  prev: readonly GlideRowSnapshot[];
  next: readonly GlideRowSnapshot[];
  colKeys: readonly string[];
  peerPending: boolean;
  localPending: GlideLocalPendingDiff | null;
  positionOf?: (rowKey: string, colKey: string) => GlideFlashPosition | null;
}): GlideRenderFlashPlan {
  const exclude = args.localPending?.exclude ?? [];
  const peer: GlideFlashCell[] = [];
  const peerHandled = new Set<string>();
  if (args.peerPending) {
    for (const change of diffGlideRowsExcluding(args.prev, args.next, args.colKeys, exclude)) {
      for (const colKey of change.colKeys) {
        const cell = { rowKey: change.rowKey, colKey };
        peer.push(cell);
        peerHandled.add(glideFlashKey(cell.rowKey, cell.colKey));
      }
    }
  }
  let localDerived: GlideFlashCell[] = [];
  if (args.localPending) {
    const changes = diffGlideRowsExcluding(args.prev, args.next, args.colKeys, exclude);
    const ordered = orderGlideFlashCells(changes, {
      origin: args.localPending.origin,
      direct: exclude,
      positionOf: args.positionOf,
    });
    localDerived = ordered.filter(cell => !peerHandled.has(glideFlashKey(cell.rowKey, cell.colKey)));
  }
  return { peer, localDerived };
}

export interface GlideFlashStaggerStep {
  delay: number;
  cells: GlideFlashCell[];
}

/** Row-major/natural order for a flat cell list, or an explicit caller order. */
export function orderGlideFlashCellList(
  cells: readonly GlideFlashCell[],
  opts: {
    order?: readonly GlideFlashCell[];
    positionOf?: (rowKey: string, colKey: string) => GlideFlashPosition | null;
  } = {},
): GlideFlashCell[] {
  const ranks = opts.order
    ? new Map(opts.order.map((cell, index) => [glideFlashKey(cell.rowKey, cell.colKey), index]))
    : null;
  const entries = cells.map((cell, index) => ({
    cell,
    index,
    pos: opts.positionOf?.(cell.rowKey, cell.colKey) ?? null,
    rank: ranks?.get(glideFlashKey(cell.rowKey, cell.colKey)),
  }));
  entries.sort((a, b) => {
    if (ranks) {
      const ra = a.rank ?? Number.POSITIVE_INFINITY;
      const rb = b.rank ?? Number.POSITIVE_INFINITY;
      if (ra !== rb) return ra - rb;
    }
    if (a.pos && b.pos) {
      if (a.pos.row !== b.pos.row) return a.pos.row - b.pos.row;
      if (a.pos.col !== b.pos.col) return a.pos.col - b.pos.col;
    }
    return a.index - b.index;
  });
  return entries.map(entry => entry.cell);
}

/**
 * Group ordered cells into delayed waves with an accelerating ripple: the
 * first interval is ~60 ms and each following interval shrinks by 22% so long
 * cascades finish quickly (~265 ms) without dumping everything into one final
 * bucket. Only waves beyond the high step cap share the final delay.
 * Reduced motion (or an explicit 0 stagger) marks every cell immediately.
 */
export function planGlideFlashStagger(
  cells: readonly GlideFlashCell[],
  opts: { reducedMotion?: boolean; staggerMs?: number; maxSteps?: number } = {},
): GlideFlashStaggerStep[] {
  if (cells.length === 0) return [];
  const staggerMs = Math.max(0, opts.staggerMs ?? GLIDE_FLASH_STAGGER_MS);
  const maxSteps = Math.max(0, Math.floor(opts.maxSteps ?? GLIDE_FLASH_MAX_STAGGER_STEPS));
  if (opts.reducedMotion || staggerMs === 0) {
    return [{ delay: 0, cells: [...cells] }];
  }
  const delays: number[] = [0];
  let elapsed = 0;
  for (let step = 1; step <= maxSteps; step++) {
    elapsed += staggerMs * Math.pow(GLIDE_FLASH_STAGGER_DECAY, step - 1);
    delays.push(Math.round(elapsed));
  }
  const byDelay = new Map<number, GlideFlashCell[]>();
  cells.forEach((cell, index) => {
    const delay = delays[Math.min(index, maxSteps)];
    let bucket = byDelay.get(delay);
    if (!bucket) { bucket = []; byDelay.set(delay, bucket); }
    bucket.push(cell);
  });
  return [...byDelay.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([delay, bucket]) => ({ delay, cells: bucket }));
}

/** Plan a mark()/peer wave set: explicit order wins, else row-major/natural. */
export function planGlideFlashCellWaves(
  cells: readonly GlideFlashCell[],
  opts: {
    order?: readonly GlideFlashCell[];
    positionOf?: (rowKey: string, colKey: string) => GlideFlashPosition | null;
    reducedMotion?: boolean;
    staggerMs?: number;
    maxSteps?: number;
  } = {},
): GlideFlashStaggerStep[] {
  const ordered = orderGlideFlashCellList(cells, { order: opts.order, positionOf: opts.positionOf });
  return planGlideFlashStagger(ordered, opts);
}

/** Execute planned waves: delay 0 synchronously, later waves via timers that
 *  are registered in `timers` for cancellation (newer mark/unmount). */
export function runGlideFlashWaves(
  steps: readonly GlideFlashStaggerStep[],
  onWave: (step: GlideFlashStaggerStep) => void,
  timers: Set<ReturnType<typeof setTimeout>>,
): void {
  for (const step of steps) {
    if (step.delay <= 0) {
      onWave(step);
      continue;
    }
    const id = setTimeout(() => {
      timers.delete(id);
      onWave(step);
    }, step.delay);
    timers.add(id);
  }
}

/** Clear every queued wave timer (superseded mark/peer or unmount). */
export function cancelGlideFlashWaveTimers(timers: Set<ReturnType<typeof setTimeout>>): void {
  for (const timer of timers) clearTimeout(timer);
  timers.clear();
}

export type GlideFlashWaveKind = 'direct' | 'derived' | 'peer';

/**
 * Owns the three queued-wave timer lanes (direct mark / local derived / peer)
 * and the supersession rules between them:
 * - any local commit/mark/notify supersedes direct, derived AND peer waves;
 * - a new peer signal supersedes queued peer waves only;
 * - a new direct mark supersedes queued direct waves, even when empty, but
 *   its own waves are scheduled AFTER that cancellation so it never cancels
 *   itself.
 * Plain local derived waves are also superseded when a newer local diff runs.
 */
export interface GlideFlashWaveController {
  /** Local commit/notify/mark happened: cancel every queued lane. */
  localCommit(): void;
  /** New peer signal arrived: cancel queued peer waves. */
  peerSignal(): void;
  /** Local derived diff is about to schedule: cancel old derived waves. */
  localDerived(): void;
  cancelDirect(): void;
  cancelDerived(): void;
  cancelPeer(): void;
  cancelAll(): void;
  /** Start a direct mark: cancel superseded direct waves then queue new ones
   *  (an empty wave list still cancels prior direct waves). */
  mark(steps: readonly GlideFlashStaggerStep[], onWave: (step: GlideFlashStaggerStep) => void): void;
  /** Queue waves in one lane without touching the others. */
  run(
    kind: GlideFlashWaveKind,
    steps: readonly GlideFlashStaggerStep[],
    onWave: (step: GlideFlashStaggerStep) => void,
  ): void;
  /** Number of queued (not yet fired) wave timers per lane. */
  queued(): Record<GlideFlashWaveKind, number>;
}

export function createGlideFlashWaveController(): GlideFlashWaveController {
  const timers: Record<GlideFlashWaveKind, Set<ReturnType<typeof setTimeout>>> = {
    direct: new Set(),
    derived: new Set(),
    peer: new Set(),
  };
  const cancel = (kind: GlideFlashWaveKind) => cancelGlideFlashWaveTimers(timers[kind]);
  const run: GlideFlashWaveController['run'] = (kind, steps, onWave) => {
    runGlideFlashWaves(steps, onWave, timers[kind]);
  };
  return {
    localCommit() {
      cancel('direct');
      cancel('derived');
      cancel('peer');
    },
    peerSignal() {
      cancel('peer');
    },
    localDerived() {
      cancel('derived');
    },
    cancelDirect() { cancel('direct'); },
    cancelDerived() { cancel('derived'); },
    cancelPeer() { cancel('peer'); },
    cancelAll() {
      cancel('direct');
      cancel('derived');
      cancel('peer');
    },
    mark(steps, onWave) {
      // Cancel first, then schedule — the new mark must never cancel itself.
      cancel('direct');
      if (steps.length === 0) return;
      run('direct', steps, onWave);
    },
    run,
    queued() {
      return { direct: timers.direct.size, derived: timers.derived.size, peer: timers.peer.size };
    },
  };
}

/**
 * Pending post-change notification guard for generic form fields: arm with the
 * pre-commit value, then observe the prop value on the next render. Only an
 * actual value change fires (no-op / rejected / draft-only edits stay silent),
 * and each armed change notifies at most once.
 */
export interface GlideCommitNotifier {
  arm(baseline: string): void;
  /** True once when armed and `value` differs from the armed baseline. */
  observe(value: string): boolean;
  isArmed(): boolean;
  clear(): void;
}

export function createGlideCommitNotifier(): GlideCommitNotifier {
  let armed = false;
  let baseline = '';
  return {
    arm(nextBaseline: string) {
      armed = true;
      baseline = nextBaseline;
    },
    observe(value: string) {
      if (!armed || value === baseline) return false;
      armed = false;
      return true;
    },
    isArmed: () => armed,
    clear() {
      armed = false;
    },
  };
}

/** Reduced-motion preference; immediate (true) without a browser window so
 *  unit/SSR runs are deterministic and animations never stall. */
export function glidePrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return true;
  }
}

// ---- Peer-change signal ------------------------------------------------------
// The store emits this for REMOTE edits only. Each mounted grid diffs its own
// visible rows on the next data change; local edits mark their cells directly.
// Undo/redo never signal (the local transcript repaints; a peer undo arrives as
// a LOAD and stays quiet too).

type PeerListener = () => void;
const peerListeners = new Set<PeerListener>();

export function subscribeGlidePeerChange(listener: PeerListener): () => void {
  peerListeners.add(listener);
  return () => { peerListeners.delete(listener); };
}

export function notifyGlidePeerChange(): void {
  for (const listener of peerListeners) listener();
}

// ---- Local-change signal -----------------------------------------------------
// Local commits (including commits made by ordinary forms/pop-outs) arm the
// next data-change diff on every mounted grid so derived cells — recalculation
// chains, inherited defaults, rollups — flash like peer changes. The origin
// grid passes its directly edited cells for exclusion from its own derived
// diff; other grids receive the signal without exclusions.

export interface GlideLocalChangeSignal {
  /** Opaque token of the originating grid engine (if any). */
  origin?: symbol;
  /** Directly edited cells the origin grid already handles itself. */
  exclude?: readonly GlideFlashCell[];
}

type LocalChangeListener = (signal: GlideLocalChangeSignal) => void;
const localChangeListeners = new Set<LocalChangeListener>();

export function subscribeGlideLocalChange(listener: LocalChangeListener): () => void {
  localChangeListeners.add(listener);
  return () => { localChangeListeners.delete(listener); };
}

export function notifyGlideLocalChange(signal: GlideLocalChangeSignal = {}): void {
  for (const listener of [...localChangeListeners]) listener(signal);
}

/** Broadcast one grid's direct local commit (`useGlideFlash.mark`). Exactly
 *  one signal carries the origin token and the directly edited cells so the
 *  origin grid excludes them while every other grid diffs unchanged as usual. */
export function notifyGlideLocalCommit(
  origin: symbol | null | undefined,
  cells: readonly GlideFlashCell[],
): void {
  notifyGlideLocalChange({ origin: origin ?? undefined, exclude: cells });
}

/** Backstop for a peer/local signal that never sees a rows render. */
export const GLIDE_FLASH_PENDING_BACKSTOP_MS = 500;

export interface GlidePendingSignal {
  /** Arm (or extend) the signal until consume() or the backstop expires. */
  arm(): void;
  /** Consume the pending flag and cancel its backstop timer. */
  consume(): boolean;
  /** Clear the flag and cancel its backstop timer (unmount). */
  clear(): void;
  isPending(): boolean;
}

/** One-shot pending flag with a backstop timeout — a stale signal without a
 *  following render can never leak into a later, unrelated commit's diff. */
export function createGlidePendingSignal(
  backstopMs = GLIDE_FLASH_PENDING_BACKSTOP_MS,
): GlidePendingSignal {
  let pending = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  return {
    arm() {
      pending = true;
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        pending = false;
      }, backstopMs);
    },
    consume() {
      const wasPending = pending;
      pending = false;
      clearTimer();
      return wasPending;
    },
    clear() {
      pending = false;
      clearTimer();
    },
    isPending() {
      return pending;
    },
  };
}
