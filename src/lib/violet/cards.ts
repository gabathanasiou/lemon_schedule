import type { VioletReply } from './types';

export interface CardAction {
  id: string;
  label: string;
  /** When set, clicking the pill sends this prompt as a normal user message. */
  prompt?: string;
  disabledReason?: string;
}

export const violetLabels = {
  brief: 'Brief me', people: 'Cast & crew', scenes: 'Show scenes', day: 'Open day',
  schedule: 'Open schedule', call: 'Change call', review: 'Review change',
  selectScenes: 'Select scenes', filterSchedule: 'Filter schedule', clear: 'Clear',
  apply: 'Apply change', cancel: 'Cancel', retry: 'Review again', previous: 'Previous',
  next: 'Next', expired: 'This preview expired. Review again.', draft: 'Draft',
  preview: 'Preview · No changes yet', applied: 'Applied', cancelled: 'Cancelled',
  superseded: 'Replaced by a newer request', unverified: 'Check the schedule before trying again.',
  closed: 'No longer active', reviewing: 'Review the changed draft before applying.',
  empty: 'No shoot days have dates yet.', invalidTime: 'Enter a time, such as 7:30 AM.',
};

export interface CardRow {
  id: string;
  cells: Record<string, string>;
  action?: CardAction;
  strip?: { background: string; color: string };
  errors?: Record<string, string>;
}

export interface VioletTable {
  columns: {
    key: string;
    label: string;
    width: number;
    align?: 'left' | 'center' | 'right';
    editor?: 'time' | 'text';
  }[];
  rows: CardRow[];
  total: number;
  offset: number;
  previous?: CardAction;
  next?: CardAction;
  empty: string;
}

type Fact = { id: string; label: string; value: string };
export type VioletCard = {
  title: string;
  /** Optional category icon token: a built-in CAT_ICONS key or a custom
   * category icon name (`getCustomIcon`). Resolved by the host UI only. */
  icon?: string;
  /** Always-visible supporting lines (scene/cast lists, truncation notes). */
  notes?: string[];
  warnings?: string[];
  basis?: string;
  actions?: CardAction[];
} & (
  | { kind: 'value'; display: string; steps?: string[] }
  | { kind: 'record'; facts: Fact[] }
  | { kind: 'collection'; table: VioletTable }
  | { kind: 'sequence'; steps: string[] }
  | { kind: 'checklist'; items: { id: string; label: string; detail?: string; ok: boolean }[] }
  | { kind: 'review'; changes: (Fact & { before: string })[]; table?: VioletTable; status: string }
);

export type DraftEdit = { rowId: string; key: string; value: string };

/** Complete accessible answer for the single polite live region (no controls). */
export function violetAnnouncement(reply: VioletReply): string {
  const parts: string[] = [reply.text];
  const card = reply.card;
  if (card) {
    if (card.kind === 'value' && card.display !== reply.text) parts.push(`${card.title}: ${card.display}`);
    else if (card.kind === 'record') {
      parts.push(`${card.title}. ${card.facts.map(f => `${f.label}: ${f.value}`).join('; ')}`);
    } else if (card.kind === 'sequence') {
      parts.push(`${card.title}. ${card.steps.join('; ')}`);
    } else if (card.kind === 'checklist') {
      parts.push(`${card.title}. ${card.items.map(item =>
        `${item.ok ? 'Passed' : 'Warning'}: ${item.label}${item.detail ? ` — ${item.detail}` : ''}`).join('; ')}`);
    } else if (card.kind === 'collection') {
      const { table } = card;
      if (!table.rows.length) parts.push(`${card.title}. ${table.empty}`);
      else {
        parts.push(`${card.title}. ${table.offset + 1}–${table.offset + table.rows.length} of ${table.total}. ${
          table.rows.map(row => table.columns.map(column => row.cells[column.key] || '—').join(', ')).join('; ')}`);
      }
    } else if (card.kind === 'review') {
      parts.push(`${card.title}. ${card.status}. ${card.changes.map(change =>
        `${change.label}: ${change.before} to ${change.value}`).join('; ')}`);
    }
    if (card.notes?.length) parts.push(card.notes.join(' '));
    if (card.basis) parts.push(card.basis);
    if (card.warnings?.length) parts.push(`Warning: ${card.warnings.join(' ')}`);
  }
  if (!card && reply.details?.length) parts.push(reply.details.join(' '));
  return parts.filter(Boolean).join(' ');
}
