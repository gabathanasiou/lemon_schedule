/**
 * Violet calculations (RM-492). Standalone arithmetic and project formulas use
 * the existing budget formula engine — never eval, never a second parser.
 */
import type { BudgetLine, Project } from '../../types';
import { computeBudget, type BudgetModel } from '../budget/calc';
import {
  evaluateFormula, formulaLineRefDetails, formulaSymbols, FORMULA_FUNCTIONS,
  linePropertyKey, LINK_QTY_SYMBOL, resolveLinePropertyGraph, SYSTEM_GLOBAL_DEFS,
  type LineRefProperty,
} from '../budget/formula';
import { buildFormulaBook } from '../budget/formulaBook';
import { formatMoney } from '../budget/format';
import { roundHalfUp } from '../budget/fringes';
import { computeScheduleQuantities, computeSystemGlobals, lineBaseQtyState, lineLinkQtyContext } from '../budget/scheduleSync';
import { activeBudgetVersion } from '../budget/model';
import { TIME_CALC_RE } from './interpret';
import type { VioletResult } from './types';

export type CalculationOutcome =
  | {
      ok: true;
      result: VioletResult;
      /** Working / substituted inputs, one per line. */
      details: string[];
      source: string;
      /** True when money was formatted in the project's base currency. */
      money?: boolean;
    }
  | { ok: false; message: string };

export function formatNumber(value: number, maxDecimals = 10): string {
  if (!Number.isFinite(value)) return 'undefined';
  const safe = Math.abs(value) < 1e-12 ? 0 : value;
  const negative = safe < 0;
  const abs = Math.abs(safe);
  let body: string;
  if (abs >= 1e15) body = abs.toExponential(6).replace(/\.?0+e/, 'e');
  else {
    body = abs.toFixed(maxDecimals).replace(/\.?0+$/, '');
    const [whole, frac] = body.split('.');
    body = `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${frac !== undefined ? `.${frac}` : ''}`;
  }
  return negative ? `-${body}` : body;
}

export function formatMoneyExact(cents: number, settings?: Partial<BudgetModel['settings']> | null): string {
  return formatMoney(roundHalfUp(cents), settings ? { ...settings, decimals: 2 } : { decimals: 2 }, { decimals: 2 });
}

/** Validate size and nesting before the formula engine sees the text. */
function validateExpression(expr: string): string | null {
  const text = expr.trim();
  if (!text) return 'Give me an expression to calculate.';
  if (text.length > 300) return 'That expression is too long. Keep it under 300 characters.';
  const ops = (text.match(/[+\-*/]/g) || []).length;
  if (ops > 40) return 'That expression has too many operations.';
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (depth < 0) return 'The brackets do not match.';
    if (depth > 12) return 'Too many nested brackets.';
  }
  if (depth !== 0) return 'The brackets do not match.';
  if (/[=[\]{}<>!@#$%^&;:?\\|`~]/.test(text.replace(/>=|<=/g, ''))) {
    return 'I can only evaluate numbers, brackets and + − × ÷ (with ROUND, MIN, MAX, ABS, CLAMP and CEIL).';
  }
  const words = text.match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
  const allowed = new Set(FORMULA_FUNCTIONS.map(f => f.key.toUpperCase()));
  const unknown = words.find(w => !allowed.has(w.toUpperCase()));
  if (unknown) return `I do not know “${unknown}” in a standalone calculation. Supported functions: ROUND, MIN, MAX, ABS, CLAMP, CEIL.`;
  return null;
}

function humanizeError(code: string | undefined, message?: string): string {
  if (message) return message;
  switch (code) {
    case '#DIV/0!': return 'Cannot divide by zero.';
    case '#REF!': return 'One of the values or names does not exist.';
    case '#CYCLE!': return 'A formula refers back to itself.';
    case '#VALUE!': return 'Check the expression syntax and arguments.';
    default: return 'That expression could not be calculated.';
  }
}

/**
 * Remove thousands grouping outside function-call argument lists, while
 * preserving commas inside calls: MAX(1,200) has two arguments, not 1200.
 */
function stripGroupingCommas(raw: string): string {
  let out = '';
  const parens: boolean[] = [];
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '(') {
      const before = raw.slice(0, i).trimEnd();
      parens.push(/[A-Za-z_][A-Za-z0-9_]*$/.test(before));
      out += ch;
    } else if (ch === ')') {
      parens.pop();
      out += ch;
    } else if (
      ch === ',' && !parens.some(Boolean)
      && /\d/.test(raw[i - 1] || '') && /^\d{3}(?!\d)/.test(raw.slice(i + 1))
    ) {
      // Thousands separator in a numeric literal — drop it.
    } else {
      out += ch;
    }
  }
  return out;
}

function normalizeOperators(raw: string): string {
  return stripGroupingCommas(raw)
    .trim()
    .replace(/\bplus\b/gi, '+')
    .replace(/\bminus\b/gi, '-')
    .replace(/\btimes\b/gi, '*')
    .replace(/\b(?:divided\s+by|over)\b/gi, '/')
    .replace(/[×✕]/g, '*')
    .replace(/[÷∕]/g, '/')
    .replace(/[−–]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\s*([+\-*/()])\s*/g, '$1')
    .trim();
}

/** “1.5 hours plus 30 minutes” → exact minutes, with standard 60-minute hours. */
function calculateTimePhrase(phrase: string): CalculationOutcome {
  const normalized = phrase.replace(/\bplus\b/gi, '+').replace(/\bminus\b/gi, '-');
  const re = /([+-]?)\s*(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/gi;
  let totalMinutes = 0;
  const working: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(normalized))) {
    const sign = match[1] === '-' ? -1 : 1;
    const amount = Number(match[2]);
    const unit = match[3].toLowerCase();
    const minutes = unit.startsWith('h') ? amount * 60 : amount;
    totalMinutes += sign * minutes;
    working.push(`${sign < 0 ? '−' : ''}${formatNumber(amount)} ${unit.startsWith('h') ? (amount === 1 ? 'hour' : 'hours') : (amount === 1 ? 'minute' : 'minutes')} = ${sign < 0 ? '−' : ''}${formatNumber(minutes)} minutes`);
  }
  if (working.length === 0) return { ok: false, message: 'Give me a time calculation, such as “1.5 hours plus 30 minutes”.' };
  totalMinutes = Math.round(totalMinutes * 1e9) / 1e9;
  const hours = totalMinutes / 60;
  const hourText = Number.isInteger(hours) ? ` (${formatNumber(hours)} hour${Math.abs(hours) === 1 ? '' : 's'})` : ` (${formatNumber(hours)} hours)`;
  const display = `${formatNumber(totalMinutes)} minutes${hourText}`;
  working.push(`Total: ${display}`);
  return { ok: true, result: { value: totalMinutes, display }, details: working, source: 'Calculation' };
}

/**
 * Evaluate a standalone arithmetic phrase, including “15% of 25,000”,
 * “3 × 500 with 10% contingency” and “1.5 hours plus 30 minutes”.
 * No project access and no currency guessing.
 */
export function calculateExpression(raw: string): CalculationOutcome {
  let phrase = String(raw || '').trim().replace(/^=/, '').replace(/\?+$/, '').trim();
  if (TIME_CALC_RE.test(phrase)) return calculateTimePhrase(phrase);
  // A leading currency marker is kept as a label only when it is unambiguous.
  let currencyPrefix = '';
  const currency = /^([£$€¥])\s*/.exec(phrase);
  if (currency) { currencyPrefix = currency[1]; phrase = phrase.slice(currency[0].length).trim(); }
  if (!phrase) return { ok: false, message: 'Give me an expression to calculate.' };

  const working: string[] = [];
  let expr = phrase;

  const contingency = /^(.*?)\s+(?:with|plus)\s+(\d+(?:\.\d+)?)%\s+contingency$/i.exec(expr);
  if (contingency) {
    const base = normalizeOperators(contingency[1]);
    const pct = Number(contingency[2]);
    working.push(`${formatNumber(Number(contingency[2]))}% contingency: ${base || 'base'} × (1 + ${formatNumber(pct)} ÷ 100)`);
    expr = `(${base}) * (1 + ${formatNumber(pct)} / 100)`;
  }

  const percentOf = /^([+-]?\d+(?:\.\d+)?)\s*%\s+of\s+(.+)$/i.exec(expr);
  if (percentOf) {
    const pct = Number(percentOf[1]);
    const operand = normalizeOperators(percentOf[2]);
    working.push(`${formatNumber(pct)}% of ${operand}`);
    expr = `(${formatNumber(pct)} / 100) * (${operand})`;
  }

  expr = normalizeOperators(expr);
  if (/^[-+]?\d+(?:\.\d+)?$/.test(expr)) {
    // A sentence ending in a bare number is not a calculation request.
    if (!working.length && !/[%a-z]/i.test(phrase)) return { ok: false, message: 'That looks like a single number. Include an operation, for example “25,000 × 15%”.' };
  }
  const problem = validateExpression(expr);
  if (problem) return { ok: false, message: problem };

  const evaluated = evaluateFormula(expr, {});
  if (evaluated.error) return { ok: false, message: humanizeError(evaluated.error, evaluated.message) };
  if (!Number.isFinite(evaluated.value)) return { ok: false, message: 'The result is not a finite number.' };

  const display = `${currencyPrefix}${formatNumber(evaluated.value)}`;
  const lines = [...working];
  if (expr !== normalizeOperators(phrase)) lines.push(`= ${expr}`);
  return {
    ok: true,
    result: { value: evaluated.value, display },
    details: lines,
    source: 'Calculation',
  };
}

/** Resolve friendly unit names inside HOURS()/CONVERT() to canonical @id.Unit refs. */
function normalizeProjectUnits(expr: string, project: Project): string {
  const units = project.budget?.units || [];
  if (units.length === 0) return expr;
  const byName = [...units].sort((a, b) => (b.name || '').length - (a.name || '').length);
  const canonical = (arg: string): string => {
    const trimmed = arg.trim();
    if (/^@[A-Za-z0-9_-]+\.Unit$/.test(trimmed)) return trimmed;
    const unit = byName.find(u => u.name?.trim().toLowerCase() === trimmed.toLowerCase() || u.id === trimmed);
    return unit ? `@${unit.id}.Unit` : trimmed;
  };
  // HOURS(unit) takes one unit; CONVERT(value, from, to) uses units for 2 and 3.
  const withHours = expr.replace(/\bHOURS\s*\(([^()]*)\)/gi, (_m, inside: string) => `HOURS(${canonical(inside)})`);
  return withHours.replace(/\bCONVERT\s*\(([^()]*)\)/gi, (_m, inside: string) => {
    const parts = inside.split(',');
    if (parts.length !== 3) return _m;
    const [value, from, to] = parts;
    return `CONVERT(${value.trim()}, ${canonical(from)}, ${canonical(to)})`;
  });
}

export interface ProjectFormulaOptions {
  /** Resolved budget line for LINK_QTY context (and line-specific display). */
  line?: BudgetLine;
}

/** Evaluate a named project formula with explicit, read-only project context. */
export function calculateProjectFormula(
  raw: string,
  project: Project | null,
  options: ProjectFormulaOptions = {},
): CalculationOutcome {
  const original = String(raw || '').trim().replace(/^=/, '').replace(/\?+$/, '').trim();
  if (!project) return { ok: false, message: 'Open a project to use its formula values and globals.' };
  if (!original) return { ok: false, message: 'Give me a formula to evaluate.' };
  if (original.length > 300) return { ok: false, message: 'That formula is too long. Keep it under 300 characters.' };
  const refs = formulaLineRefDetails(original);
  const unknownRef = refs.find(ref => !ref.property);
  if (unknownRef) {
    return { ok: false, message: `Unknown line property .${unknownRef.rawProperty} — use Qty, Rate, Mult or Total.` };
  }
  const expr = normalizeProjectUnits(original, project)
    .replace(/\bplus\b/gi, '+')
    .replace(/\bminus\b/gi, '-')
    .replace(/\btimes\b/gi, '*')
    .replace(/\b(?:divided\s+by)\b/gi, '/');
  const checkable = expr
    .replace(/@[A-Za-z0-9_-]+\.[A-Za-z_][A-Za-z0-9_]*/g, '1')
    .replace(/\b[A-Za-z_][A-Za-z0-9_]*\b/g, 'ROUND');
  const problem = validateExpression(checkable);
  if (problem) return { ok: false, message: problem };

  const quantities = computeScheduleQuantities(project);
  const systemGlobals = computeSystemGlobals(project, quantities);
  const budget = project.budget;
  const { values: globals, errors: globalErrors } = (() => {
    const advertised = new Set(SYSTEM_GLOBAL_DEFS.filter(d => d.advertised).map(d => d.key.toUpperCase()));
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(systemGlobals)) {
      const upper = key.toUpperCase();
      if (advertised.has(upper) && typeof value === 'number' && Number.isFinite(value)) out[upper] = value;
    }
    // The Formula Book is the canonical evaluator for project globals. Never
    // seed a project symbol with 0: an errored/unknown global must stay absent
    // so it is explained instead of reported as a confident zero.
    const book = buildFormulaBook({ system: systemGlobals, globals: budget?.globals || [], units: budget?.units || [] });
    const errs: Record<string, string> = {};
    for (const entry of book) {
      if (entry.kind !== 'project' && entry.kind !== 'system') continue;
      const key = entry.key.toUpperCase();
      if (entry.error) {
        errs[key] = entry.error;
        delete out[key];
      } else if (typeof entry.value === 'number' && Number.isFinite(entry.value)) {
        out[key] = entry.value;
      } else {
        delete out[key];
      }
    }
    return { values: out, errors: errs };
  })();

  const symbols = formulaSymbols(expr);
  const globalSymbols = symbols.filter(symbol => symbol.toUpperCase() !== LINK_QTY_SYMBOL);
  const usesLinkQty = symbols.some(symbol => symbol.toUpperCase() === LINK_QTY_SYMBOL);
  const failed = globalSymbols.filter(s => globalErrors[s.toUpperCase()]);
  if (failed.length > 0) {
    const first = failed[0];
    return { ok: false, message: `${first} has a formula error (${globalErrors[first.toUpperCase()]}) and cannot be evaluated.` };
  }
  const missing = globalSymbols.filter(s => !(s.toUpperCase() in globals));
  if (missing.length > 0) {
    return { ok: false, message: `No value for ${missing.join(', ')} in this project. Check the Formula Book for available globals.` };
  }

  const version = budget ? activeBudgetVersion(budget) : undefined;
  const lines = version?.lines || [];
  const missingRef = refs.find(ref => !lines.some(line => line.id === ref.lineId));
  if (missingRef) {
    return { ok: false, message: `No budget line with id “${missingRef.lineId}” in the active budget version.` };
  }
  if (usesLinkQty && !options.line) {
    return { ok: false, message: 'LINK_QTY is specific to one budget line. Name the line, for example “evaluate LINK_QTY * 2 for Camera”.' };
  }
  let contextLine: BudgetLine | undefined;
  if (options.line) {
    contextLine = lines.find(line => line.id === options.line!.id);
    if (!contextLine) return { ok: false, message: 'That budget line is no longer in the active budget version.' };
  }

  let propertiesByLine: ReturnType<typeof resolveLinePropertyGraph> | undefined;
  let linkState: ReturnType<typeof lineLinkQtyContext> | undefined;
  const units = budget?.units || [];
  if (refs.length > 0 || usesLinkQty) {
    if (!version) return { ok: false, message: 'This project has no active budget version for line references.' };
    const linkStateFor = (line: BudgetLine) => lineLinkQtyContext(project, line, quantities);
    propertiesByLine = resolveLinePropertyGraph({
      lines,
      globals,
      globalErrors,
      linkStateFor,
      baseQtyFor: line => lineBaseQtyState(project, line, quantities, units),
      units,
    });
    if (contextLine) linkState = linkStateFor(contextLine);
    if (usesLinkQty && (!linkState || !linkState.offer)) {
      return {
        ok: false,
        message: `LINK_QTY needs a valid schedule source on ${contextLine?.description || 'that line'} (#REF!).`,
      };
    }
  }

  const evaluated = evaluateFormula(expr, globals, {
    globalErrors,
    units,
    ...(linkState ? { linkQty: linkState } : {}),
    ...(propertiesByLine ? {
      resolveLineRef: (id: string, property: LineRefProperty) => {
        const resolved = propertiesByLine!.get(id)?.[linePropertyKey(property)];
        if (!resolved) return { error: '#REF!' };
        if (resolved.error) return { error: resolved.error };
        if (resolved.value == null || !Number.isFinite(resolved.value)) return { error: '#VALUE!' };
        return { value: resolved.value };
      },
    } : {}),
  });
  if (evaluated.error) return { ok: false, message: humanizeError(evaluated.error, evaluated.message) };
  if (!Number.isFinite(evaluated.value)) return { ok: false, message: 'The result is not a finite number.' };

  // Substitute known symbols/refs once for a readable working line.
  let substituted = expr;
  for (const ref of refs) {
    if (!ref.property) continue;
    const resolved = propertiesByLine?.get(ref.lineId)?.[linePropertyKey(ref.property)];
    if (resolved && !resolved.error && resolved.value != null) {
      substituted = substituted.split(`@${ref.lineId}.${ref.rawProperty}`).join(formatNumber(resolved.value));
    }
  }
  if (usesLinkQty && linkState?.qty != null) {
    substituted = substituted.replace(/\bLINK_QTY\b/gi, formatNumber(linkState.qty));
  }
  for (const symbol of [...globalSymbols].sort((a, b) => b.length - a.length)) {
    const value = globals[symbol.toUpperCase()];
    if (typeof value === 'number') substituted = substituted.replace(new RegExp(`\\b${symbol}\\b`, 'gi'), formatNumber(value));
  }
  const legend = globalSymbols.map(s => `${s} = ${formatNumber(globals[s.toUpperCase()])}`);
  if (usesLinkQty && linkState?.qty != null) {
    const source = linkState.sourceDescription ? ` (${linkState.sourceDescription})` : '';
    legend.unshift(`LINK_QTY = ${formatNumber(linkState.qty)}${source}`);
  }
  const refDetails: string[] = [];
  for (const ref of refs) {
    if (!ref.property) continue;
    const targetLine = lines.find(line => line.id === ref.lineId);
    const label = targetLine?.description || ref.lineId;
    const resolved = propertiesByLine?.get(ref.lineId)?.[linePropertyKey(ref.property)];
    if (resolved && !resolved.error && resolved.value != null) {
      refDetails.push(`${label}.${ref.property} = ${formatNumber(resolved.value)}`);
    }
  }
  const linesOut = [original];
  if (expr !== original) linesOut.push(`Resolved: ${expr}`);
  if (contextLine) linesOut.push(`Context line: ${contextLine.description || contextLine.id}`);
  if (refDetails.length > 0) linesOut.push(refDetails.join(' · '));
  if (substituted !== expr) linesOut.push(`= ${substituted}`);
  if (legend.length > 0) linesOut.push(legend.join(' · '));
  return {
    ok: true,
    result: { value: evaluated.value, display: formatNumber(evaluated.value) },
    details: linesOut,
    source: version
      ? `Formula evaluation · Budget ${version.name}${contextLine?.description ? ` · ${contextLine.description}` : ''} · ${project.title}`
      : `Formula evaluation · ${project.title || 'project'}`,
  };
}

export type BudgetBasis = 'net' | 'gross';

/** “What's N% of our budget?” — figure from computeBudget, then one calculation. */
export function calculateBudgetPercent(
  rawPercent: string,
  project: Project | null,
  basis: BudgetBasis = 'net',
): CalculationOutcome {
  if (!project) return { ok: false, message: 'Open a project to use its budget.' };
  if (!project.budget) return { ok: false, message: 'This project has no budget yet.' };
  const percent = Number(rawPercent);
  if (!Number.isFinite(percent)) return { ok: false, message: 'Give me a percentage to calculate.' };
  if (percent < 0 || percent > 1000) return { ok: false, message: 'Enter a percentage between 0 and 1000.' };
  const model = computeBudget(project);
  if (!model) return { ok: false, message: 'This project has no budget version to read.' };
  const cents = basis === 'gross' ? model.totals.grossTotalCents : model.totals.netTotalCents;
  const label = basis === 'gross' ? 'Gross' : 'Net';
  const shareCents = roundHalfUp((cents * percent) / 100);
  const settings = model.settings;
  return {
    ok: true,
    result: { value: shareCents, display: formatMoneyExact(shareCents, settings) },
    details: [
      `${formatNumber(percent)}% of ${basis} budget`,
      `${label} estimate: ${formatMoneyExact(cents, settings)}`,
      `= ${formatNumber(percent)} ÷ 100 × ${formatMoneyExact(cents, settings)}`,
    ],
    source: `Budget › ${model.version.name} · ${label} estimate${model.totalsIncomplete ? ' (incomplete — formula errors exist)' : ''}`,
    money: true,
  };
}

/** Known formula symbol names for help suggestions and substitution checks. */
export function knownFormulaKeys(): string[] {
  return [...SYSTEM_GLOBAL_DEFS.filter(d => d.advertised).map(d => d.key), ...FORMULA_FUNCTIONS.map(f => f.key)];
}
