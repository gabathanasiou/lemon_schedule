/**
 * Violet unit-aware rates and conversions (RM-509). Uses the project's
 * Library units/currencies and the canonical unit converter — never guesses
 * missing hours or exchange rates.
 */
import type { BudgetCurrency, BudgetUnit, Project } from '../../types';
import { computeBudget, type BudgetModel } from '../budget/calc';
import { formatMoney } from '../budget/format';
import { roundHalfUp } from '../budget/fringes';
import { convertUnitQuantity, unitHoursError } from '../budget/unitConversion';
import { formatNumber, type CalculationOutcome } from './calculate';
import { RATE_CALC_RE } from './interpret';
import { isKnownCurrencyCode, parseRateText, parseStrictAmount } from './money';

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
  const label = Math.abs(value) === 1 ? unit.name : (unit.plural || `${unit.name}s`);
  if (!capitalize) return label;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function budgetModelOf(project: Project | null): { model: BudgetModel } | { message: string } {
  if (!project) return { message: 'Open a project to use its units and currencies.' };
  if (!project.budget) return { message: 'This project has no budget units or currencies yet.' };
  const model = computeBudget(project);
  if (!model) return { message: 'This project has no budget version to read.' };
  return { model };
}

function findCurrencyByToken(model: BudgetModel, raw: string): { currency: BudgetCurrency } | { message: string } | null {
  const token = raw.trim();
  if (!token) return null;
  const currencies = model.budget.currencies || [];
  if (/^[A-Za-z]{3}$/.test(token)) {
    const code = token.toUpperCase();
    const byCode = currencies.find(c => c.code.toUpperCase() === code);
    if (byCode) return { currency: byCode };
  }
  if (/^[£$€¥]$/.test(token)) {
    const matches = currencies.filter(c => (c.symbol || '') === token);
    if (matches.length === 1) return { currency: matches[0] };
    if (matches.length > 1) {
      return { message: `Currency symbol ${token} matches more than one currency — use the 3-letter code.` };
    }
    return { message: `Currency ${token} is not in Library → Currencies.` };
  }
  return null;
}

function currencyLabel(currency: BudgetCurrency): string {
  return currency.symbol ? `${currency.symbol} ${currency.code}`.trim() : currency.code;
}

function currencyRate(currency: BudgetCurrency, model: BudgetModel): { rate: number } | { message: string } {
  if (currency.code.toUpperCase() === model.settings.currency.toUpperCase()) return { rate: 1 };
  const rate = currency.rateToBase;
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    return { message: `No exchange rate for ${currency.code} in Library → Currencies. Set ${model.settings.currency} per unit before converting.` };
  }
  return { rate };
}

function formatCurrencyAmount(value: number, currency: BudgetCurrency, model: BudgetModel): { display: string; rounded: number } {
  const cents = roundHalfUp(value * 100);
  const rounded = cents / 100;
  const display = formatMoney(cents, {
    ...model.settings,
    currency: currency.code,
    currencySymbol: currency.symbol || currency.code,
    decimals: 2,
  }, { decimals: 2 });
  return { display, rounded };
}

/** “3 days at 8 hours × £45/hour” — exact working with project units/currency. */
export function calculateRateExpression(raw: string, project: Project | null): CalculationOutcome {
  const match = RATE_CALC_RE.exec(String(raw || ''));
  if (!match) return { ok: false, message: 'Give me a rate calculation, such as “3 days at 8 hours × £45/hour”.' };
  const built = budgetModelOf(project);
  if ('message' in built) return { ok: false, message: built.message };
  const { model } = built;
  const units = model.budget.units || [];
  const parsedA = parseStrictAmount(match[1]);
  const parsedB = parseStrictAmount(match[3]);
  if ('error' in parsedA) return { ok: false, message: parsedA.error };
  if ('error' in parsedB) return { ok: false, message: parsedB.error };
  const countA = parsedA.amount;
  const countB = parsedB.amount;
  const rawRateAmount = match[6];
  const rawSymbol = match[5];
  const rawCode = match[7];
  const rawUnit = match[8];
  const projectSymbols = (model.budget.currencies || []).map(currency => currency.symbol || '').filter(Boolean);
  const rateText = `${rawSymbol || ''}${rawRateAmount}${rawCode ? ` ${rawCode}` : ''}/${rawUnit}`;
  const parsedRate = parseRateText(rateText, undefined, { symbols: projectSymbols });
  if ('message' in parsedRate) {
    if (parsedRate.reason === 'conflict' && rawSymbol && rawCode) {
      return { ok: false, message: `Rate mixes a conflicting currency symbol (${rawSymbol}) and code (${rawCode.toUpperCase()}); use one currency symbol or code.` };
    }
    return { ok: false, message: parsedRate.message };
  }
  const rate = parsedRate.amount;
  if (![countA, countB, rate].every(Number.isFinite)) return { ok: false, message: 'That rate calculation contains an invalid number.' };
  const unitA = findUnit(units, match[2]);
  const unitB = findUnit(units, match[4]);
  const unitC = findUnit(units, match[8]);
  const missing = [
    !unitA ? match[2] : '',
    !unitB ? match[4] : '',
    !unitC ? match[8] : '',
  ].filter(Boolean);
  if (missing.length > 0) {
    return { ok: false, message: `Unknown unit${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}. Use units from Library → Units.` };
  }
  for (const unit of [unitB!, unitC!]) {
    if (unit.type !== 'time') {
      return { ok: false, message: `${unit.name} is not a time unit, so it cannot be used in that rate.` };
    }
    const problem = unitHoursError(unit);
    if (problem) return { ok: false, message: problem };
  }
  let currency: BudgetCurrency | undefined;
  const symbol = match[5];
  const code = match[7];
  if (symbol && code) {
    const bySymbol = findCurrencyByToken(model, symbol);
    const byCode = findCurrencyByToken(model, code);
    if (bySymbol && 'message' in bySymbol) return { ok: false, message: bySymbol.message };
    if (byCode && 'message' in byCode) return { ok: false, message: byCode.message };
    if (!bySymbol || !('currency' in bySymbol) || !byCode || !('currency' in byCode)) {
      return { ok: false, message: `Unknown currency in that rate${code ? `: ${code.toUpperCase()}` : ''}.` };
    }
    if (bySymbol.currency.code.toUpperCase() !== byCode.currency.code.toUpperCase()) {
      return { ok: false, message: `Rate mixes a conflicting currency symbol (${symbol}) and code (${code.toUpperCase()}); use one currency symbol or code.` };
    }
    currency = byCode.currency;
  } else if (symbol || code) {
    const found = findCurrencyByToken(model, symbol || code);
    if (!found) {
      return {
        ok: false,
        message: code
          ? `Unknown currency code ${code.toUpperCase()} in that rate.`
          : 'Unknown currency in that rate.',
      };
    }
    if ('message' in found) return { ok: false, message: found.message };
    currency = found.currency;
  }
  const hoursPerB = unitB!.hours as number;
  const hoursPerC = unitC!.hours as number;
  const timeInC = countA * countB * (hoursPerB / hoursPerC);
  const result = timeInC * rate;
  if (!Number.isFinite(timeInC) || !Number.isFinite(result)) {
    return { ok: false, message: 'The result is not a finite number.' };
  }
  const rateLabel = currency ? `${currency.symbol || currency.code}${formatNumber(rate)}` : formatNumber(rate);
  const display = currency ? `${currency.symbol || `${currency.code} `}${formatNumber(result)}` : formatNumber(result);
  return {
    ok: true,
    result: { value: result, display },
    details: [
      `${formatNumber(countA)} ${unitLabel(unitA!, countA)} × ${formatNumber(countB)} ${unitLabel(unitB!, countB)} = ${formatNumber(timeInC)} ${unitLabel(unitC!, timeInC)}`,
      `${formatNumber(timeInC)} ${unitLabel(unitC!, timeInC)} × ${rateLabel}/${unitLabel(unitC!, 1)}`,
      `= ${display}`,
    ],
    source: `Calculation · ${model.version.name} units${currency ? ` · ${currencyLabel(currency)}` : ''}`,
  };
}

interface ParsedQuantity {
  kind: 'currency' | 'unit' | 'number';
  amount: number;
  currency?: BudgetCurrency;
  unit?: BudgetUnit;
}

function amountError(raw: string): string {
  const parsed = parseStrictAmount(raw);
  if ('code' in parsed && parsed.code === 'grouping') {
    return `“${raw.trim()}” is not a valid amount: use commas only for thousands, for example 1,250.50.`;
  }
  return `“${raw}” is not a valid amount.`;
}

function parseQuantity(raw: string, model: BudgetModel): ParsedQuantity | { message: string } {
  const text = raw.trim().replace(/\?+$/g, '');
  const units = model.budget.units || [];
  const currencySymbol = /^([£$€¥])\s*(.+)$/.exec(text);
  if (currencySymbol) {
    const amount = parseStrictAmount(currencySymbol[2]);
    if ('error' in amount) return { message: amountError(currencySymbol[2]) };
    const found = findCurrencyByToken(model, currencySymbol[1]);
    if (!found) return { message: `Unknown currency symbol ${currencySymbol[1]}.` };
    if ('message' in found) return found;
    return { kind: 'currency', amount: amount.amount, currency: found.currency };
  }
  const trailing = /^(.+?)\s+([A-Za-z]+)$/.exec(text);
  if (trailing) {
    const amount = parseStrictAmount(trailing[1]);
    if ('code' in amount && amount.code === 'grouping') return { message: amountError(trailing[1]) };
    if (!('error' in amount)) {
      const token = trailing[2];
      const currency = findCurrencyByToken(model, token);
      if (currency && 'currency' in currency) return { kind: 'currency', amount: amount.amount, currency: currency.currency };
      const unit = findUnit(units, token);
      if (unit) return { kind: 'unit', amount: amount.amount, unit };
      if (/^[A-Z]{3}$/.test(token)) {
        // Explicit uppercase currency code that is not in Library → Currencies
        // and does not name a Library unit.
        return { message: `Unknown currency ${token}. Add it in Library → Currencies or use the project base currency.` };
      }
      return { message: `Unknown unit or currency “${token}”. Use Library → Units or Currencies.` };
    }
  }
  const leadingCode = /^([A-Za-z]{3})\s+(.+)$/.exec(text);
  if (leadingCode) {
    const amount = parseStrictAmount(leadingCode[2]);
    if ('code' in amount && amount.code === 'grouping') return { message: amountError(leadingCode[2]) };
    if (!('error' in amount)) {
      const currency = findCurrencyByToken(model, leadingCode[1]);
      if (currency && 'currency' in currency) return { kind: 'currency', amount: amount.amount, currency: currency.currency };
      if (/^[A-Z]{3}$/.test(leadingCode[1]) || isKnownCurrencyCode(leadingCode[1])) {
        return { message: `Unknown currency ${leadingCode[1].toUpperCase()}. Add it in Library → Currencies or use the project base currency.` };
      }
    }
  }
  const bare = parseStrictAmount(text);
  if ('code' in bare && bare.code === 'grouping') return { message: amountError(text) };
  if (!('error' in bare)) return { kind: 'number', amount: bare.amount };
  return { message: `I could not read “${raw}” as an amount. Try “100 USD” or “5 days”.` };
}

/** Natural conversion: currency using project rates or time units using units. */
export function calculateConversion(fromRaw: string, toRaw: string, project: Project | null): CalculationOutcome {
  const built = budgetModelOf(project);
  if ('message' in built) return { ok: false, message: built.message };
  const { model } = built;
  const from = parseQuantity(fromRaw, model);
  if ('message' in from) return { ok: false, message: from.message };

  const toText = toRaw.trim().replace(/[?.]+$/g, '');
  const toCurrencyLookup = findCurrencyByToken(model, toText);
  let toCurrency: BudgetCurrency | undefined;
  if (toCurrencyLookup) {
    if ('message' in toCurrencyLookup) return { ok: false, message: toCurrencyLookup.message };
    toCurrency = toCurrencyLookup.currency;
  }
  const toUnit = toCurrency ? undefined : findUnit(model.budget.units || [], toText);

  if (from.kind === 'unit') {
    if (toCurrency) return { ok: false, message: 'Cannot convert a time unit into a currency — units and currencies do not mix.' };
    if (!toUnit) return { ok: false, message: `Unknown target unit “${toText}”. Use a unit from Library → Units.` };
    const converted = convertUnitQuantity(from.amount, from.unit!.id, toUnit.id, model.budget.units || []);
    if (!converted.ok || converted.value == null) return { ok: false, message: converted.error || 'That unit conversion is unavailable.' };
    const value = converted.value;
    const ratio = convertUnitQuantity(1, from.unit!.id, toUnit.id, model.budget.units || []);
    const fromLabel = unitLabel(from.unit!, from.amount);
    const toLabel = unitLabel(toUnit, value);
    const display = `${formatNumber(value)} ${toLabel}`;
    const details = [
      `From: ${formatNumber(from.amount)} ${fromLabel}`,
      ...(ratio.ok && ratio.value != null ? [`Conversion: 1 ${from.unit!.name} = ${formatNumber(ratio.value)} ${unitLabel(toUnit, ratio.value)}`] : []),
      `= ${display}`,
    ];
    return {
      ok: true,
      result: { value, display },
      details,
      source: `Budget › ${model.version.name} · Units (${from.unit!.name} → ${toUnit.name})`,
    };
  }

  if (from.kind === 'number' || from.kind === 'currency') {
    if (toUnit) return { ok: false, message: 'Cannot convert a currency amount into a time unit — units and currencies do not mix.' };
    if (!toCurrency) return { ok: false, message: `Unknown target currency or unit “${toText}”.` };
    let sourceCurrency = from.kind === 'currency' ? from.currency : undefined;
    if (!sourceCurrency) {
      sourceCurrency = (model.budget.currencies || []).find(c => c.code.toUpperCase() === model.settings.currency.toUpperCase());
    }
    if (!sourceCurrency) return { ok: false, message: `No currency ${model.settings.currency} in Library → Currencies.` };
    const fromRate = currencyRate(sourceCurrency, model);
    if ('message' in fromRate) return { ok: false, message: fromRate.message };
    const toRate = currencyRate(toCurrency, model);
    if ('message' in toRate) return { ok: false, message: toRate.message };
    const converted = from.amount * (fromRate.rate / toRate.rate);
    if (!Number.isFinite(converted)) return { ok: false, message: 'The converted amount is not a finite number.' };
    const money = formatCurrencyAmount(converted, toCurrency, model);
    const sourceDisplay = from.kind === 'currency'
      ? `${sourceCurrency.symbol || `${sourceCurrency.code} `}${formatNumber(from.amount)}`
      : `${formatNumber(from.amount)} ${sourceCurrency.code}`;
    const cross = fromRate.rate / toRate.rate;
    return {
      ok: true,
      result: { value: money.rounded, display: money.display },
      details: [
        `${sourceDisplay} (${sourceCurrency.code})`,
        `1 ${sourceCurrency.code} = ${formatNumber(cross)} ${toCurrency.code} · 1 ${sourceCurrency.code} = ${formatNumber(fromRate.rate)} ${model.settings.currency}, 1 ${toCurrency.code} = ${formatNumber(toRate.rate)} ${model.settings.currency}`,
        `= ${money.display}`,
      ],
      source: `Budget › ${model.version.name} · Currencies (${sourceCurrency.code} → ${toCurrency.code})`,
    };
  }

  return { ok: false, message: 'I could not understand that conversion.' };
}
