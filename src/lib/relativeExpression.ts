/** Explicit math-adjustment drafts (marked internally) and operand parsing.
 *  `+10`, `-3`, `*2`, `/@line.Rate` in Math mode; formula mode is separate. */
export type RelativeOperator = '+' | '-' | '*' | '/';
export interface RelativeDraft { operator: RelativeOperator; rhs: string; }
const MARK = '\u0001';
export function markRelativeDraft(draft: string): string { return MARK + draft; }
export function isMarkedRelativeDraft(draft: string | undefined): boolean { return !!draft?.startsWith(MARK); }
export function stripRelativeMark(draft: string): string { return draft.startsWith(MARK) ? draft.slice(1) : draft; }
export function relativeOperatorAt(text: string | undefined): RelativeOperator | null {
  const t = String(text ?? '').trimStart();
  const lead = t[0];
  const op = lead === '×' ? '*' : lead === '÷' ? '/' : lead;
  return op === '+' || op === '-' || op === '*' || op === '/' ? op : null;
}
export function looksLikeRelativeStart(raw: string): boolean { return relativeOperatorAt(raw) !== null; }
/** Parses ONLY marked math drafts; formula drafts never transform implicitly. */
export function parseRelativeDraft(draft: string | undefined): RelativeDraft | null {
  if (!draft || !draft.startsWith(MARK)) return null;
  const text = draft.slice(1).trimStart();
  const operator = relativeOperatorAt(text);
  if (!operator) return null;
  const rhs = text.slice(1).replace(/×/g, '*').replace(/÷/g, '/').trim();
  return { operator, rhs };
}
export function applyRelativeOperator(base: number, operator: RelativeOperator, rhs: number): number | null {
  if (!Number.isFinite(base) || !Number.isFinite(rhs)) return null;
  if (operator === '/' && rhs === 0) return null;
  const next = operator === '+' ? base + rhs : operator === '-' ? base - rhs : operator === '*' ? base * rhs : base / rhs;
  return Number.isFinite(next) ? next : null;
}

const ABS_MARK = '\u0002';
export function markAbsoluteDraft(draft: string): string { return ABS_MARK + draft; }
export function parseAbsoluteDraft(draft: string | undefined): { rhs: string } | null {
  if (!draft || !draft.startsWith(ABS_MARK)) return null;
  return { rhs: draft.slice(1).trim() };
}

/** Plain numeric arithmetic typed directly in a cell (e.g. `500/2+500`). */
export function isInlineArithmeticText(raw: string): boolean {
  const t = raw.trim();
  const body = t.replace(/^[+-]/, '').trim();
  return /^[0-9\s.()+\-*/]+$/.test(t) && /[+\-*/]/.test(body);
}

/** Replace the reserved current-cell token for evaluation; never stored raw. */
export function replaceCellToken(expr: string, value: number): string {
  if (!/\b(?:CELL|ME)\b/i.test(expr)) return expr;
  const literal = Number.isFinite(value) ? String(Math.round(value * 1e6) / 1e6) : '0';
  return expr.replace(/\b(?:CELL|ME)\b/gi, `(${literal})`);
}
