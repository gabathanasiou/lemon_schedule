import React from 'react';

export const dayTableFrame = 'rounded-lg border border-[color:var(--ui-border)] overflow-hidden bg-[var(--ui-panel-bg)]';
export const dayTableHeader = 'flex flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-1.5 bg-[var(--ui-card-bg)] border-b border-[color:var(--ui-border)]';

export function DayTable({ title, count, controls, children, ...attributes }: {
  title: string;
  count?: number;
  controls?: React.ReactNode;
  children: React.ReactNode;
} & React.HTMLAttributes<HTMLElement>) {
  return (
    <section {...attributes} className={dayTableFrame}>
      <div className={`${dayTableHeader} min-h-9`}>
        <h3 className="text-xs font-semibold text-[color:var(--ui-text-strong)]">{title}</h3>
        {count != null && <span className="text-[11px] tabular-nums text-[color:var(--ui-text-muted)]">{count}</span>}
        {controls && <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">{controls}</div>}
      </div>
      {children}
    </section>
  );
}
