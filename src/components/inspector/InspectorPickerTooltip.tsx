import React from 'react';
import { Tooltip } from '../Tooltip';

/**
 * A kit tooltip for an inspector PICKER — a `DropdownMenu` and its trigger.
 *
 * Wrap the WHOLE `DropdownMenu`, never its trigger: DropdownMenu clones the
 * trigger to own its ref and handlers, so any extra element between the two
 * drops them (the `ReportBlockHeader` Block-actions pattern).
 *
 * The kit `Tooltip` puts its child in a bare `inline-flex` div, so a trigger
 * that takes its width from the row (`w-full` in the docked rail) collapses to
 * its own max-content through it — a long value would then overflow the rail.
 * The span stretches that direct-child wrapper (`[&>div]`) so the trigger keeps
 * whatever width it is given; `fill` stretches the span to the row as well.
 *
 * The trigger keeps its own `aria-label`: the tooltip is decoration, never the
 * accessible name (and a native `title` would double up with the bubble).
 */
export const InspectorPickerTooltip: React.FC<{
  /** Tooltip text — mirrors the trigger's `aria-label`. */
  content: string;
  /** Stretch to the row: the docked rail's full-width pickers. */
  fill?: boolean;
  children: React.ReactNode;
}> = ({ content, fill, children }) => (
  <span className={`min-w-0 [&>div]:w-full [&>div]:min-w-0${fill ? ' w-full' : ''}`}>
    <Tooltip content={content}>{children}</Tooltip>
  </span>
);
