import type { BudgetFringe, BudgetGroup, BudgetUnit } from '../../types';
import { parseMoneyInput } from './format';
import { parseLibraryDecimal } from './libraryInputs';

/**
 * RM-446 shared creation/edit drafts for groups and fringes. One validation
 * model feeds the sheet picker create flows, the inspector and the Library so
 * no path ever creates a silent 0% fringe or duplicate-named item.
 */

export interface GroupDraft {
  name: string;
  color: string;
  notes: string;
}

export interface ParsedGroupDraft {
  name: string;
  color?: string;
  notes?: string;
}

export function groupDraftFromName(name = ''): GroupDraft {
  return { name, color: '', notes: '' };
}

export function groupDraftFrom(group: Pick<BudgetGroup, 'name' | 'color' | 'notes'>): GroupDraft {
  return { name: group.name || '', color: group.color || '', notes: group.notes || '' };
}

export interface DraftValidation<T> {
  ok: boolean;
  value?: T;
  errors?: string[];
}

function nameError(name: string, label: 'group' | 'fringe'): string | null {
  if (!name.trim()) return `Enter a ${label} name.`;
  return null;
}

function duplicateNameError(
  name: string,
  items: readonly { id?: string; name: string }[],
  label: 'group' | 'fringe',
  excludeId?: string,
): string | null {
  const key = name.trim().toLowerCase();
  const hit = items.find(item => item.id !== excludeId && item.name.trim().toLowerCase() === key);
  return hit ? `Another ${label} already uses “${hit.name.trim()}”. Choose another name.` : null;
}

export function validateGroupDraft(
  draft: GroupDraft,
  groups: readonly Pick<BudgetGroup, 'id' | 'name'>[],
  excludeId?: string,
): DraftValidation<ParsedGroupDraft> {
  const errors: string[] = [];
  const blank = nameError(draft.name, 'group');
  if (blank) errors.push(blank);
  else {
    const duplicate = duplicateNameError(draft.name, groups, 'group', excludeId);
    if (duplicate) errors.push(duplicate);
  }
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: draft.name.trim(),
      color: draft.color.trim() || undefined,
      notes: draft.notes.trim() || undefined,
    },
  };
}

export type FringeCalc = 'percent' | 'fixedPerUnit' | 'flat';
export type FringePosting = 'topsheet' | 'category' | 'account';

export interface FringeDraft {
  name: string;
  /** Empty until the producer deliberately chooses a calculation. */
  calc: FringeCalc | '';
  /** Percent text (blank until deliberately entered — 0 is allowed). */
  percent: string;
  /** Money amount text for fixed-per-unit/flat (blank until entered). */
  amount: string;
  /** Optional cutoff money text (blank = no cutoff). */
  cutoff: string;
  /** '' = legacy per-line-unit rule. */
  basisUnit: string;
  posting: FringePosting;
  notes: string;
  color: string;
}

export interface ParsedFringeDraft {
  name: string;
  calc: FringeCalc;
  percent?: number;
  amountCents?: number;
  cutoffCents?: number;
  basisUnit?: string;
  posting: FringePosting;
  notes?: string;
  color?: string;
}

function centsToDraft(cents: number): string {
  const n = Number.isFinite(cents) ? Math.round(cents) : 0;
  const abs = Math.abs(n);
  return `${n < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function fringeDraftFromName(name = '', posting: FringePosting = 'topsheet'): FringeDraft {
  return {
    name,
    calc: '',
    percent: '',
    amount: '',
    cutoff: '',
    basisUnit: '',
    posting,
    notes: '',
    color: '',
  };
}

export function fringeDraftFrom(fringe: BudgetFringe): FringeDraft {
  return {
    name: fringe.name || '',
    calc: fringe.calc,
    percent: fringe.calc === 'percent' ? String(fringe.percent ?? 0) : '',
    amount: fringe.calc === 'percent' ? '' : centsToDraft(fringe.amountCents ?? 0),
    cutoff: fringe.cutoffCents != null ? centsToDraft(fringe.cutoffCents) : '',
    basisUnit: fringe.calc === 'fixedPerUnit' ? fringe.basisUnit || '' : '',
    posting: fringe.posting || 'topsheet',
    notes: fringe.notes || '',
    color: fringe.color || '',
  };
}

const FRINGE_CALCS: FringeCalc[] = ['percent', 'fixedPerUnit', 'flat'];
const FRINGE_POSTINGS: FringePosting[] = ['topsheet', 'category', 'account'];

export function validateFringeDraft(
  draft: FringeDraft,
  fringes: readonly Pick<BudgetFringe, 'id' | 'name'>[],
  units: readonly BudgetUnit[],
  excludeId?: string,
): DraftValidation<ParsedFringeDraft> {
  const errors: string[] = [];
  const blank = nameError(draft.name, 'fringe');
  if (blank) errors.push(blank);
  else {
    const duplicate = duplicateNameError(draft.name, fringes, 'fringe', excludeId);
    if (duplicate) errors.push(duplicate);
  }
  if (!draft.calc || !FRINGE_CALCS.includes(draft.calc as FringeCalc)) {
    errors.push('Choose how this fringe is calculated: Percent, Fixed per unit or Flat.');
  }
  const posting: FringePosting = FRINGE_POSTINGS.includes(draft.posting as FringePosting)
    ? draft.posting
    : 'topsheet';

  let percent: number | undefined;
  let amountCents: number | undefined;
  let cutoffCents: number | undefined;
  let basisUnit: string | undefined;

  if (draft.calc === 'percent') {
    const raw = draft.percent.trim();
    if (!raw) {
      errors.push('Enter a percentage — use 0 if this fringe is deliberately free.');
    } else {
      const parsed = parseLibraryDecimal(raw, { blank: 'error' });
      if ('error' in parsed) errors.push(`Percent “${raw}”: ${parsed.error}`);
      else percent = parsed.value ?? 0;
    }
  } else if (draft.calc === 'fixedPerUnit' || draft.calc === 'flat') {
    const raw = draft.amount.trim();
    if (!raw) {
      errors.push('Enter an amount — use 0 if this fringe is deliberately zero.');
    } else {
      const parsed = parseMoneyInput(raw);
      if ('error' in parsed) errors.push(`Amount “${raw}”: ${parsed.error}`);
      else if (parsed.blank) errors.push('Enter an amount — use 0 if this fringe is deliberately zero.');
      else amountCents = parsed.cents;
    }
  }

  if (draft.cutoff.trim()) {
    const parsed = parseMoneyInput(draft.cutoff.trim());
    if ('error' in parsed) errors.push(`Cutoff “${draft.cutoff.trim()}”: ${parsed.error}`);
    else if (!parsed.blank) cutoffCents = parsed.cents;
  }

  if (draft.calc === 'fixedPerUnit' && draft.basisUnit) {
    const unit = units.find(item => item.id === draft.basisUnit);
    if (!unit) errors.push('Choose a per-unit basis from Library → Units, or leave it as Line unit.');
    else if (unit.type !== 'time') errors.push('The per-unit basis must be a time unit (Day, Week, Hour, Month…).');
    else basisUnit = unit.id;
  }

  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: {
      name: draft.name.trim(),
      calc: draft.calc as FringeCalc,
      ...(percent !== undefined ? { percent } : {}),
      ...(amountCents !== undefined ? { amountCents } : {}),
      ...(cutoffCents !== undefined ? { cutoffCents } : {}),
      ...(basisUnit ? { basisUnit } : {}),
      posting,
      ...(draft.notes.trim() ? { notes: draft.notes.trim() } : {}),
      ...(draft.color.trim() ? { color: draft.color.trim() } : {}),
    },
  };
}

/** Validate a batch of pending drafts together (duplicates inside the same
 *  creation request are reported before anything is written). */
export function validatePendingCreates(input: {
  groupDrafts: readonly GroupDraft[];
  fringeDrafts: readonly FringeDraft[];
  groups: readonly Pick<BudgetGroup, 'id' | 'name'>[];
  fringes: readonly Pick<BudgetFringe, 'id' | 'name'>[];
  units: readonly BudgetUnit[];
}): DraftValidation<{ groups: ParsedGroupDraft[]; fringes: ParsedFringeDraft[] }> {
  const errors: string[] = [];
  const groups: ParsedGroupDraft[] = [];
  const fringes: ParsedFringeDraft[] = [];
  const seenGroups = new Set<string>();
  const seenFringes = new Set<string>();
  input.groupDrafts.forEach((draft, index) => {
    const result = validateGroupDraft(draft, input.groups);
    if (!result.ok || !result.value) {
      errors.push(...(result.errors || []).map(error => `Group ${index + 1}${draft.name.trim() ? ` “${draft.name.trim()}”` : ''}: ${error}`));
      return;
    }
    const key = result.value.name.toLowerCase();
    if (seenGroups.has(key)) {
      errors.push(`Group “${result.value.name}” is listed twice — each new group needs a unique name.`);
      return;
    }
    seenGroups.add(key);
    groups.push(result.value);
  });
  input.fringeDrafts.forEach((draft, index) => {
    const result = validateFringeDraft(draft, input.fringes, input.units);
    if (!result.ok || !result.value) {
      errors.push(...(result.errors || []).map(error => `Fringe ${index + 1}${draft.name.trim() ? ` “${draft.name.trim()}”` : ''}: ${error}`));
      return;
    }
    const key = result.value.name.toLowerCase();
    if (seenFringes.has(key)) {
      errors.push(`Fringe “${result.value.name}” is listed twice — each new fringe needs a unique name.`);
      return;
    }
    seenFringes.add(key);
    fringes.push(result.value);
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: { groups, fringes } };
}
