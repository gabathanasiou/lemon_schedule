import { useCallback, useEffect, useRef, useState } from 'react';
import type { GlideColumnViewModel } from '@gabriel/ui-kit';
import { nextElementColumnViewStep } from '../../lib/elementManagerView';

/**
 * Apply a named column layout (Summary / Booking details / Day counts) through
 * the shared 402 column-view actions one step at a time, so the personal
 * column store stays the ONE source of layouts and saved personal presets are
 * never touched. Steps run on re-render because each 402 action derives its
 * next layout from the current resolved layout.
 *
 * No-op safety (roadmap 433 audit): every applied action forces a verification
 * render. If the visible layout did not change (blocked move, hidden/frozen
 * edge), the stale target is cleared instead of lingering to hijack later
 * manual column changes. Blocking frozen identity columns are explicitly
 * unfrozen so a named view can still be reached.
 */
export function useElementColumnViewTarget(model: GlideColumnViewModel | undefined) {
  const targetRef = useRef<readonly string[] | null>(null);
  const lastSigRef = useRef('');
  const stuckRef = useRef(0);
  const stepsRef = useRef(0);
  const [tick, setTick] = useState(0);

  const applyTarget = useCallback((keys: readonly string[]) => {
    if (!model) return;
    targetRef.current = [...keys];
    lastSigRef.current = model.resolved.visibleKeys.join('\u0001');
    stuckRef.current = 0;
    stepsRef.current = 0;
    setTick(t => t + 1);
  }, [model]);

  useEffect(() => {
    if (!model || !targetRef.current) return;
    const sig = model.resolved.visibleKeys.join('\u0001');
    if (sig === lastSigRef.current) {
      stuckRef.current += 1;
    } else {
      lastSigRef.current = sig;
      stuckRef.current = 0;
    }
    if (stuckRef.current > 2 || stepsRef.current > 80) {
      targetRef.current = null;
      return;
    }
    const step = nextElementColumnViewStep(model.resolved.visibleKeys, targetRef.current, {
      frozenKeys: model.resolved.frozenKeys,
      lockedKeys: model.resolved.lockedKeys,
    });
    if (!step) {
      targetRef.current = null;
      return;
    }
    stepsRef.current += 1;
    if (step.kind === 'hide') model.toggleColumn(step.key, false);
    else if (step.kind === 'reveal') model.revealColumns(step.keys);
    else if (step.kind === 'unfreeze') model.setFrozen(step.key, false);
    else model.moveColumn(step.key, step.direction);
    // Always re-run the effect: if the action was a no-op the stuck counter
    // clears the target; if it committed, the next step is computed.
    setTick(t => t + 1);
  }, [model, tick]);

  return { applyTarget };
}
