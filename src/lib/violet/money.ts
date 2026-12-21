/** Shared strict money, currency and period parsing for Violet (RM-515).
 *
 * One parser serves budget drafts, conversions, mixed-rate arithmetic,
 * cast-rate classification/queries and booking/cast drafts. It never guesses
 * missing currency or period, rejects malformed thousands grouping and
 * conflicting symbol/code markers, and reports contradictions explicitly. */

export const CURRENCY_SYMBOLS: Record<string, string> = { '£': 'GBP', '$': 'USD', '€': 'EUR', '¥': 'JPY' };
export const KNOWN_CURRENCY_CODES = ['GBP', 'USD', 'EUR', 'JPY', 'CAD', 'AUD', 'CHF'] as const;

export function symbolForCurrency(code: string): string | undefined {
  const upper = code.toUpperCase();
  return Object.entries(CURRENCY_SYMBOLS).find(([, mapped]) => mapped === upper)?.[0];
}

export function isKnownCurrencyCode(code: string): boolean {
  return (KNOWN_CURRENCY_CODES as readonly string[]).includes(code.toUpperCase());
}

/** Strict positive-or-zero amount: digits or correctly grouped thousands. */
export function parseStrictAmount(raw: string): { ok: true; amount: number } | { ok: false; error: string; code: 'grouping' | 'amount' } {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: false, code: 'amount', error: 'Enter an amount.' };
  if (/^\d+(?:\.\d+)?$/.test(text) || /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text)) {
    const amount = Number(text.replace(/,/g, ''));
    if (Number.isFinite(amount)) return { ok: true, amount };
  }
  if (/,/.test(text)) return { ok: false, code: 'grouping', error: 'Use commas only for thousands, for example 1,250.50.' };
  return { ok: false, code: 'amount', error: `“${raw}” is not a valid number.` };
}

const UNIT_ALIASES: Record<string, string> = {
  day: 'day', days: 'day', daily: 'day',
  hour: 'hour', hours: 'hour', hr: 'hour', hrs: 'hour', hourly: 'hour',
  week: 'week', weeks: 'week', wk: 'week', weekly: 'week',
  flat: 'flat', fitting: 'flat', oneoff: 'flat', 'one-off': 'flat', session: 'flat',
  month: 'month', months: 'month', monthly: 'month',
  each: 'each', unit: 'each', units: 'each',
  allow: 'allow', allowance: 'allow',
  percent: 'percent', '%': 'percent',
};

const PERIOD_WORDS = new Set(['day', 'days', 'daily', 'hour', 'hours', 'hr', 'hrs', 'hourly', 'week', 'weeks', 'wk', 'weekly', 'flat', 'fitting', 'session', 'month', 'months', 'monthly', 'each', 'unit', 'units', 'allow', 'allowance', 'percent', 'per', 'a', 'an', 'for', 'to']);

/** Canonicalize a period word for strict comparisons; unknown words stay lowercased. */
export function normalizePeriodWord(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/^per\s+/, '').replace(/^a\s+/, '').replace(/^\/\s*/, '');
  return UNIT_ALIASES[key] || key;
}

export type RateTextFailure =
  | { ok: false; reason: 'grouping' | 'malformed' | 'range' | 'negative' | 'multiple' | 'missing-unit' | 'conflict' | 'contradictory-unit'; message: string }
  | { ok: true; amount: number; symbol?: string; code?: string; unitText?: string; explicitUnit: boolean };

const RATE_UNIT_WORD = /^[A-Za-z][A-Za-z0-9_-]*$/;

/**
 * Parse a rate such as “£500/day”, “500 USD/day”, “£1,250/day”, “500 day”,
 * “£600” + per “Day”, or “ZAR 8000/day”. Unknown explicit codes are returned
 * (never silently replaced by the base currency) so callers can validate them.
 */
export function parseRateText(rawRate: string, rawPer?: string): RateTextFailure {
  const original = String(rawRate ?? '');
  let text = original.trim().replace(/[?.]+$/g, '').trim();
  const perInput = String(rawPer ?? '').trim();
  if (!text && !perInput) return { ok: false, reason: 'malformed', message: 'Give a rate such as £500/day.' };
  if (text.includes('–') || text.includes('—') || /\d[\d,]*(?:\.\d+)?\s*(?:-|\bto\b)\s*[£$€¥]?\s*\d/i.test(text)) {
    return { ok: false, reason: 'range', message: `Rate “${original}” is a range, not a single number.` };
  }
  if (/^\s*[-−]\s*\d/.test(text)) return { ok: false, reason: 'negative', message: 'Negative rates are not valid.' };

  // Currency symbols: reject repeated/conflicting symbols.
  const symbols = [...text.matchAll(/[£$€¥]/g)].map(match => match[0]);
  if (symbols.length > 1) {
    return { ok: false, reason: 'conflict', message: 'Rate mixes more than one currency symbol.' };
  }
  const symbol = symbols[0];
  if (symbol) text = text.replace(symbol, ' ').trim();

  // Pull the one numeric amount out; any second number is a malformed rate.
  const numericTokens = text.match(/\d[\d,]*(?:\.\d+)?/g) || [];
  if (numericTokens.length === 0) return { ok: false, reason: 'malformed', message: `Rate “${original}” has no amount.` };
  if (numericTokens.length > 1) return { ok: false, reason: 'multiple', message: `Rate “${original}” has more than one number.` };
  const amountToken = numericTokens[0];
  const amountCheck = parseStrictAmount(amountToken);
  if ('code' in amountCheck) {
    return {
      ok: false,
      reason: amountCheck.code === 'grouping' ? 'grouping' : 'malformed',
      message: `Rate “${original}” must look like £500/day, 500 USD/day or £1,250/day (commas only for thousands).`,
    };
  }
  text = text.replace(amountToken, ' ').replace(/\s+/g, ' ').trim();

  // Extract explicit period: “/day”, “per day”, “a day”.
  let unitText: string | undefined;
  let explicitUnit = false;
  const slashUnits = [...text.matchAll(/\/\s*([A-Za-z%-]+)/g)].map(match => match[1]);
  if (slashUnits.length > 1) return { ok: false, reason: 'multiple', message: `Rate “${original}” names more than one period.` };
  if (slashUnits.length === 1) {
    unitText = slashUnits[0];
    explicitUnit = true;
    text = text.replace(/\/\s*[A-Za-z%-]+/, ' ').replace(/\s+/g, ' ').trim();
  }
  const perMatch = /\b(?:per|a|an)\s+([A-Za-z%-]+)\b/i.exec(text);
  const extraPerCount = (text.match(/\b(?:per|a|an)\s+[A-Za-z%-]+\b/gi) || []).length;
  if (extraPerCount > 1) return { ok: false, reason: 'multiple', message: `Rate “${original}” names more than one period.` };
  if (perMatch) {
    const word = perMatch[1];
    if (explicitUnit && normalizePeriodWord(word) !== normalizePeriodWord(unitText!)) {
      return { ok: false, reason: 'contradictory-unit', message: `Rate “${original}” names conflicting periods (${unitText} and ${word}).` };
    }
    unitText = word;
    explicitUnit = true;
    text = text.replace(perMatch[0], ' ').replace(/\s+/g, ' ').trim();
  }
  if (explicitUnit && unitText && !RATE_UNIT_WORD.test(unitText)) {
    return { ok: false, reason: 'malformed', message: `Rate “${original}” has an invalid period.` };
  }

  // Remaining tokens are currency code(s) or, with no explicit period, a legacy period word.
  const restTokens = text.split(/[\s,]+/).map(token => token.trim()).filter(Boolean);
  const codes: string[] = [];
  for (const token of restTokens) {
    if (!/^[A-Za-z]{3}$/.test(token)) {
      return { ok: false, reason: 'malformed', message: `Rate “${original}” must look like £500/day, 500 USD/day or £1,250/day (commas only for thousands).` };
    }
    const lower = token.toLowerCase();
    const isKnownCode = isKnownCurrencyCode(token);
    const isUpperCode = /^[A-Z]{3}$/.test(token);
    if (isKnownCode || isUpperCode) {
      codes.push(token.toUpperCase());
      continue;
    }
    // Lowercase 3 letters: currency code when a slash/per period is present (for
    // example “500 xyz/day”), otherwise a legacy unit such as “500 day”.
    if (explicitUnit) {
      codes.push(token.toUpperCase());
      continue;
    }
    if (PERIOD_WORDS.has(lower)) {
      unitText = token;
      explicitUnit = true;
      continue;
    }
    return { ok: false, reason: 'malformed', message: `Rate “${original}” has an unrecognised currency or unit “${token}”.` };
  }
  if (codes.length > 1) return { ok: false, reason: 'multiple', message: `Rate “${original}” has more than one currency code.` };
  const code = codes[0];

  if (symbol && code) {
    const mapped = CURRENCY_SYMBOLS[symbol];
    if (mapped && mapped !== code) {
      return { ok: false, reason: 'conflict', message: `Rate “${original}” mixes a currency symbol with a conflicting currency code; use one currency symbol or code.` };
    }
  }

  // Merge the separate Per field.
  if (perInput) {
    const perPeriod = perInput.trim().replace(/^per\s+/i, '').replace(/^\/\s*/, '').replace(/^a\s+/i, '').trim();
    if (perPeriod) {
      const slash = perPeriod.match(/^([A-Za-z%-]+)\s*\/\s*([A-Za-z%-]+)$/);
      if (slash) {
        // Tolerate “£500/day / Day” only when both agree.
        if (normalizePeriodWord(slash[1]) !== normalizePeriodWord(slash[2])) {
          return { ok: false, reason: 'contradictory-unit', message: `Rate “${original}” names conflicting periods.` };
        }
        if (!unitText) { unitText = slash[2]; explicitUnit = true; }
      } else if (!unitText) {
        unitText = perPeriod;
        explicitUnit = true;
      } else if (normalizePeriodWord(unitText) !== normalizePeriodWord(perPeriod)) {
        return { ok: false, reason: 'contradictory-unit', message: `Rate period ${unitText} conflicts with Per ${perInput}.` };
      }
    }
  }
  if (!unitText) {
    // A bare rate with no period is accepted only as a stored booking value
    // when parseRateText is used for classification with a separate Per; the
    // budget caller checks explicitUnit itself.
    return { ok: true, amount: amountCheck.amount, ...(symbol ? { symbol } : {}), ...(code ? { code } : {}), explicitUnit: false };
  }
  return {
    ok: true,
    amount: amountCheck.amount,
    ...(symbol ? { symbol } : {}),
    ...(code ? { code } : {}),
    unitText,
    explicitUnit,
  };
}

/** Strict cast-rate period/unit name. */
export type StrictRateUnit = 'day' | 'hour' | 'flat' | 'week' | 'unknown';
export function strictRateUnit(raw: string | undefined): StrictRateUnit {
  const unit = normalizePeriodWord(String(raw || ''));
  if (unit === 'day') return 'day';
  if (unit === 'hour') return 'hour';
  if (unit === 'flat') return 'flat';
  if (unit === 'week') return 'week';
  return 'unknown';
}

/** Validate editable booking/cast rate + per fields (draft and plan guard). */
export function validateRateFields(rateRaw: string, perRaw: string): { ok: true } | { ok: false; message: string } {
  const rate = String(rateRaw ?? '').trim();
  const per = String(perRaw ?? '').trim();
  if (!rate) {
    if (per && strictRateUnit(per) === 'unknown') return { ok: false, message: `“${per}” is not a recognised rate period.` };
    return { ok: true };
  }
  const parsed = parseRateText(rate, per);
  if ('message' in parsed) return { ok: false, message: parsed.message };
  if (!parsed.explicitUnit || !parsed.unitText) {
    return { ok: false, message: 'Include a rate period, such as /day or fill in the Per field.' };
  }
  if (strictRateUnit(parsed.unitText) === 'unknown') {
    return { ok: false, message: `“${parsed.unitText}” is not a recognised rate period (use day, hour, week or flat).` };
  }
  if (parsed.code && !isKnownCurrencyCode(parsed.code)) {
    return { ok: false, message: `Unknown currency code “${parsed.code}”. Use a supported currency code.` };
  }
  return { ok: true };
}
