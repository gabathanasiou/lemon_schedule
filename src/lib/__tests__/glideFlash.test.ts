import { describe, it, expect, vi } from 'vitest';
import {
  GLIDE_FLASH_MAX_STAGGER_STEPS,
  GLIDE_FLASH_PENDING_BACKSTOP_MS,
  GLIDE_FLASH_STAGGER_MS,
  GLIDE_FLASH_TTL_MS,
  cancelGlideFlashWaveTimers,
  createGlideCommitNotifier,
  createGlideFlashWaveController,
  createGlidePendingSignal,
  diffGlideRows,
  diffGlideRowsExcluding,
  glideFlashKey,
  glideFlashStamp,
  glidePrefersReducedMotion,
  markGlideFlash,
  notifyGlideLocalChange,
  notifyGlideLocalCommit,
  notifyGlidePeerChange,
  orderGlideFlashCellList,
  orderGlideFlashCells,
  planGlideFlashCellWaves,
  planGlideFlashStagger,
  planGlideRenderFlash,
  pruneGlideFlash,
  runGlideFlashWaves,
  snapshotGlideRows,
  subscribeGlideLocalChange,
  subscribeGlidePeerChange,
  type GlideLocalChangeSignal,
  type GlideRowSnapshot,
} from '../glideFlash';

/**
 * Roadmap 364 — the pure half of the Glide change flash: the stamp map (mark /
 * active / prune with the fade TTL) and the visible-row diff that turns a peer
 * action or S3.5 reload into the cells that actually changed. The canvas paint
 * (Glide's `lastUpdated` fade) is a rule-7 manual check.
 */

describe('glideFlash stamp map', () => {
  it('marks cells by stable row + column key', () => {
    const map = new Map<string, number>();
    markGlideFlash(map, [{ rowKey: 'scene-a', colKey: 'set' }], 1000);
    expect(map.get(glideFlashKey('scene-a', 'set'))).toBe(1000);
    expect(map.has(glideFlashKey('scene-b', 'set'))).toBe(false);
  });

  it('reports a stamp while the fade runs and drops it at the TTL', () => {
    const map = new Map<string, number>();
    markGlideFlash(map, [{ rowKey: 'a', colKey: 'cast' }], 1000);
    expect(glideFlashStamp(map, 'a', 'cast', 1000)).toBe(1000);
    expect(glideFlashStamp(map, 'a', 'cast', 1000 + GLIDE_FLASH_TTL_MS - 1)).toBe(1000);
    expect(glideFlashStamp(map, 'a', 'cast', 1000 + GLIDE_FLASH_TTL_MS)).toBeUndefined();
  });

  it('re-marking refreshes the stamp', () => {
    const map = new Map<string, number>();
    markGlideFlash(map, [{ rowKey: 'a', colKey: 'set' }], 1000);
    markGlideFlash(map, [{ rowKey: 'a', colKey: 'set' }], 1200);
    expect(glideFlashStamp(map, 'a', 'set', 1250)).toBe(1200);
  });

  it('prunes only expired stamps and keeps live ones', () => {
    const map = new Map<string, number>();
    markGlideFlash(map, [{ rowKey: 'old', colKey: 'set' }], 1000);
    markGlideFlash(map, [{ rowKey: 'new', colKey: 'set' }], 1000 + GLIDE_FLASH_TTL_MS - 10);
    pruneGlideFlash(map, 1000 + GLIDE_FLASH_TTL_MS);
    expect(map.has(glideFlashKey('old', 'set'))).toBe(false);
    expect(map.has(glideFlashKey('new', 'set'))).toBe(true);
  });
});

describe('diffGlideRows', () => {
  const before: GlideRowSnapshot[] = [
    { key: 's1', values: { set: 'KITCHEN', cast: '1,2', notes: '' } },
    { key: 's2', values: { set: 'STREET', cast: '3', notes: 'ok' } },
  ];

  it('returns only the cells whose value changed', () => {
    const after: GlideRowSnapshot[] = [
      { key: 's1', values: { set: 'KITCHEN', cast: '1,2,4', notes: '' } },
      { key: 's2', values: { set: 'STREET', cast: '3', notes: 'ok' } },
    ];
    expect(diffGlideRows(before, after, ['set', 'cast', 'notes']))
      .toEqual([{ rowKey: 's1', colKeys: ['cast'] }]);
  });

  it('never flashes unchanged rows or structural add/remove', () => {
    const after: GlideRowSnapshot[] = [
      { key: 's1', values: { set: 'KITCHEN', cast: '1,2', notes: '' } },
      { key: 's3', values: { set: 'NEW', cast: '9', notes: '' } },
    ];
    expect(diffGlideRows(before, after, ['set', 'cast', 'notes'])).toEqual([]);
  });

  it('compares only the requested columns (actions/controls never flash)', () => {
    const after: GlideRowSnapshot[] = [
      { key: 's2', values: { set: 'STREET', cast: '3', notes: 'changed', actions: 'x' } },
    ];
    expect(diffGlideRows(
      [{ key: 's2', values: { set: 'STREET', cast: '3', notes: 'ok', actions: 'y' } }],
      after,
      ['set', 'cast', 'notes'],
    )).toEqual([{ rowKey: 's2', colKeys: ['notes'] }]);
  });

  it('treats a missing value as empty (cells clear + fill symmetrically)', () => {
    expect(diffGlideRows(
      [{ key: 's1', values: { set: 'KITCHEN' } }],
      [{ key: 's1', values: { set: '' } }],
      ['set'],
    )).toEqual([{ rowKey: 's1', colKeys: ['set'] }]);
  });
});

describe('snapshotGlideRows / flashValue', () => {
  const rows = [
    { key: 'd1', call: '=nextStage()', actual: '08:00', notes: 'Day 1' },
    { key: 'd2', call: '=nextStage()', actual: '', notes: '' },
  ];
  const keyFor = (row: Record<string, string>, index: number) => `${row.key}:${index}`;

  it('defaults to raw row values when no flashValue is supplied', () => {
    expect(snapshotGlideRows(rows, keyFor, ['call', 'actual', 'notes'])).toEqual([
      { key: 'd1:0', values: { call: '=nextStage()', actual: '08:00', notes: 'Day 1' } },
      { key: 'd2:1', values: { call: '=nextStage()', actual: '', notes: '' } },
    ]);
  });

  it('uses displayed/resolved values for diffing and ignores raw expression churn', () => {
    const flashValue = (row: Record<string, string>, _index: number, colKey: string) => {
      if (colKey === 'call') return row.key === 'd1' ? '07:30' : '—';
      return row[colKey] ?? '';
    };
    const before = snapshotGlideRows(rows, keyFor, ['call', 'actual', 'notes'], flashValue);
    expect(before[0].values.call).toBe('07:30');
    expect(before[1].values.call).toBe('—');
    // Same displayed value even though the raw expression text changed.
    const renamed = [{ ...rows[0], call: '=nextStageV2()' }, rows[1]];
    const after = snapshotGlideRows(renamed, keyFor, ['call', 'actual', 'notes'], flashValue);
    expect(diffGlideRows(before, after, ['call', 'actual', 'notes'])).toEqual([]);
    // A changed displayed value does flash.
    const changed = [{ ...rows[0], actual: '07:45' }, rows[1]];
    const next = snapshotGlideRows(changed, keyFor, ['call', 'actual', 'notes'], flashValue);
    expect(diffGlideRows(before, next, ['call', 'actual', 'notes']))
      .toEqual([{ rowKey: 'd1:0', colKeys: ['actual'] }]);
  });
});

describe('local derived diff / exclusions', () => {
  const before: GlideRowSnapshot[] = [
    { key: 'r1', values: { call: '07:00', wrap: '19:00', notes: '' } },
    { key: 'r2', values: { call: '08:00', wrap: '20:00', notes: '' } },
  ];
  const after: GlideRowSnapshot[] = [
    { key: 'r1', values: { call: '06:30', wrap: '18:30', notes: '' } },
    { key: 'r2', values: { call: '08:00', wrap: '20:00', notes: 'changed' } },
  ];

  it('excludes directly edited origin cells but keeps derived cells', () => {
    // Origin edited r1.call (already handled directly); r1.wrap is derived and
    // r2.notes changed elsewhere as a consequence.
    expect(diffGlideRowsExcluding(before, after, ['call', 'wrap', 'notes'], [
      { rowKey: 'r1', colKey: 'call' },
    ])).toEqual([
      { rowKey: 'r1', colKeys: ['wrap'] },
      { rowKey: 'r2', colKeys: ['notes'] },
    ]);
  });

  it('without exclusions (other mounted grids) flashes every changed cell', () => {
    expect(diffGlideRowsExcluding(before, after, ['call', 'wrap', 'notes'])).toEqual([
      { rowKey: 'r1', colKeys: ['call', 'wrap'] },
      { rowKey: 'r2', colKeys: ['notes'] },
    ]);
  });

  it('excluding every changed cell yields no changes (single-cell typing does not flash itself)', () => {
    const singleBefore: GlideRowSnapshot[] = [{ key: 'r1', values: { call: '07:00' } }];
    const singleAfter: GlideRowSnapshot[] = [{ key: 'r1', values: { call: '07:30' } }];
    expect(diffGlideRowsExcluding(singleBefore, singleAfter, ['call'], [
      { rowKey: 'r1', colKey: 'call' },
    ])).toEqual([]);
    expect(diffGlideRowsExcluding(singleBefore, singleAfter, ['call'], [
      { rowKey: 'r2', colKey: 'call' },
    ])).toEqual([{ rowKey: 'r1', colKeys: ['call'] }]);
  });
});

describe('peer/local overlap & backstop', () => {
  const prev: GlideRowSnapshot[] = [
    { key: 'r1', values: { call: '07:00', wrap: '19:00', notes: '' } },
    { key: 'r2', values: { call: '08:00', notes: 'old' } },
  ];
  const next: GlideRowSnapshot[] = [
    // r1.call is the local direct edit; r1.wrap is derived from it.
    { key: 'r1', values: { call: '07:30', wrap: '19:30', notes: '' } },
    // r2 is a genuine peer change that must survive the overlap.
    { key: 'r2', values: { call: '08:30', notes: 'peer' } },
  ];
  const keys = ['call', 'wrap', 'notes'];
  const keyOf = (cells: { rowKey: string; colKey: string }[]) => cells.map(c => `${c.rowKey}.${c.colKey}`);

  it('a peer signal overlapping a local direct edit never re-stamps the excluded cell', () => {
    const plan = planGlideRenderFlash({
      prev,
      next,
      colKeys: keys,
      peerPending: true,
      localPending: { origin: true, exclude: [{ rowKey: 'r1', colKey: 'call' }] },
    });
    // Single-cell typing: the direct call never flashes via the peer diff.
    expect(keyOf(plan.peer)).not.toContain('r1.call');
    // Genuine peer changes to other cells still flash.
    expect(keyOf(plan.peer)).toContain('r2.call');
    expect(keyOf(plan.peer)).toContain('r2.notes');
    // Local derived cells not already peer-handled are ordered for local waves.
    expect(keyOf(plan.localDerived)).toEqual([]);
  });

  it('batch direct cells stay out of peer marking while other peer cells wave', () => {
    const plan = planGlideRenderFlash({
      prev,
      next,
      colKeys: keys,
      peerPending: true,
      localPending: {
        origin: true,
        exclude: [
          { rowKey: 'r1', colKey: 'call' },
          { rowKey: 'r1', colKey: 'wrap' },
        ],
      },
    });
    expect(keyOf(plan.peer)).toEqual(['r2.call', 'r2.notes']);
    expect(keyOf(plan.localDerived)).toEqual([]);
  });

  it('a local derived cell is not double-stamped when a peer wave already handled it', () => {
    const plan = planGlideRenderFlash({
      prev,
      next,
      colKeys: keys,
      peerPending: true,
      localPending: { origin: true, exclude: [{ rowKey: 'r1', colKey: 'call' }] },
    });
    const peerSet = new Set(keyOf(plan.peer));
    for (const cell of plan.localDerived) expect(peerSet.has(`${cell.rowKey}.${cell.colKey}`)).toBe(false);
  });

  it('non-origin local grids receive peer changes without exclusions and avoid duplicate waves', () => {
    const plan = planGlideRenderFlash({
      prev,
      next,
      colKeys: keys,
      peerPending: true,
      localPending: { origin: false, exclude: [] },
    });
    expect(keyOf(plan.peer)).toEqual(['r1.call', 'r1.wrap', 'r2.call', 'r2.notes']);
    expect(plan.localDerived).toEqual([]);
  });

  it('without a peer signal local derived diff still excludes direct cells', () => {
    const plan = planGlideRenderFlash({
      prev,
      next,
      colKeys: keys,
      peerPending: false,
      localPending: { origin: true, exclude: [{ rowKey: 'r1', colKey: 'call' }] },
    });
    expect(plan.peer).toEqual([]);
    expect(keyOf(plan.localDerived)).toEqual(['r1.wrap', 'r2.call', 'r2.notes']);
  });

  it('stale peer signals expire after the backstop and are cleared on consume/unmount', () => {
    vi.useFakeTimers();
    try {
      const signal = createGlidePendingSignal(GLIDE_FLASH_PENDING_BACKSTOP_MS);
      signal.arm();
      expect(signal.isPending()).toBe(true);
      vi.advanceTimersByTime(GLIDE_FLASH_PENDING_BACKSTOP_MS - 1);
      expect(signal.isPending()).toBe(true);
      vi.advanceTimersByTime(1);
      // No render arrived: the stale peer signal must not leak into a later
      // local commit's diff.
      expect(signal.isPending()).toBe(false);
      expect(signal.consume()).toBe(false);

      // A re-arm extends the existing window and consume cancels its timer.
      signal.arm();
      vi.advanceTimersByTime(200);
      signal.arm();
      vi.advanceTimersByTime(400);
      expect(signal.isPending()).toBe(true);
      expect(signal.consume()).toBe(true);
      expect(signal.isPending()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);

      // clear() is the unmount path: cancels the pending backstop timer.
      signal.arm();
      signal.clear();
      expect(signal.isPending()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('local-change broadcast', () => {
  it('direct local mark helper broadcasts ONE signal with origin + exclusions; raw map marking stays silent', () => {
    const seen: GlideLocalChangeSignal[] = [];
    const off = subscribeGlideLocalChange(signal => seen.push(signal));
    try {
      const origin = Symbol('origin');
      const cells = [{ rowKey: 'r1', colKey: 'call' }];
      notifyGlideLocalCommit(origin, cells);
      expect(seen).toHaveLength(1);
      expect(seen[0]).toEqual({ origin, exclude: cells });
      // Peer/derived wave painting uses markGlideFlash directly and must not
      // re-arm the local derived broadcast.
      markGlideFlash(new Map(), cells, 1000);
      expect(seen).toHaveLength(1);
    } finally {
      off();
    }
  });

  it('notifies all local listeners and unsubscribes cleanly', () => {
    const seen: GlideLocalChangeSignal[] = [];
    const seenOther: GlideLocalChangeSignal[] = [];
    const offA = subscribeGlideLocalChange(signal => seen.push(signal));
    const offB = subscribeGlideLocalChange(signal => seenOther.push(signal));
    const origin = Symbol('origin');
    const exclude = [{ rowKey: 'r1', colKey: 'call' }];
    notifyGlideLocalChange({ origin, exclude });
    expect(seen).toEqual([{ origin, exclude }]);
    expect(seenOther).toEqual([{ origin, exclude }]);
    // Generic non-inline callers can notify without an origin/exclusions.
    notifyGlideLocalChange();
    expect(seen[1]).toEqual({});
    offA();
    notifyGlideLocalChange({ origin, exclude });
    expect(seen).toHaveLength(2);
    expect(seenOther).toHaveLength(3);
    offB();
    notifyGlideLocalChange();
    expect(seenOther).toHaveLength(3);
  });

  it('keeps the peer signal separate from the local signal', () => {
    let peerCalls = 0;
    let localCalls = 0;
    const offPeer = subscribeGlidePeerChange(() => { peerCalls++; });
    const offLocal = subscribeGlideLocalChange(() => { localCalls++; });
    notifyGlidePeerChange();
    expect(peerCalls).toBe(1);
    expect(localCalls).toBe(0);
    notifyGlideLocalChange();
    expect(peerCalls).toBe(1);
    expect(localCalls).toBe(1);
    offPeer();
    offLocal();
    notifyGlidePeerChange();
    notifyGlideLocalChange();
    expect(peerCalls).toBe(1);
    expect(localCalls).toBe(1);
  });
});

describe('derived-flash ordering & stagger plan', () => {
  const stageCol: Record<string, number> = {
    pickup: 0, arrive: 1, hmua: 2, costume: 3, onSet: 4,
    c0: 0, c1: 1,
  };
  const positionOf = (rowKey: string, colKey: string) => {
    const col = stageCol[colKey];
    if (col === undefined) return null;
    return { row: rowKey === 'r1' ? 0 : 1, col };
  };

  it('orders the Call Times chain by distance from the edited stage', () => {
    // Edit Costume (+2h): HMU (1) → Arrive (2) → Pickup (3).
    expect(orderGlideFlashCells(
      [{ rowKey: 'r1', colKeys: ['pickup', 'arrive', 'hmua'] }],
      { origin: true, direct: [{ rowKey: 'r1', colKey: 'costume' }], positionOf },
    )).toEqual([
      { rowKey: 'r1', colKey: 'hmua' },
      { rowKey: 'r1', colKey: 'arrive' },
      { rowKey: 'r1', colKey: 'pickup' },
    ]);
    // Edit anchor On Set: Costume (1) → HMU (2) → Arrive (3) → Pickup (4).
    expect(orderGlideFlashCells(
      [{ rowKey: 'r1', colKeys: ['pickup', 'arrive', 'hmua', 'costume'] }],
      { origin: true, direct: [{ rowKey: 'r1', colKey: 'onSet' }], positionOf },
    ).map(cell => cell.colKey)).toEqual(['costume', 'hmua', 'arrive', 'pickup']);
  });

  it('breaks equal distances by row/column natural order', () => {
    // Edit Arrive (col 1): Pickup (col 0) and HMU (col 2) are both distance 1.
    expect(orderGlideFlashCells(
      [{ rowKey: 'r1', colKeys: ['hmua', 'pickup'] }],
      { origin: true, direct: [{ rowKey: 'r1', colKey: 'arrive' }], positionOf },
    ).map(cell => cell.colKey)).toEqual(['pickup', 'hmua']);
  });

  it('orders other grids row-major regardless of diff ordering', () => {
    expect(orderGlideFlashCells(
      [
        { rowKey: 'r2', colKeys: ['c1', 'c0'] },
        { rowKey: 'r1', colKeys: ['c1', 'c0'] },
      ],
      { origin: false, positionOf },
    ).map(cell => `${cell.rowKey}.${cell.colKey}`)).toEqual([
      'r1.c0', 'r1.c1', 'r2.c0', 'r2.c1',
    ]);
  });

  it('staggers waves with accelerating intervals so long cascades finish promptly', () => {
    const cells = Array.from({ length: 10 }, (_, i) => ({ rowKey: 'r1', colKey: `s${i}` }));
    const steps = planGlideFlashStagger(cells);
    expect(GLIDE_FLASH_STAGGER_MS).toBe(60);
    expect(GLIDE_FLASH_MAX_STAGGER_STEPS).toBe(14);
    expect(steps.map(step => step.delay)).toEqual([0, 60, 107, 143, 172, 194, 211, 225, 235, 244]);
    expect(steps[0].cells).toEqual([cells[0]]);
    expect(steps[5].cells).toEqual([cells[5]]);
    // Each wave contains one cell until the high cap; intervals shrink over time.
    expect(steps.map(step => step.cells.length)).toEqual(Array(10).fill(1));
    const intervals = steps.slice(1).map((step, i) => step.delay - steps[i].delay);
    expect(intervals.every((gap, i) => i === 0 || gap <= intervals[i - 1])).toBe(true);
    expect(steps.reduce((sum, step) => sum + step.cells.length, 0)).toBe(cells.length);
  });

  it('marks every derived cell immediately under reduced motion', () => {
    const cells = Array.from({ length: 5 }, (_, i) => ({ rowKey: 'r1', colKey: `s${i}` }));
    expect(planGlideFlashStagger(cells, { reducedMotion: true })).toEqual([{ delay: 0, cells }]);
    expect(planGlideFlashStagger(cells, { reducedMotion: true }).every(step => step.delay === 0)).toBe(true);
    // No browser window (unit/SSR/test runs) resolves to immediate determinism.
    expect(glidePrefersReducedMotion()).toBe(true);
    // Zero stagger behaves like reduced motion (no delayed waves).
    expect(planGlideFlashStagger(cells, { staggerMs: 0 })).toEqual([{ delay: 0, cells }]);
  });

  it('supports custom stagger spacing and step caps', () => {
    const cells = Array.from({ length: 4 }, (_, i) => ({ rowKey: 'r1', colKey: `s${i}` }));
    const steps = planGlideFlashStagger(cells, { staggerMs: 50, maxSteps: 2 });
    expect(steps.map(step => step.delay)).toEqual([0, 50, 89]);
    expect(steps[2].cells).toEqual([cells[2], cells[3]]);
  });
});

describe('shared mark/peer waves & timer cleanup', () => {
  const positions: Record<string, { row: number; col: number }> = {
    r1: { row: 0, col: 0 },
    'r1.a': { row: 0, col: 0 }, 'r1.b': { row: 0, col: 1 }, 'r1.c': { row: 0, col: 2 },
    'r2.a': { row: 1, col: 0 }, 'r2.b': { row: 1, col: 1 }, 'r2.c': { row: 1, col: 2 },
  };
  const positionOf = (rowKey: string, colKey: string) => {
    const hit = positions[`${rowKey}.${colKey}`];
    if (hit) return hit;
    if (rowKey === 'r1' || rowKey === 'r2') {
      const col = Number(colKey);
      if (Number.isFinite(col)) return { row: rowKey === 'r1' ? 0 : 1, col };
    }
    return null;
  };
  const cell = (rowKey: string, colKey: string) => ({ rowKey, colKey });

  it('orders a multi-cell mark row-major or by an explicit order', () => {
    const cells = [cell('r2', 'b'), cell('r1', 'c'), cell('r1', 'a'), cell('r2', 'a')];
    expect(orderGlideFlashCellList(cells, { positionOf }).map(c => `${c.rowKey}.${c.colKey}`)).toEqual([
      'r1.a', 'r1.c', 'r2.a', 'r2.b',
    ]);
    // Explicit propagation order wins over natural row-major.
    expect(orderGlideFlashCellList(cells, {
      positionOf,
      order: [cell('r2', 'b'), cell('r1', 'c'), cell('r1', 'a')],
    }).map(c => `${c.rowKey}.${c.colKey}`)).toEqual([
      'r2.b', 'r1.c', 'r1.a', 'r2.a',
    ]);
  });

  it('plans multi-cell mark waves at 60ms intervals with the 360ms cap; single cells stay immediate', () => {
    const single = cell('r1', 'a');
    expect(planGlideFlashCellWaves([single], { positionOf, reducedMotion: false }))
      .toEqual([{ delay: 0, cells: [single] }]);

    const cells = Array.from({ length: 9 }, (_, i) => cell(i < 5 ? 'r1' : 'r2', String(i < 5 ? i : i - 5)));
    const steps = planGlideFlashCellWaves(cells.reverse(), { positionOf, reducedMotion: false });
    expect(steps.map(step => step.delay)).toEqual([0, 60, 107, 143, 172, 194, 211, 225, 235]);
    expect(steps.flatMap(step => step.cells).map(c => `${c.rowKey}.${c.colKey}`)).toEqual([
      'r1.0', 'r1.1', 'r1.2', 'r1.3', 'r1.4', 'r2.0', 'r2.1', 'r2.2', 'r2.3',
    ]);
    expect(steps[0].cells).toEqual([cell('r1', '0')]);
    expect(steps[8].cells).toEqual([cell('r2', '3')]);
  });

  it('plans peer waves row-major and supports explicit order and reduced motion', () => {
    const cells = [cell('r2', 'b'), cell('r1', 'c'), cell('r1', 'a')];
    const peerSteps = planGlideFlashCellWaves(cells, { positionOf, reducedMotion: false });
    expect(peerSteps.map(step => step.cells.map(c => c.colKey))).toEqual([['a'], ['c'], ['b']]);
    expect(peerSteps.map(step => step.delay)).toEqual([0, 60, 107]);

    const explicit = planGlideFlashCellWaves(cells, {
      positionOf,
      reducedMotion: false,
      order: [cell('r2', 'b'), cell('r1', 'c'), cell('r1', 'a')],
    });
    expect(explicit.flatMap(step => step.cells).map(c => `${c.rowKey}.${c.colKey}`)).toEqual([
      'r2.b', 'r1.c', 'r1.a',
    ]);

    expect(planGlideFlashCellWaves(cells, { positionOf, reducedMotion: true }))
      .toEqual([{ delay: 0, cells: [cell('r1', 'a'), cell('r1', 'c'), cell('r2', 'b')] }]);
  });

  it('runs wave timers in order and cancels queued timers cleanly', () => {
    vi.useFakeTimers();
    try {
      const cells = [cell('r1', 'a'), cell('r1', 'b'), cell('r1', 'c')];
      const steps = planGlideFlashCellWaves(cells, { positionOf, reducedMotion: false });
      const timers = new Set<ReturnType<typeof setTimeout>>();
      const seen: string[] = [];
      runGlideFlashWaves(steps, step => {
        seen.push(step.cells.map(c => c.colKey).join(','));
      }, timers);
      // First wave is synchronous; later waves are queued.
      expect(seen).toEqual(['a']);
      expect(timers.size).toBe(2);
      vi.advanceTimersByTime(59);
      expect(seen).toEqual(['a']);
      vi.advanceTimersByTime(1);
      expect(seen).toEqual(['a', 'b']);
      expect(timers.size).toBe(1);
      // A newer mark/unmount cancels superseded queued waves.
      cancelGlideFlashWaveTimers(timers);
      expect(timers.size).toBe(0);
      vi.advanceTimersByTime(GLIDE_FLASH_TTL_MS * 3);
      expect(seen).toEqual(['a', 'b']);
    } finally {
      vi.useRealTimers();
    }
  });
});


describe('wave controller supersession (mark / local / peer lanes)', () => {
  const cells3 = [
    { rowKey: 'r1', colKey: 'call' },
    { rowKey: 'r1', colKey: 'wrap' },
    { rowKey: 'r1', colKey: 'notes' },
  ];
  const multiSteps = (cells = cells3) => planGlideFlashStagger(cells, { reducedMotion: false });

  it('a direct mark cancels prior direct waves but never cancels its own queued waves', () => {
    vi.useFakeTimers();
    try {
      const waves = createGlideFlashWaveController();
      const seen: string[] = [];
      const label = (step: { cells: { colKey: string }[] }) => step.cells.map(c => c.colKey).join(',');
      waves.mark(multiSteps(), step => seen.push(`a:${label(step)}`));
      // First wave is synchronous; the newer mark supersedes the prior queued one.
      expect(seen).toEqual(['a:call']);
      expect(waves.queued()).toEqual({ direct: 2, derived: 0, peer: 0 });

      waves.mark(multiSteps(), step => seen.push(`b:${label(step)}`));
      expect(seen).toEqual(['a:call', 'b:call']);
      expect(waves.queued().direct).toBe(2);
      vi.advanceTimersByTime(200);
      // Old mark's queued wrap/notes waves never fire; the new mark's own do.
      expect(seen).toEqual(['a:call', 'b:call', 'b:wrap', 'b:notes']);
      expect(waves.queued().direct).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('an empty mark / local commit cancels stale queued direct, derived and peer waves', () => {
    vi.useFakeTimers();
    try {
      const waves = createGlideFlashWaveController();
      const seen: string[] = [];
      waves.mark(multiSteps(), step => seen.push(`direct:${step.cells[0].colKey}`));
      waves.run('derived', multiSteps(), step => seen.push(`derived:${step.cells[0].colKey}`));
      waves.run('peer', multiSteps(), step => seen.push(`peer:${step.cells[0].colKey}`));
      // Immediate delay-0 waves fired; later waves are queued in all 3 lanes.
      expect(waves.queued()).toEqual({ direct: 2, derived: 2, peer: 2 });
      expect(seen).toHaveLength(3);

      // Empty mark path: notifyLocal -> local listener localCommit cancels all
      // queued lanes, then mark([]) cancels direct again and schedules nothing.
      waves.localCommit();
      waves.mark([], () => seen.push('stale-empty'));
      expect(waves.queued()).toEqual({ direct: 0, derived: 0, peer: 0 });
      vi.advanceTimersByTime(GLIDE_FLASH_TTL_MS * 2);
      expect(seen).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a local notify without a direct mark still cancels all queued waves', () => {
    vi.useFakeTimers();
    try {
      const waves = createGlideFlashWaveController();
      const seen: string[] = [];
      waves.mark(multiSteps(), () => seen.push('direct'));
      waves.run('derived', multiSteps(), () => seen.push('derived'));
      waves.run('peer', multiSteps(), () => seen.push('peer'));
      expect(seen).toHaveLength(3);
      // notifyGlideLocalChange() from a generic form field.
      waves.localCommit();
      expect(waves.queued()).toEqual({ direct: 0, derived: 0, peer: 0 });
      vi.advanceTimersByTime(GLIDE_FLASH_TTL_MS * 2);
      expect(seen).toEqual(['direct', 'derived', 'peer']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a newer peer signal cancels prior queued peer waves only; local commit cancels peer waves', () => {
    vi.useFakeTimers();
    try {
      const waves = createGlideFlashWaveController();
      const seen: string[] = [];
      waves.mark(multiSteps(), step => seen.push(`direct:${step.cells[0].colKey}`));
      waves.run('derived', multiSteps(), step => seen.push(`derived:${step.cells[0].colKey}`));
      waves.run('peer', multiSteps(), step => seen.push(`peerA:${step.cells[0].colKey}`));
      expect(seen).toHaveLength(3);

      // Peer signal cancels only queued peer waves; local lanes keep going.
      waves.peerSignal();
      expect(waves.queued()).toEqual({ direct: 2, derived: 2, peer: 0 });
      waves.run('peer', multiSteps(), step => seen.push(`peerB:${step.cells[0].colKey}`));
      expect(seen[seen.length - 1]).toBe('peerB:call');
      vi.advanceTimersByTime(200);
      expect(seen.filter(s => s.startsWith('peerA'))).toEqual(['peerA:call']);
      expect(seen.filter(s => s.startsWith('peerB'))).toEqual(['peerB:call', 'peerB:wrap', 'peerB:notes']);
      expect(seen.some(s => s === 'direct:wrap')).toBe(true);
      expect(seen.some(s => s === 'derived:wrap')).toBe(true);

      // A local commit cancels a new peer wave's queued lanes too.
      waves.run('peer', multiSteps(), step => seen.push(`peerC:${step.cells[0].colKey}`));
      expect(waves.queued().peer).toBe(2);
      waves.localCommit();
      expect(waves.queued()).toEqual({ direct: 0, derived: 0, peer: 0 });
      vi.advanceTimersByTime(200);
      expect(seen.filter(s => s.startsWith('peerC'))).toEqual(['peerC:call']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a new local derived diff supersedes prior derived waves and cancelAll clears every lane', () => {
    vi.useFakeTimers();
    try {
      const waves = createGlideFlashWaveController();
      const seen: string[] = [];
      waves.run('derived', multiSteps(), step => seen.push(`a:${step.cells[0].colKey}`));
      waves.localDerived();
      waves.run('derived', multiSteps(), step => seen.push(`b:${step.cells[0].colKey}`));
      vi.advanceTimersByTime(200);
      expect(seen).toEqual(['a:call', 'b:call', 'b:wrap', 'b:notes']);

      waves.mark(multiSteps(), () => seen.push('direct'));
      waves.run('derived', multiSteps(), () => seen.push('derived'));
      waves.run('peer', multiSteps(), () => seen.push('peer'));
      expect(vi.getTimerCount()).toBe(6);
      waves.cancelAll();
      expect(waves.queued()).toEqual({ direct: 0, derived: 0, peer: 0 });
      expect(vi.getTimerCount()).toBe(0);
      const fired = seen.length;
      vi.advanceTimersByTime(200);
      expect(seen.length).toBe(fired);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('committed-value Glide notify guard', () => {
  it('notifies only when the committed value actually changes, once per arm', () => {
    const notifier = createGlideCommitNotifier();
    expect(notifier.observe('07:30')).toBe(false); // never armed
    notifier.arm('07:00');
    expect(notifier.isArmed()).toBe(true);
    // Rejected / no-op / draft-only commit: prop stays at baseline.
    expect(notifier.observe('07:00')).toBe(false);
    expect(notifier.observe('07:30')).toBe(true);
    // One-shot: the next value change (e.g. undo/peer) is not double-broadcast.
    expect(notifier.observe('07:45')).toBe(false);
    expect(notifier.isArmed()).toBe(false);
    // Re-arm for a new edit, and clear() cancels a pending arm (unmount).
    notifier.arm('08:00');
    notifier.clear();
    expect(notifier.observe('09:00')).toBe(false);
  });
});
