/** Violet → owning editor modal handoffs (RM-542). Session requests a modal
 * handoff; the mounted owning surface consumes it and opens the same modal it
 * always owns (validation, locks and saving stay there). No project writes. */
export type VioletHandoff =
  | { kind: 'callTimes' }
  | { kind: 'event'; date?: string }
  | { kind: 'addCrew' };

let pending: VioletHandoff | null = null;
const listeners = new Set<() => void>();

export function requestVioletHandoff(handoff: VioletHandoff): void {
  pending = handoff;
  for (const listener of listeners) listener();
}

export function peekVioletHandoff(): VioletHandoff | null {
  return pending;
}

/** Consume the pending handoff when its kind is accepted by this surface. */
export function consumeVioletHandoff(kinds: VioletHandoff['kind'][]): VioletHandoff | null {
  if (!pending || !kinds.includes(pending.kind)) return null;
  const value = pending;
  pending = null;
  return value;
}

export function subscribeVioletHandoff(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
