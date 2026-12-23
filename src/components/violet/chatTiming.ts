import type { VioletReply } from '../../lib/violet';

/** Duration of the typed-text-to-bubble flight (ms). */
export const QUESTION_FLIGHT_MS = 320;

/** The little "typing…" beat before Violet's answer appears. */
export function typingDelay(reply: Pick<VioletReply, 'text' | 'card'>): number {
  return Math.min(650, 340 + (reply.card ? 150 : 0) + Math.min(160, reply.text.length));
}

/** Per-word reveal delay; long answers compress so the whole text lands fast. */
export function wordRevealDelay(index: number, count: number): number {
  const step = Math.min(18, 320 / Math.max(1, count));
  return Math.min(360, index * step);
}
