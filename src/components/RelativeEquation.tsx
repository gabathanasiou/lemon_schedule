import React from 'react';

/** Shared non-editable ghost text for relative numeric edits inside an inline
 *  input (original value / `= result`). Reusable by future duration/time cells. */
export function RelativeEquationGhost({ kind, children }: {
  kind: 'left' | 'result';
  children: React.ReactNode;
}) {
  return (
    <span
      aria-hidden="true"
      className={`shrink-0 select-none font-sans text-[12px] font-normal leading-[16px] ${kind === 'result' ? 'font-semibold' : ''} text-[color:var(--gdg-text-medium,#71717a)]`}
      data-formula-equation-left={kind === 'left' ? '' : undefined}
      data-formula-equation-result={kind === 'result' ? '' : undefined}
    >
      {children}
    </span>
  );
}
