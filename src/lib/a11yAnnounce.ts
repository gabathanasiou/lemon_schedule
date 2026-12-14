export const A11Y_ANNOUNCE_EVENT = 'lemon:a11y-announce';

/** Dispatch a polite announcement for the `LiveStatus` region in `doc`. */
export function announce(message: string, doc?: Document | null): void {
  const target = doc ?? (typeof document !== 'undefined' ? document : null);
  const text = message.trim();
  if (!target || !text) return;
  const Ctor = target.defaultView?.CustomEvent ?? CustomEvent;
  target.dispatchEvent(new Ctor(A11Y_ANNOUNCE_EVENT, { detail: { message: text } }));
}
