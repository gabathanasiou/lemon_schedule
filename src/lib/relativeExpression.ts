/** Relative numeric edits typed after `=` in a numeric cell: `+10`, `-3`,
 * `*2`, `/2`. A leading +/- followed by any formula-only token (@, letter or
 * underscore) is a normal formula (e.g. `-@Rate`), so the editor switches back. */
export type RelativeOperator = '+' | '-' | '*' | '/';
export interface RelativeDraft { operator: RelativeOperator; rhs: string; }
export function parseRelativeDraft(draft: string | undefined): RelativeDraft | null {
  const text = String(draft ?? '').trimStart();
  if (!text) return null;
  const op = text[0];
  if (op !== '+' && op !== '-' && op !== '*' && op !== '/') return null;
  const rhs = text.slice(1).trim();
  if ((op === '+' || op === '-') && /[@A-Za-z_]/.test(rhs)) return null;
  return { operator: op, rhs };
}
export function applyRelativeOperator(base: number, operator: RelativeOperator, rhs: number): number | null {
  if (!Number.isFinite(base) || !Number.isFinite(rhs)) return null;
  if (operator === '/' && rhs === 0) return null;
  const next = operator === '+' ? base + rhs : operator === '-' ? base - rhs : operator === '*' ? base * rhs : base / rhs;
  return Number.isFinite(next) ? next : null;
}
