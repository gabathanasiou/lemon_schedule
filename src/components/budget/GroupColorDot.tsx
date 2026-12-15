import React from 'react';

/** Restrained visual marker for a budget line group's library colour. Purely
 *  decorative: the group name always sits beside it, so the dot never carries
 *  information on its own and is hidden from assistive tech. Groups with no
 *  (or an invalid) colour render nothing rather than inventing a swatch;
 *  `reserveSpace` keeps menu rows aligned when some groups have no colour. */
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function groupDotColor(color?: string) {
  const hex = color?.trim();
  return hex && HEX_COLOR.test(hex) ? hex : undefined;
}

export function GroupColorDot({
  color, reserveSpace = false,
}: {
  color?: string;
  reserveSpace?: boolean;
}) {
  const hex = groupDotColor(color);
  const valid = !!hex;
  if (!valid && !reserveSpace) return null;
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-2 h-2 shrink-0 rounded-full border ${valid
        ? 'border-[color:var(--ui-border-strong)]'
        : 'invisible border-transparent'}`}
      style={valid ? { background: hex } : undefined}
    />
  );
}
