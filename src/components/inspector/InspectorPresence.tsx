import React from 'react';

/**
 * Shared presence wrapper for docked right-edge inspectors.
 *
 * The panel keeps its final width from the first frame (so Glide measures the
 * sheet once at final geometry instead of relayouting every animation frame)
 * and animates only opacity + a small right-edge translate. Closing keeps the
 * panel mounted for the exit animation before unmounting, so the sheet shrinks
 * once. Reduced motion and the app's modal-morph opt-out skip the animation.
 *
 * `useInspectorPresence` is the ONE lifetime hook: the sheet reserve/rail
 * consumers use the same `mounted` lifetime as the dock so the width cannot
 * jump 220ms before (or after) the panel finishes leaving.
 */
export const INSPECTOR_MOTION_MS = 220;

function motionDisabled(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    if (localStorage.getItem('lemon_schedule_modal_morph') === '0') return true;
  } catch { /* ignore */ }
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useInspectorPresence(open: boolean): {
  mounted: boolean;
  leaving: boolean;
  motionOff: boolean;
} {
  const [mounted, setMounted] = React.useState(open);
  const [leaving, setLeaving] = React.useState(false);
  const motionOff = motionDisabled();

  React.useEffect(() => {
    if (open) {
      setMounted(true);
      setLeaving(false);
      return undefined;
    }
    if (!mounted) return undefined;
    if (motionDisabled()) {
      setMounted(false);
      setLeaving(false);
      return undefined;
    }
    setLeaving(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setLeaving(false);
    }, INSPECTOR_MOTION_MS);
    return () => window.clearTimeout(timer);
  }, [open, mounted]);

  return { mounted: mounted || open, leaving: leaving && !open, motionOff };
}

export function DockedInspectorPresence({
  open, id, ariaLabel, className = '', children, dataAttrs,
}: {
  open: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
  children: React.ReactNode;
  dataAttrs?: Record<string, string>;
}) {
  const { mounted, leaving, motionOff } = useInspectorPresence(open);

  if (!mounted && !open) return null;

  return (
    <aside
      id={id}
      aria-label={ariaLabel}
      aria-hidden={!open && leaving ? 'true' : undefined}
      {...(!open && leaving ? { inert: true } : {})}
      data-leaving={leaving ? '1' : undefined}
      data-motion={motionOff ? 'off' : 'on'}
      {...dataAttrs}
      className={`inspector-dock-presence ${className}`}
    >
      {children}
    </aside>
  );
}
