import React, { useState, useEffect, useRef } from 'react';
import { getMarqueeMode, getTransientMarquee, setTransientMarquee } from './useLongPressMenu';
import { useCurrentWindow, useCurrentDocument } from './popoutTarget';
import { IS_TOUCH_CAPABLE, isTouchLike, getLastPointerType, useLastPointerType } from './device';

interface MarqueeBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

let _addMode = false;
let _listenersInitialized = false;
const _marqueeJustEndedRef = { current: false };
const _addModeListeners = new Set<() => void>();

let _marqueeActive = false;
const _marqueeActiveListeners = new Set<() => void>();

export function isAddModeActive() { return _addMode; }

export function useAddMode(): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick(n => n + 1);
    _addModeListeners.add(fn);
    return () => { _addModeListeners.delete(fn); };
  }, []);
  return _addMode;
}

/** Re-exported from device.ts — the pointer-type tracker lives there now. */
export { getLastPointerType, useLastPointerType };

/**
 * Whether to show touch-first UI (e.g. the duration keypad instead of inline
 * inputs). Defaults to the device's touch capability via the
 * `(any-pointer: coarse)` media query, then adapts to the most recent pointer
 * type (trackpad/mouse on touch-capable devices falls back to desktop UI).
 * Pen counts as touch.
 */
export function useTouchMode(): boolean {
  const last = useLastPointerType();
  return IS_TOUCH_CAPABLE ? (last === null || isTouchLike(last)) : false;
}

export function isMarqueeActive(): boolean { return _marqueeActive; }

export function useMarqueeActive(): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick(n => n + 1);
    _marqueeActiveListeners.add(fn);
    return () => { _marqueeActiveListeners.delete(fn); };
  }, []);
  return _marqueeActive;
}

function initKeyboardListeners() {
  if (_listenersInitialized) return;
  _listenersInitialized = true;
  const down = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey) {
      if (!_addMode) {
        _addMode = true;
        _addModeListeners.forEach(fn => fn());
      }
    }
  };
  const up = (e: KeyboardEvent) => {
    if (!e.metaKey && !e.ctrlKey && _addMode) {
      _addMode = false;
      _addModeListeners.forEach(fn => fn());
    }
  };
  const blur = () => {
    if (_addMode) {
      _addMode = false;
      _addModeListeners.forEach(fn => fn());
    }
  };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', blur);
}

export function useMarquee(
  containerRef: React.RefObject<HTMLElement>,
  onSelectionChange: (ids: Set<string>, isAddMode: boolean) => void,
  isEnabled: boolean = true,
  targetSelector: string = '[data-row-id]',
) {
  const currentWindow = useCurrentWindow();
  const currentDocument = useCurrentDocument();
  const [marqueeBox, setMarqueeBox] = useState<MarqueeBox | null>(null);
  const onSelectionChangeRef = useRef(onSelectionChange);
  onSelectionChangeRef.current = onSelectionChange;

  useEffect(() => { 
    if (!isEnabled) return;
    initKeyboardListeners();
  }, [isEnabled]);

  useEffect(() => {
    if (!isEnabled) return;
    const container = containerRef.current;
    if (!container) return;

    let startX = 0, startY = 0;
    let active = false;
    let dragActive = false;
    let downX = 0;
    let downY = 0;
    let hadMovement = false;
    let mouseY = 0;
    let autoScrollRaf: number | null = null;

    const setRowsDisabled = (v: boolean) => {
      const isTouchInput = isTouchLike(getLastPointerType());
      if (v) {
        _marqueeActive = true;
        _marqueeActiveListeners.forEach(fn => fn());
        container.dataset.marqueeActive = '1';
        container.style.touchAction = 'none';
        if (isTouchInput) container.style.overflow = 'hidden';
        document.body.style.touchAction = 'none';
      } else {
        _marqueeActive = false;
        _marqueeActiveListeners.forEach(fn => fn());
        delete container.dataset.marqueeActive;
        container.style.touchAction = '';
        container.style.overflow = '';
        document.body.style.touchAction = '';
      }
    };

    const startAutoScroll = () => {
      if (autoScrollRaf !== null) return;
      let step = 0;
      const buffer = 80;
      const loop = () => {
        const y = mouseY;
        const crect = container.getBoundingClientRect();
        if (y > crect.top + buffer && y < crect.bottom - buffer) {
          autoScrollRaf = null;
          return;
        }
        let target = container.scrollTop;
        if (y <= crect.top + buffer) {
          const t = 1 - (y - crect.top) / buffer;
          const speed = 2 + t * t * 15;
          step = step * 0.85 + speed * 0.15;
          target = Math.max(0, container.scrollTop - step);
        } else if (y >= crect.bottom - buffer) {
          const t = (y - (crect.bottom - buffer)) / buffer;
          const speed = 2 + t * t * 15;
          step = step * 0.85 + speed * 0.15;
          target = Math.min(container.scrollHeight - container.clientHeight, container.scrollTop + step);
        }
        container.scrollTop = target;
        autoScrollRaf = requestAnimationFrame(loop);
      };
      autoScrollRaf = requestAnimationFrame(loop);
    };

    const stopAutoScroll = () => {
      if (autoScrollRaf !== null) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = null;
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;

      const target = e.target as HTMLElement;
      const onTarget = target.closest(targetSelector);
      const targetAttr = targetSelector.replace(/^\[|\]$/g, '');

      if (isTouchLike(e.pointerType) && !_addMode && getMarqueeMode() === 'off') {
        if (target.closest('button, input, select, textarea, [role="button"], [data-day-header]')) return;
        return;
      }

      if (onTarget && e.altKey) {
        e.stopPropagation();
      } else {
        if (isTouchLike(e.pointerType) && getMarqueeMode() === 'tool') return;
        if (!_addMode && onTarget) {
          const id = onTarget.getAttribute(targetAttr) || '';
          if (!id.startsWith('empty-')) return;
        }
        if (target.closest('button, input, select, textarea, [role="button"], [data-day-header]')) return;
        e.stopPropagation();
      }

      const rect = container.getBoundingClientRect();
      startX = e.clientX - rect.left + container.scrollLeft;
      startY = e.clientY - rect.top + container.scrollTop;
      downX = e.clientX;
      downY = e.clientY;
      active = true;
      dragActive = false;
      hadMovement = false;
      // Don't disable row pointer-events (or paint a box) until the pointer
      // actually drags: a Cmd/Ctrl-click on a row must still land its click
      // on that row to toggle selection, not on the background container.
      e.preventDefault();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!active && isTouchLike(e.pointerType) && getTransientMarquee()) {
        const rect = container.getBoundingClientRect();
        startX = e.clientX - rect.left + container.scrollLeft;
        startY = e.clientY - rect.top + container.scrollTop;
        active = true;
        hadMovement = false;
        document.body.style.userSelect = 'none';
        document.body.style.webkitUserSelect = 'none';
        setMarqueeBox({ left: startX, top: startY, width: 0, height: 0 });
        setRowsDisabled(true);
        e.preventDefault();
        return;
      }
      if (!active) return;
      if (!dragActive) {
        // A few pixels of jitter during a click is not a marquee drag.
        if (Math.abs(e.clientX - downX) <= 4 && Math.abs(e.clientY - downY) <= 4) return;
        dragActive = true;
        currentDocument.body.style.userSelect = 'none';
        currentDocument.body.style.webkitUserSelect = 'none';
        setRowsDisabled(true);
      }
      e.preventDefault();
      mouseY = e.clientY;
      const crect = container.getBoundingClientRect();
      const edge = 80;
      if (e.clientY < crect.top + edge || e.clientY > crect.bottom - edge) {
        startAutoScroll();
      } else {
        stopAutoScroll();
      }
      const rect = container.getBoundingClientRect();
      const curX = e.clientX - rect.left + container.scrollLeft;
      const curY = e.clientY - rect.top + container.scrollTop;
      const left = Math.min(startX, curX);
      const top = Math.min(startY, curY);
      const width = Math.abs(curX - startX);
      const height = Math.abs(curY - startY);

      setMarqueeBox({ left, top, width, height });
      hadMovement = true;

      if (width > 10 || height > 10) {
        const rowEls = container.querySelectorAll(targetSelector);
        const intersected = new Set<string>();
        rowEls.forEach((el) => {
          const r = el.getBoundingClientRect();
          const eb = {
            left: r.left - rect.left + container.scrollLeft,
            top: r.top - rect.top + container.scrollTop,
            width: r.width,
            height: r.height,
          };
          if (eb.left < left + width && eb.left + eb.width > left && eb.top < top + height && eb.top + eb.height > top) {
            intersected.add(el.getAttribute('data-row-id')!);
          }
        });
        onSelectionChangeRef.current(intersected, _addMode || e.shiftKey || getMarqueeMode() === 'tool');
      }
    };

    const onPointerUp = () => {
      if (!active) return;
      if (getTransientMarquee()) {
        setTransientMarquee(false);
      }
      stopAutoScroll();
      active = false;
      dragActive = false;
      currentDocument.body.style.userSelect = '';
      currentDocument.body.style.webkitUserSelect = '';
      setMarqueeBox(null);
      setRowsDisabled(false);
      if (hadMovement) {
        _marqueeJustEndedRef.current = true;
      } else {
        onSelectionChangeRef.current(new Set(), _addMode);
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (active) e.preventDefault();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (active) e.preventDefault();
    };

    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointermove', onPointerMove);
    currentWindow.addEventListener('pointerup', onPointerUp);
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => {
      stopAutoScroll();
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointermove', onPointerMove);
      currentWindow.removeEventListener('pointerup', onPointerUp);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchstart', onTouchStart);
      setRowsDisabled(false);
    };
  }, [containerRef, isEnabled, targetSelector]);

  return { marqueeBox, justEndedRef: _marqueeJustEndedRef };
}

export function MarqueeOverlay({ box }: { box: MarqueeBox | null }) {
  if (!box) return null;
  return (
    <div
      style={{
        position: 'absolute',
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        background: 'rgba(128,128,128,0.15)',
        border: '1px dotted #000',
        outline: '1px dotted #fff',
        pointerEvents: 'none',
        zIndex: 1000,
      }}
    />
  );
}
