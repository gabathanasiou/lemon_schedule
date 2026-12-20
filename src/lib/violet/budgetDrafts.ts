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
  unitText: string;
  currencySymbol?: string;
  currencyCode?: string;
}

function parseRate(raw: string): ParsedRate | { error: string } {
  const text = raw.trim().replace(/[?.]+$/g, '');
  // Amounts accept plain digits or correctly grouped thousands (1,250.50);
  // malformed grouping like 12,50 is rejected rather than read as 1,250.
  const match = /^(?:([£$€¥])\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?:\s*([A-Za-z]{3}))?(?:\s*(?:\/|per)\s*([A-Za-z]+))?$/.exec(text);
  if (!match) {
    return { error: `Rate “${raw}” must look like £500/day, 500 USD/day or £1,250/day (commas only for thousands).` };
  }
  const amount = Number(match[2].replace(/,/g, ''));
  if (!Number.isFinite(amount) || amount < 0) return { error: `Rate “${raw}” has an invalid amount.` };
  const explicitUnit = (match[4] || '').trim();
  const code = (match[3] || '').trim();
  let unitText = explicitUnit;
  if (!unitText && code) {
    // "500 day" without a slash: treat a unit-shaped word as the rate unit.
    if (/^[a-z]+$/.test(code)) unitText = code;
  }
  if (!unitText) return { error: `Name the rate unit, for example £500/day or £45/hour.` };
  // With an explicit `/unit` (or `per unit`), any 3-letter code is a currency
  // code regardless of case — never silently fall back to base currency.
  const unitCode = code && explicitUnit ? code.toUpperCase() : undefined;
  const symbol = match[1];
  return {
    amount,
    unitText,
    ...(symbol ? { currencySymbol: symbol } : {}),
    ...(unitCode ? { currencyCode: unitCode } : {}),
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
  const qtyUnit = strip.unit || rateUnit;
  const evaluated = calculateProjectFormula(strip.formula, project);
  if ('message' in evaluated) {
    return { ok: false, message: `Quantity formula could not be evaluated: ${evaluated.message}` };
  }
  const quantity = evaluated.result.value;
  if (!Number.isFinite(quantity)) return { ok: false, message: 'The quantity result is not a finite number.' };
  if (quantity < 0) return { ok: false, message: 'The quantity result cannot be negative.' };
  let convertedQty = quantity;
  let conversionLine: string | null = null;
  if (qtyUnit.id !== rateUnit.id) {
    const converted = convertUnitQuantity(quantity, qtyUnit.id, rateUnit.id, units);
    if (!converted.ok || converted.value == null) {
      return { ok: false, message: converted.error || `Cannot convert ${unitLabel(qtyUnit, quantity)} into ${unitLabel(rateUnit, 1)}.` };
    }
    convertedQty = converted.value;
    conversionLine = `Converted: ${formatNumber(quantity)} ${unitLabel(qtyUnit, quantity)} = ${formatNumber(convertedQty)} ${unitLabel(rateUnit, convertedQty)}`;
  }
  const settingsCurrency = effectiveCurrency?.code || baseCode;
  const settingsSymbol = effectiveCurrency?.symbol || (settingsCurrency === baseCode ? (version.settings?.currencySymbol || project.budget.settings.currencySymbol) : undefined) || settingsCurrency;
  const moneySettings = {
    ...project.budget.settings,
    ...(version.settings || {}),
    currency: settingsCurrency,
    currencySymbol: settingsSymbol,
  };
  const totalCents = roundHalfUp(convertedQty * parsedRate.amount * 100);
  const rateDisplay = formatMoney(roundHalfUp(parsedRate.amount * 100), moneySettings, { decimals: 2 });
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
    ...evaluated.details,
    `Quantity: ${qtyText}`,
    ...(conversionLine ? [conversionLine] : []),
    `Rate: ${rateText}`,
    `= ${formatNumber(convertedQty)} ${qtyLabel} × ${rateDisplay} = ${totalDisplay}`,
  ];
  const title = `Budget line draft · ${strip.formula} · ${rateText}`;
  return {
    ok: true,
    draft: {
      title,
      summary: `Prepared a schedule-linked budget draft: ${formatNumber(convertedQty)} ${unitLabel(rateUnit, convertedQty)} × ${rateText} = ${totalDisplay}; no budget line was created.`,
      formula: strip.formula,
      versionName: version.name,
      versionLocked: !!version.locked,
      quantity,
      quantityText: qtyText,
      rateText,
      totalText: totalDisplay,
      working,
      facts: [
        { id: 'formula', label: 'Quantity formula', value: `${strip.formula} = ${formatNumber(quantity)}` },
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
