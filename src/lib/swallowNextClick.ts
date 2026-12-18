/**
 * Swallow the browser's synthesized click for the gesture that just ran on
 * pointerdown. When a surface closes on pointerdown (touch scrims, keypad
 * actions), the later click can hit-test through to the app underneath and
 * select a row or press a control. Swallow exactly one click at this point;
 * any other click or a later pointerdown cleans up the listener.
 */
export function swallowNextClick(doc: Document, x: number, y: number): void {
  let timer = 0;
  const cleanup = () => {
    doc.removeEventListener('click', swallow, true);
    doc.removeEventListener('pointerdown', onNextPointerDown, true);
    if (timer) window.clearTimeout(timer);
  };
  const swallow = (event: MouseEvent) => {
    if (Math.hypot(event.clientX - x, event.clientY - y) > 14) {
      cleanup();
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    cleanup();
  };
  const onNextPointerDown = () => cleanup();
  doc.addEventListener('click', swallow, true);
  doc.addEventListener('pointerdown', onNextPointerDown, true);
  timer = window.setTimeout(cleanup, 600);
}
