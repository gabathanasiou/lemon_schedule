/** Schedule-linked budget formula drafts (RM-506).
 *
 * One draft: an authored quantity formula evaluated with the canonical
 * formula engine/globals and a unit/currency-aware rate. Nothing is written to
 * the budget or a version; the card is a read-only working + handoff. */
import type { BudgetCurrency, BudgetUnit, Project } from '../../types';
import { activeBudgetVersion } from '../budget/model';
import { formatMoney } from '../budget/format';
import { roundHalfUp } from '../budget/fringes';
import { convertUnitQuantity } from '../budget/unitConversion';
import { calculateProjectFormula, formatNumber } from './calculate';
import { parseRateText, parseStrictAmount } from './money';

export interface BudgetDraftView {
  title: string;
  summary: string;
  formula: string;
  versionName: string;
  versionLocked: boolean;
  quantity: number;
  quantityText: string;
  rateText: string;
  totalText: string;
  working: string[];
  facts: { id: string; label: string; value: string }[];
  warnings: string[];
  notes: string[];
  handoffs: { label: string; target: string }[];
}

export type BudgetDraftResult =
  | { ok: true; draft: BudgetDraftView }
  | { ok: false; message: string; details?: string[] };

function findUnit(units: readonly BudgetUnit[], raw: string): BudgetUnit | undefined {
  const q = raw.trim().toLowerCase();
  if (!q) return undefined;
  const singular = q.endsWith('s') ? q.slice(0, -1) : q;
  return units.find(unit =>
    unit.id.toLowerCase() === q
    || unit.name.toLowerCase() === q
    || unit.plural.toLowerCase() === q
    || unit.name.toLowerCase() === singular
    || unit.plural.toLowerCase() === singular);
}

function unitLabel(unit: BudgetUnit, value: number, capitalize = false): string {
  const raw = Math.abs(value) === 1 ? unit.name : (unit.plural || `${unit.name}s`);
  return capitalize ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw;
}

function findCurrency(project: Project, token: string | undefined): { currency?: BudgetCurrency; error?: string } {
  if (!token) return {};
  const currencies = project.budget?.currencies || [];
  const trimmed = token.trim();
  if (/^[A-Za-z]{3}$/.test(trimmed)) {
    const code = trimmed.toUpperCase();
    const hit = currencies.find(c => c.code.toUpperCase() === code);
    return hit ? { currency: hit } : { error: `Currency ${code} is not in Library → Currencies.` };
  }
  if (/^[£$€¥]$/.test(trimmed)) {
    const matches = currencies.filter(c => c.symbol === trimmed);
    if (matches.length === 1) return { currency: matches[0] };
    if (matches.length > 1) return { error: `Currency symbol ${trimmed} matches more than one currency — use the 3-letter code.` };
    return { error: `Currency ${trimmed} is not in Library → Currencies.` };
  }
  return { error: `Unknown currency token “${token}”.` };
}

interface ParsedRate {
  amount: number;
  cents: number;
  unitText: string;
  currencySymbol?: string;
  currencyCode?: string;
}

function parseRate(raw: string): ParsedRate | { error: string } {
  const parsed = parseRateText(raw);
  if ('message' in parsed) return { error: parsed.message };
  if (!parsed.explicitUnit || !parsed.unitText) {
    return { error: 'Name the rate unit, for example £500/day or £45/hour.' };
  }
  return {
    amount: parsed.amount,
    cents: parsed.cents,
    unitText: parsed.unitText,
    ...(parsed.symbol ? { currencySymbol: parsed.symbol } : {}),
    ...(parsed.code ? { currencyCode: parsed.code } : {}),
  };
}

function stripQuantityUnit(quantityRaw: string, units: readonly BudgetUnit[]): { formula: string; unit?: BudgetUnit } {
  const text = quantityRaw.trim();
  const trailing = /^(.*?)\s+([A-Za-z%]+)$/.exec(text);
  if (trailing && trailing[1].trim()) {
    const unit = findUnit(units, trailing[2]);
    if (unit) return { formula: trailing[1].trim(), unit };
  }
  return { formula: text };
}

type QuantityDimension = BudgetUnit | { error: string } | undefined;

function unitByIdentity(units: readonly BudgetUnit[], raw: string): BudgetUnit | undefined {
  const trimmed = raw.trim();
  const ref = /^@([A-Za-z0-9_-]+)\.Unit$/i.exec(trimmed);
  if (ref) return units.find(unit => unit.id === ref[1]);
  return findUnit(units, trimmed);
}

/**
 * Infer the quantity dimension from an authored formula without guessing:
 * only unambiguous time system globals and whole-expression CONVERT/HOURS
 * calls carry a known dimension.
 */
function inferQuantityUnit(formula: string, units: readonly BudgetUnit[]): QuantityDimension {
  const text = formula.trim();
  if (!text) return undefined;
  const wholeConvert = /^CONVERT\s*\(([^()]*)\)$/i.exec(text);
  if (wholeConvert) {
    const args = wholeConvert[1].split(',');
    if (args.length !== 3) return { error: 'CONVERT takes a value and two time units.' };
    const target = unitByIdentity(units, args[2]);
    if (!target) return { error: `Unknown target unit “${args[2].trim()}” in CONVERT.` };
    return target;
  }
  const wholeHours = /^HOURS\s*\(([^()]*)\)$/i.exec(text);
  if (wholeHours) {
    const hour = unitByIdentity(units, 'hour') || units.find(unit => unit.type === 'time' && unit.hours === 1);
    if (!hour) return { error: 'Add an Hour unit in Library → Units to use HOURS().' };
    return hour;
  }
  if (/\b(?:CONVERT|HOURS)\s*\(/i.test(text)) {
    return { error: 'Give the quantity an explicit unit when combining CONVERT/HOURS with other terms.' };
  }
  const daySymbols = new Set((text.match(/\b(?:SHOOT_DAYS|PREP_DAYS)\b/gi) || []).map(sym => sym.toUpperCase()));
  const weekSymbols = new Set((text.match(/\b(?:PREP_WEEKS|POST_WEEKS|TOTAL_WEEKS)\b/gi) || []).map(sym => sym.toUpperCase()));
  const dimensions = Number(daySymbols.size > 0) + Number(weekSymbols.size > 0);
  if (dimensions > 1) {
    return { error: 'The quantity mixes day-based and week-based globals; give one explicit unit or simplify the formula.' };
  }
  if (daySymbols.size > 0) {
    const day = unitByIdentity(units, 'day');
    if (!day) return { error: 'Add a Day unit in Library → Units to use schedule day globals.' };
    return day;
  }
  if (weekSymbols.size > 0) {
    const week = unitByIdentity(units, 'week');
    if (!week) return { error: 'Add a Week unit in Library → Units to use week globals.' };
    return week;
  }
  return undefined;
}

type DimensionalQuantity =
  | { ok: true; value: number; unit: BudgetUnit; rewritten: string; detailLines: string[] }
  | { ok: false; message: string };

/** Unit words that can appear as literals inside a dimensional quantity. */
function unitLiteralChoices(units: readonly BudgetUnit[]): { word: string; unit: BudgetUnit }[] {
  const out: { word: string; unit: BudgetUnit }[] = [];
  for (const unit of units) {
    for (const word of [unit.plural, unit.name, unit.id]) {
      const clean = String(word || '').trim();
      if (clean && /^[A-Za-z][A-Za-z0-9_-]*$/.test(clean)) out.push({ word: clean, unit });
    }
  }
  return out.sort((a, b) => b.word.length - a.word.length);
}

function unitFactor(from: BudgetUnit, to: BudgetUnit, units: readonly BudgetUnit[]): { ok: true; factor: number } | { ok: false; message: string } {
  if (from.id === to.id) return { ok: true, factor: 1 };
  const converted = convertUnitQuantity(1, from.id, to.id, units);
  if (!converted.ok || converted.value == null) {
    return { ok: false, message: converted.error || `Cannot convert ${from.name} to ${to.name}.` };
  }
  return { ok: true, factor: converted.value };
}

function dimensionUnitForSymbol(symbol: string, units: readonly BudgetUnit[]): BudgetUnit | undefined {
  const upper = symbol.toUpperCase();
  if (upper === 'SHOOT_DAYS' || upper === 'PREP_DAYS') return unitByIdentity(units, 'day');
  if (upper === 'PREP_WEEKS' || upper === 'POST_WEEKS' || upper === 'TOTAL_WEEKS') return unitByIdentity(units, 'week');
  return undefined;
}

/**
 * Evaluate additive/mixed dimensional quantities such as
 * “SHOOT_DAYS + 2 weeks” into the rate's time unit instead of flattening the
 * expression into a dimensionless number. Only plain numeric expressions with
 * explicit unit literals follow this path; complex formula functions use the
 * canonical evaluator.
 */
function evaluateDimensionalQuantity(
  rawQuantity: string,
  project: Project,
  units: readonly BudgetUnit[],
  rateUnit: BudgetUnit,
): DimensionalQuantity | null {
  const text = rawQuantity.trim();
  if (!text) return null;
  if (/\b(?:CONVERT|HOURS)\s*\(/i.test(text)) return null;
  const choices = unitLiteralChoices(units);
  if (!choices.length) return null;
  const escaped = choices.map(choice => choice.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const literalRe = new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*(${escaped})\\b`, 'gi');
  const matches = [...text.matchAll(literalRe)];
  if (matches.length === 0) return null;
  const detailLines: string[] = [];
  let rewritten = text;
  // Replace from right to left so indices stay valid.
  for (const match of [...matches].reverse()) {
    const amountText = match[1];
    const amount = parseStrictAmount(amountText);
    if ('error' in amount) return { ok: false, message: amount.error };
    const unitChoice = choices.find(choice => choice.word.toLowerCase() === match[2].toLowerCase());
    if (!unitChoice) return { ok: false, message: `Unknown unit “${match[2]}”.` };
    const factor = unitFactor(unitChoice.unit, rateUnit, units);
    if ('message' in factor) return { ok: false, message: factor.message };
    const replacement = `(${amountText.replace(/,/g, '')}*${formatNumber(factor.factor)})`;
    const start = match.index ?? 0;
    rewritten = `${rewritten.slice(0, start)}${replacement}${rewritten.slice(start + match[0].length)}`;
    detailLines.push(`${amountText} ${unitChoice.unit.name}${amount.amount === 1 ? '' : 's'} = ${formatNumber(amount.amount * factor.factor)} ${unitLabel(rateUnit, amount.amount * factor.factor)}`);
  }
  // Time system globals carry a dimension; convert their value into rateUnit.
  for (const symbol of ['SHOOT_DAYS', 'PREP_DAYS', 'PREP_WEEKS', 'POST_WEEKS', 'TOTAL_WEEKS']) {
    if (!new RegExp(`\\b${symbol}\\b`, 'i').test(rewritten)) continue;
    const dim = dimensionUnitForSymbol(symbol, units);
    if (!dim) return { ok: false, message: `Add the matching time unit in Library → Units to use ${symbol}.` };
    const factor = unitFactor(dim, rateUnit, units);
    if ('message' in factor) return { ok: false, message: factor.message };
    rewritten = rewritten.replace(new RegExp(`\\b${symbol}\\b`, 'gi'), `(${symbol}*${formatNumber(factor.factor)})`);
  }
  const evaluated = calculateProjectFormula(rewritten, project);
  if ('message' in evaluated) return { ok: false, message: evaluated.message };
  return {
    ok: true,
    value: evaluated.result.value,
    unit: rateUnit,
    rewritten,
    detailLines,
  };
}

/** Prepare one schedule-linked budget draft from authored text; never writes. */
export function prepareBudgetDraft(project: Project, quantityRaw: string, rateRaw: string): BudgetDraftResult {
  if (!project.budget) return { ok: false, message: 'This project has no budget yet.' };
  const version = activeBudgetVersion(project.budget);
  if (!version) return { ok: false, message: 'This project has no active budget version.' };
  const units = project.budget.units || [];
  const parsedRate = parseRate(rateRaw);
  if ('error' in parsedRate) return { ok: false, message: parsedRate.error };
  const rateUnit = findUnit(units, parsedRate.unitText);
  if (!rateUnit) {
    return {
      ok: false,
      message: `Unknown rate unit “${parsedRate.unitText}”. Use Library → Units.`,
      details: [`Available units: ${units.map(u => u.plural || u.name).join(', ')}`],
    };
  }
  let currencyToken: string | undefined;
  if (parsedRate.currencySymbol && parsedRate.currencyCode) {
    const byCode = findCurrency(project, parsedRate.currencyCode);
    if (byCode.error) return { ok: false, message: byCode.error };
    if (byCode.currency && byCode.currency.symbol !== parsedRate.currencySymbol) {
      return {
        ok: false,
        message: `Rate “${rateRaw}” mixes a currency symbol with a conflicting currency code; use one currency symbol or code.`,
      };
    }
    currencyToken = parsedRate.currencyCode;
  } else {
    currencyToken = parsedRate.currencySymbol || parsedRate.currencyCode;
  }
  const currencyCheck = findCurrency(project, currencyToken);
  if (currencyCheck.error) return { ok: false, message: currencyCheck.error };
  const currency = currencyCheck.currency;
  const baseCode = (version.settings?.currency || project.budget.settings.currency || 'USD').toUpperCase();
  const effectiveCurrency = currency || (project.budget.currencies || []).find(c => c.code.toUpperCase() === baseCode);
  const strip = stripQuantityUnit(quantityRaw, units);
  if (!strip.formula) return { ok: false, message: 'Give a quantity formula, such as SHOOT_DAYS + 2.' };
  const dimensional = evaluateDimensionalQuantity(quantityRaw, project, units, rateUnit);
  if (dimensional && 'message' in dimensional) {
    return { ok: false, message: `Quantity formula could not be evaluated: ${dimensional.message}` };
  }
  let quantity = 0;
  let convertedQty = 0;
  let qtyUnit: BudgetUnit;
  let conversionLine: string | null = null;
  const workingPrefix: string[] = [];
  let formulaForDisplay = strip.formula;
  let quantityDetails: string[] = [];
  if (dimensional && !('message' in dimensional)) {
    qtyUnit = dimensional.unit;
    quantity = dimensional.value;
    convertedQty = dimensional.value;
    formulaForDisplay = quantityRaw.trim();
    workingPrefix.push(`${quantityRaw.trim()} (in ${unitLabel(rateUnit, 1)}): ${dimensional.rewritten}`);
    quantityDetails = [...dimensional.detailLines, `= ${formatNumber(convertedQty)} ${unitLabel(rateUnit, convertedQty)}`];
  } else {
    if (strip.unit) qtyUnit = strip.unit;
    else {
      const inferred = inferQuantityUnit(strip.formula, units);
      if (inferred && 'error' in inferred) return { ok: false, message: inferred.error };
      qtyUnit = (inferred as BudgetUnit | undefined) || rateUnit;
    }
    const evaluated = calculateProjectFormula(strip.formula, project);
    if ('message' in evaluated) {
      return { ok: false, message: `Quantity formula could not be evaluated: ${evaluated.message}` };
    }
    quantity = evaluated.result.value;
    quantityDetails = evaluated.details;
    if (!Number.isFinite(quantity)) return { ok: false, message: 'The quantity result is not a finite number.' };
    if (quantity < 0) return { ok: false, message: 'The quantity result cannot be negative.' };
    convertedQty = quantity;
    if (qtyUnit.id !== rateUnit.id) {
      const converted = convertUnitQuantity(quantity, qtyUnit.id, rateUnit.id, units);
      if (!converted.ok || converted.value == null) {
        return { ok: false, message: converted.error || `Cannot convert ${unitLabel(qtyUnit, quantity)} into ${unitLabel(rateUnit, 1)}.` };
      }
      convertedQty = converted.value;
      conversionLine = `Converted: ${formatNumber(quantity)} ${unitLabel(qtyUnit, quantity)} = ${formatNumber(convertedQty)} ${unitLabel(rateUnit, convertedQty)}`;
    }
  }
  if (!Number.isFinite(convertedQty)) return { ok: false, message: 'The quantity result is not a finite number.' };
  if (convertedQty < 0) return { ok: false, message: 'The quantity result cannot be negative.' };
  const settingsCurrency = effectiveCurrency?.code || baseCode;
  const settingsSymbol = effectiveCurrency?.symbol || (settingsCurrency === baseCode ? (version.settings?.currencySymbol || project.budget.settings.currencySymbol) : undefined) || settingsCurrency;
  const moneySettings = {
    ...project.budget.settings,
    ...(version.settings || {}),
    currency: settingsCurrency,
    currencySymbol: settingsSymbol,
  };
  // Money is integer cents everywhere: round the authored rate once and use
  // the same cent value in the total and the displayed working.
  const rateCents = parsedRate.cents;
  const totalCents = roundHalfUp(convertedQty * rateCents);
  const rateDisplay = formatMoney(rateCents, moneySettings, { decimals: 2 });
  const totalDisplay = formatMoney(totalCents, moneySettings, { decimals: 2 });
  const qtyLabel = unitLabel(rateUnit, convertedQty);
  const qtyText = `${formatNumber(convertedQty)} ${qtyLabel}`;
  const rateText = `${rateDisplay} per ${unitLabel(rateUnit, 1)}`;
  const warnings: string[] = [];
  if (version.locked) {
    warnings.push(`Budget version “${version.name}” is locked; unlock it in Budget before adding this line.`);
  }
  if (currency && currency.code.toUpperCase() !== baseCode) {
    const rate = currency.rateToBase;
    if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
      const baseTotal = roundHalfUp(totalCents * rate);
      warnings.push(`Rate is in ${currency.code}; base estimate uses ${currency.code} → ${baseCode} at ${formatNumber(rate)}: ${formatMoney(baseTotal, { ...moneySettings, currency: baseCode, currencySymbol: project.budget.settings.currencySymbol || baseCode }, { decimals: 2 })}.`);
    } else {
      warnings.push(`Rate is in ${currency.code}, but no ${currency.code} exchange rate is set in Library → Currencies; no base-${baseCode} equivalent is shown.`);
    }
  } else if (!currency) {
    warnings.push(`No currency was given; the rate is shown in the project base currency ${baseCode}.`);
  }
  const working = [
    ...(workingPrefix.length ? workingPrefix : quantityDetails),
    ...(dimensional ? quantityDetails.slice(-1) : []),
    `Quantity: ${qtyText}`,
    ...(conversionLine ? [conversionLine] : []),
    `Rate: ${rateText}`,
    `= ${formatNumber(convertedQty)} ${qtyLabel} × ${rateDisplay} = ${totalDisplay}`,
  ];
  const title = `Budget line draft · ${formulaForDisplay} · ${rateText}`;
  return {
    ok: true,
    draft: {
      title,
      summary: `Prepared a schedule-linked budget draft: ${formatNumber(convertedQty)} ${unitLabel(rateUnit, convertedQty)} × ${rateText} = ${totalDisplay}; no budget line was created.`,
      formula: formulaForDisplay,
      versionName: version.name,
      versionLocked: !!version.locked,
      quantity,
      quantityText: qtyText,
      rateText,
      totalText: totalDisplay,
      working,
      facts: [
        { id: 'formula', label: 'Quantity formula', value: `${formulaForDisplay} = ${formatNumber(quantity)}` },
        { id: 'quantity', label: 'Quantity', value: qtyText },
        { id: 'rate', label: 'Rate', value: rateText },
        { id: 'total', label: 'Draft total', value: totalDisplay },
        { id: 'version', label: 'Budget version', value: `${version.name}${version.locked ? ' · locked' : ''}` },
      ],
      warnings,
      notes: [
        'Draft only: no budget line, expense or version was created.',
        'Open Budget to add the line; approvals, payments, publishing and exports stay in their dedicated Budget/Reports workflows. Version and export handoffs are not offered here.',
      ],
      handoffs: [
        { label: 'Open Budget', target: 'budget' },
        { label: 'Open Expenses', target: 'expenses' },
      ],
    },
  };
}
