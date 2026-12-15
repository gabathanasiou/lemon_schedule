import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type { Item } from '@glideapps/glide-data-grid';
import { playFlashTick } from './glideSound';
import {
  GLIDE_FLASH_PENDING_BACKSTOP_MS,
  GLIDE_FLASH_TTL_MS,
  createGlideCommitNotifier,
  createGlideFlashWaveController,
  createGlidePendingSignal,
  glideFlashKey,
  glideFlashStamp,
  glidePrefersReducedMotion,
  markGlideFlash,
  notifyGlideLocalChange,
  notifyGlideLocalCommit,
  planGlideFlashCellWaves,
  planGlideFlashStagger,
  planGlideRenderFlash,
  subscribeGlideLocalChange,
  subscribeGlidePeerChange,
  type GlideFlashCell,
  type GlideFlashMap,
  type GlideFlashStaggerStep,
  type GlideFlashTone,
  type GlideFlashWaveController,
  type GlideFlashWaveKind,
  type GlidePendingSignal,
  type GlideRowSnapshot,
} from './glideFlash';

function flashToneOf(prev: string | undefined, next: string | undefined): GlideFlashTone | undefined {
  const a = Number(prev), b = Number(next);
  if (prev === undefined || next === undefined || prev.trim() === '' || next.trim() === '') return undefined;
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === b) return undefined;
  return b > a ? 'up' : 'down';
}

interface PendingLocalChange {
  /** This grid originated the commit (order by distance from direct cells). */
  origin: boolean;
  /** Directly edited cells, excluded from this grid's derived diff. */
  exclude: Map<string, GlideFlashCell>;
}

/** One cell damage entry — the shared shape every wrapper hands to `updateCells`. */
export type GlideFlashDamage = { cell: Item };

interface GlideFlashOptions {
  /** Re-runs the peer diff when the rendered data changes (pass `rows`/`scenes`). */
  version: unknown;
  /** Snapshot of the CURRENTLY RENDERED rows (stable key + raw column values). */
  snapshot: () => GlideRowSnapshot[];
  /** Columns compared by the peer diff (pass the data columns, never actions). */
  colKeys: readonly string[];
  /** Repaint these grid cells (the wrapper's `updateCells`). */
  repaint: (cells: readonly GlideFlashDamage[]) => void;
  /** Map a changed (rowKey, colKey) back to this grid's current Item. */
  toItem: (rowKey: string, colKey: string) => Item | null;
}

/**
 * ONE change-flash engine for all Glide wrappers (roadmap 364).
 *
 * - `mark(cells, damage?)` stamps a LOCAL commit (paste/fill/cut/clear) — the
 *   caller passes the exact cells it wrote, so nothing is guessed.
 * - Peer edits / S3.5 reloads arrive as a signal; the next data change diffs
 *   only the visible rows and flashes what actually changed.
 * - A second repaint just after the TTL removes the stamp (Glide's fade is
 *   paint-time only — a stale `lastUpdated` on a cached cell would not show).
 */
/** Longer cascades get a slightly longer fade, capped so it never drags. */
function flashDurationForCount(count: number): number {
  return Math.min(1050, 640 + Math.max(0, Math.min(count, 14) - 1) * 30);
}

export function useGlideFlash({ version, snapshot, colKeys, repaint, toItem }: GlideFlashOptions) {
  const mapRef = useRef<GlideFlashMap>(new Map());
  const toneMapRef = useRef<Map<string, { stamp: number; tone?: GlideFlashTone; duration: number }>>(new Map());
  const prevRef = useRef<GlideRowSnapshot[] | null>(null);
  /** Peer signal with a backstop so a stale signal cannot leak into a later
   *  local commit's diff if no rows render consumes it. */
  const peerSignalRef = useRef<GlidePendingSignal | null>(null);
  if (peerSignalRef.current === null) {
    peerSignalRef.current = createGlidePendingSignal(GLIDE_FLASH_PENDING_BACKSTOP_MS);
  }
  /** Non-null while a local commit's derived diff is armed; the map holds the
   *  origin grid's directly edited cells to exclude from its own diff. */
  const pendingLocalRef = useRef<PendingLocalChange | null>(null);
  const pendingLocalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const wavesRef = useRef<GlideFlashWaveController | null>(null);
  if (wavesRef.current === null) wavesRef.current = createGlideFlashWaveController();
  const waves = wavesRef.current;
  const instanceIdRef = useRef<symbol | null>(null);
  if (instanceIdRef.current === null) instanceIdRef.current = Symbol('glide-flash-local');

  const repaintRef = useRef(repaint);
  repaintRef.current = repaint;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const colKeysRef = useRef(colKeys);
  colKeysRef.current = colKeys;
  const toItemRef = useRef(toItem);
  toItemRef.current = toItem;

  useEffect(() => {
    const signal = peerSignalRef.current!;
    return subscribeGlidePeerChange(() => {
      // A newer peer signal supersedes queued peer waves from an earlier one.
      waves.peerSignal();
      signal.arm();
    });
  }, [waves]);

  /** Arm (or extend) the next-render derived diff, with an origin's direct
   *  exclusions; a timer backstop clears a stale arm if no render arrives. */
  const armLocal = useCallback((exclude: readonly GlideFlashCell[], origin: boolean) => {
    // Any newer local commit/notify/mark supersedes queued direct, derived and
    // peer waves. Direct marks schedule AFTER this so their own waves survive.
    waves.localCommit();
    const pending = pendingLocalRef.current ?? { origin, exclude: new Map<string, GlideFlashCell>() };
    pending.origin = pending.origin || origin;
    for (const cell of exclude) pending.exclude.set(glideFlashKey(cell.rowKey, cell.colKey), cell);
    pendingLocalRef.current = pending;
    if (pendingLocalTimerRef.current !== null) clearTimeout(pendingLocalTimerRef.current);
    pendingLocalTimerRef.current = setTimeout(() => {
      pendingLocalTimerRef.current = null;
      pendingLocalRef.current = null;
    }, GLIDE_FLASH_PENDING_BACKSTOP_MS);
  }, [waves]);

  useEffect(() => subscribeGlideLocalChange(signal => {
    const origin = signal.origin === instanceIdRef.current;
    // Origin grids exclude their own direct cells; other grids compare every
    // visible cell. An origin-less signal carrying exclusions (modal/Library
    // edits) applies those exclusions to every mounted grid.
    const exclude = signal.origin
      ? (origin ? (signal.exclude ?? []) : [])
      : (signal.exclude ?? []);
    // Targeted external edits (cell reset/modal field) order their ripple from
    // the excluded cell just like an origin grid's own edit.
    armLocal(exclude, origin || (!signal.origin && exclude.length > 0));
  }), [armLocal]);

  /** Broadcast a local commit. The origin grid excludes its directly edited
   *  cells; every other mounted grid diffs without exclusions. */
  const notifyLocal = useCallback((exclude: readonly GlideFlashCell[] = []) => {
    notifyGlideLocalCommit(instanceIdRef.current, exclude);
  }, []);

  const scheduleClear = useCallback((cells: GlideFlashDamage[]) => {
    if (cells.length === 0) return;
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      repaintRef.current(cells);
    }, GLIDE_FLASH_TTL_MS + 60);
    timersRef.current.add(id);
  }, []);

  /** Stamp + repaint a set of cells once (then once after the fade). */
  const flashBatch = useCallback((
    cells: readonly GlideFlashCell[],
    damage?: readonly GlideFlashDamage[],
    tones?: ReadonlyMap<string, GlideFlashTone>,
    durationMs?: number,
  ) => {
    if (cells.length === 0) return;
    const now = performance.now();
    markGlideFlash(mapRef.current, cells, now);
    playFlashTick();
    const duration = durationMs ?? flashDurationForCount(cells.length);
    for (const cell of cells) {
      const key = glideFlashKey(cell.rowKey, cell.colKey);
      toneMapRef.current.set(key, { stamp: now, tone: tones?.get(key), duration });
    }
    const paint: GlideFlashDamage[] = damage
      ? [...damage]
      : cells.flatMap(cell => {
        const item = toItemRef.current(cell.rowKey, cell.colKey);
        return item ? [{ cell: item }] : [];
      });
    if (paint.length === 0) return;
    repaintRef.current(paint);
    scheduleClear(paint);
  }, [scheduleClear]);

  /** Execute planned waves in one controller lane; each wave stamps + repaints. */
  const runWaves = useCallback((
    _kind: GlideFlashWaveKind,
    steps: readonly GlideFlashStaggerStep[],
    damageByKey?: ReadonlyMap<string, GlideFlashDamage> | null,
    tonesByKey?: ReadonlyMap<string, GlideFlashTone>,
    durationMs?: number,
  ) => {
    // Stamp every wave immediately so text updates and flashes land together;
    // the ripple reads through progressively longer fades farther from the source.
    const last = steps.length - 1;
    const overall = durationMs ?? flashDurationForCount(steps.reduce((sum, step) => sum + step.cells.length, 0));
    steps.forEach((step, index) => {
      const damage = damageByKey
        ? step.cells.flatMap(cell => {
          const hit = damageByKey.get(glideFlashKey(cell.rowKey, cell.colKey));
          return hit ? [hit] : [];
        })
        : undefined;
      const duration = last <= 0 ? overall : Math.round(640 + (overall - 640) * (index / last));
      flashBatch(step.cells, damage, tonesByKey, duration);
    });
  }, [flashBatch]);

  const positionOf = useCallback((rowKey: string, colKey: string) => {
    const item = toItemRef.current(rowKey, colKey);
    return item ? { col: item[0], row: item[1] } : null;
  }, []);

  /**
   * Stamp a local commit's directly edited cells. Single-cell marks stay
   * immediate; multi-cell marks wave sequentially (row-major/natural unless
   * `order` is supplied, reduced-motion immediate). A new mark cancels any
   * superseded queued waves; already stamped cells keep their fade timer.
   *
   * `mark` is ONLY for direct local commit callers: it also broadcasts the
   * local-change signal once with these cells as origin exclusions, arming the
   * derived diff on every mounted grid (including this one). Peer/derived wave
   * code uses `markGlideFlash` directly and never broadcasts.
   */
  const mark = useCallback((
    cells: readonly GlideFlashCell[],
    damage?: readonly GlideFlashDamage[],
    order?: readonly GlideFlashCell[],
  ) => {
    // Even an empty direct set (e.g. paste that only appends rows, or a
    // filtered-out new row) still broadcasts the local commit so other grids
    // and derived cells can flash. Broadcast first: the local listener cancels
    // every queued lane (incl. this grid's old direct waves) BEFORE this mark
    // schedules its own waves below, so a mark never cancels itself.
    notifyLocal(cells);
    waves.cancelDirect();
    if (cells.length === 0) return;
    if (cells.length === 1) {
      flashBatch(cells, damage, undefined, flashDurationForCount(cells.length));
      return;
    }
    const damageByKey = damage ? new Map<string, GlideFlashDamage>() : null;
    if (damage && damageByKey) {
      cells.forEach((cell, index) => {
        const hit = damage[index];
        if (hit) damageByKey.set(glideFlashKey(cell.rowKey, cell.colKey), hit);
      });
    }
    const steps = planGlideFlashCellWaves(cells, {
      order,
      positionOf,
      reducedMotion: glidePrefersReducedMotion(),
    });
    const durationMs = flashDurationForCount(cells.length);
    const last = steps.length - 1;
    steps.forEach((step, index) => {
      const damage = damageByKey
        ? step.cells.flatMap(cell => {
          const hit = damageByKey.get(glideFlashKey(cell.rowKey, cell.colKey));
          return hit ? [hit] : [];
        })
        : undefined;
      const duration = last <= 0 ? durationMs : Math.round(640 + (durationMs - 640) * (index / last));
      flashBatch(step.cells, damage, undefined, duration);
    });
  }, [notifyLocal, waves, flashBatch, positionOf]);

  /** The live stamp for one cell (`lastUpdated`), undefined once faded. */
  const stamp = useCallback((rowKey: string, colKey: string) =>
    glideFlashStamp(mapRef.current, rowKey, colKey), []);

  /** Direction of a live numeric change (`up` cost increase / `down` cost
   *  reduction), undefined for neutral text/structural flashes. */
  const tone = useCallback((rowKey: string, colKey: string): GlideFlashTone | undefined => {
    const key = glideFlashKey(rowKey, colKey);
    const entry = toneMapRef.current.get(key);
    if (!entry) return undefined;
    if (performance.now() - entry.stamp >= GLIDE_FLASH_TTL_MS) {
      toneMapRef.current.delete(key);
      return undefined;
    }
    return entry.tone;
  }, []);

  const flashDuration = useCallback((rowKey: string, colKey: string): number | undefined => {
    const entry = toneMapRef.current.get(glideFlashKey(rowKey, colKey));
    if (!entry) return undefined;
    if (performance.now() - entry.stamp >= GLIDE_FLASH_TTL_MS) return undefined;
    return entry.duration;
  }, []);

  // Peer/local consequential edits: diff the visible display snapshots
  // against the last render they saw. Both peer changes and local derived
  // cells flash in ordered waves ~60 ms apart (peer row-major; local derived
  // in propagation order), with peer cells filtered out of local waves.
  useEffect(() => {
    const next = snapshotRef.current();
    const prev = prevRef.current;
    const peerPending = peerSignalRef.current!.consume();
    const localPending = pendingLocalRef.current;
    if (localPending !== null) {
      pendingLocalRef.current = null;
      if (pendingLocalTimerRef.current !== null) {
        clearTimeout(pendingLocalTimerRef.current);
        pendingLocalTimerRef.current = null;
      }
    }
    if (prev) {
      const prevValues = new Map(prev.map(row => [row.key, row.values]));
      const nextValues = new Map(next.map(row => [row.key, row.values]));
      const tonesFor = (cells: readonly GlideFlashCell[]) => {
        const tones = new Map<string, GlideFlashTone>();
        for (const cell of cells) {
          const direction = flashToneOf(prevValues.get(cell.rowKey)?.[cell.colKey], nextValues.get(cell.rowKey)?.[cell.colKey]);
          if (direction) tones.set(glideFlashKey(cell.rowKey, cell.colKey), direction);
        }
        return tones;
      };
      const { peer, localDerived } = planGlideRenderFlash({
        prev,
        next,
        colKeys: colKeysRef.current,
        peerPending,
        localPending: localPending
          ? { origin: localPending.origin, exclude: [...localPending.exclude.values()] }
          : null,
        positionOf,
      });
      if (peerPending) waves.cancelPeer();
      if (peer.length > 0) {
        const steps = planGlideFlashCellWaves(peer, { positionOf, reducedMotion: glidePrefersReducedMotion() });
        runWaves('peer', steps, null, tonesFor(peer), flashDurationForCount(peer.length));
      }
      if (localDerived.length > 0) {
        // A new local derived diff supersedes any still-queued prior derived
        // waves (armLocal already cancelled at signal time; this covers a
        // pending signal re-armed across renders).
        waves.localDerived();
        const steps = planGlideFlashStagger(localDerived, { reducedMotion: glidePrefersReducedMotion() });
        runWaves('derived', steps, null, tonesFor(localDerived), flashDurationForCount(localDerived.length));
      }
    }
    prevRef.current = next;
  }, [version, waves, positionOf, runWaves]);

  useEffect(() => () => {
    for (const timer of timersRef.current) clearTimeout(timer);
    timersRef.current.clear();
    if (pendingLocalTimerRef.current !== null) {
      clearTimeout(pendingLocalTimerRef.current);
      pendingLocalTimerRef.current = null;
    }
    pendingLocalRef.current = null;
    peerSignalRef.current?.clear();
    waves.cancelAll();
    toneMapRef.current.clear();
  }, [waves]);

  return { mark, stamp, tone, flashDuration, notifyLocal };
}


/**
 * Generic form-field guard for the Glide derived-flash signal (TimeField /
 * DurationField). Call `arm()` right before invoking `onChange`, then the
 * layout effect broadcasts a local change ONLY when the committed `value`
 * prop actually changes from its pre-commit baseline. Layout timing matters:
 * the broadcast arms `useGlideFlash` before the grid's passive rows-diff
 * effect consumes it. Draft-only/no-op/rejected onChange calls stay silent.
 * Pass `enabled=false` for draft-only forms (e.g. modals that save later and
 * notify explicitly).
 */
export function useCommittedGlideNotify(value: string, enabled = true) {
  const notifierRef = useRef<ReturnType<typeof createGlideCommitNotifier> | null>(null);
  if (notifierRef.current === null) notifierRef.current = createGlideCommitNotifier();
  const valueRef = useRef(value);
  valueRef.current = value;

  useLayoutEffect(() => {
    if (enabled && notifierRef.current!.observe(value)) notifyGlideLocalChange();
  }, [value, enabled]);

  useEffect(() => () => { notifierRef.current?.clear(); }, []);

  return useCallback(() => {
    if (enabled) notifierRef.current!.arm(valueRef.current);
  }, [enabled]);
}
