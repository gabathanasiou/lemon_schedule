import { useCallback, useRef, useState } from 'react';
import { Scene } from '../types';
import { findSceneNumberCollision } from '../lib/sceneNumbering';
import { notifyGlideLocalChange, type GlideFlashCell } from '../lib/glideFlash';
import SceneNumberCollisionModal from './schedule/SceneNumberCollisionModal';

interface Pending {
  scene: Scene;
  collision: Scene;
}

/**
 * Guards direct scene-number edits against the number-keyed script map: a
 * number already used by another scene would make both show that scene's
 * script, so the edit opens a warn + swap prompt instead of applying silently.
 *
 * Hosts call `trySetSceneNumber(scene, value)` and render `{modal}`:
 * - free number → dispatches `UPDATE_SCENE` immediately, returns true;
 * - collision  → opens the prompt (Cancel keeps the original), returns false.
 * Swap exchanges both numbers in one undo entry.
 */
const defaultLocalFlash = () => notifyGlideLocalChange();

export function useSceneNumberCollisionGuard(
  dispatch: (action: any) => void,
  scenes: Scene[],
  /** Local Glide flash broadcast for an actual scene-number dispatch (origin
   *  grids pass their cell exclusions via `useGlideFlash.notifyLocal`). Never
   *  called for a pending collision prompt or a cancel. */
  onLocalFlash?: (cells: readonly GlideFlashCell[]) => void,
) {
  const [pending, setPending] = useState<Pending | null>(null);
  const scenesRef = useRef(scenes);
  scenesRef.current = scenes;
  const flashLocal = onLocalFlash ?? defaultLocalFlash;

  const trySetSceneNumber = useCallback((scene: Scene, newNumber: string): boolean => {
    const collision = findSceneNumberCollision(scenesRef.current, scene.id, newNumber);
    if (!collision) {
      flashLocal([{ rowKey: scene.id, colKey: 'sceneNumber' }]);
      dispatch({ type: 'UPDATE_SCENE', payload: { id: scene.id, sceneNumber: newNumber } });
      return true;
    }
    setPending({ scene, collision });
    return false;
  }, [dispatch, flashLocal]);

  const cancel = useCallback(() => setPending(null), []);

  const swap = useCallback(() => {
    if (!pending) return;
    const a = scenesRef.current.find(s => s.id === pending.scene.id) ?? pending.scene;
    const b = scenesRef.current.find(s => s.id === pending.collision.id) ?? pending.collision;
    // Both scenes are directly edited by the swap; exclude both from the
    // derived diff. Notify right before the batch dispatches (confirm path).
    flashLocal([
      { rowKey: a.id, colKey: 'sceneNumber' },
      { rowKey: b.id, colKey: 'sceneNumber' },
    ]);
    dispatch({ type: 'BATCH_START' });
    dispatch({ type: 'UPDATE_SCENE', payload: { id: a.id, sceneNumber: b.sceneNumber } });
    dispatch({ type: 'UPDATE_SCENE', payload: { id: b.id, sceneNumber: a.sceneNumber } });
    dispatch({ type: 'BATCH_COMMIT' });
    setPending(null);
  }, [dispatch, pending, flashLocal]);

  const modal = (
    <SceneNumberCollisionModal
      open={!!pending}
      scene={pending?.scene ?? null}
      collision={pending?.collision ?? null}
      onCancel={cancel}
      onSwap={swap}
    />
  );

  return { trySetSceneNumber, modal };
}
