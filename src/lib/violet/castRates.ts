/** Cast booking-rate comparisons for Violet (RM-501). Read-only; compares
 * only known matching currency + unit, excludes unknowns/redactions, and
 * never posts pay or interprets booking text into project state. */
import type { CastMember, Project } from '../../types';
import type { DayView } from '../dayViewModel';
import { activeBudgetVersion } from '../budget/model';
import {
  CURRENCY_SYMBOLS, KNOWN_CURRENCY_CODES, isRedactedRate, parseRateText, strictRateUnit,
} from './money';
import type { ScheduleSnapshot } from './project';

export type RateUnit = 'day' | 'hour' | 'flat' | 'week' | 'unknown';

export interface RateTerm {
  memberId: string;
  name: string;
  boardId: string;
  value: number;
  currency: string;
  currencyKnown: boolean;
  assumedProjectCurrency: boolean;
  unit: RateUnit;
  zero: boolean;
  source: 'structured' | 'booking';
  rawRate: string;
  rawPer: string;
}

export type RateClassification =
  | { state: 'known'; memberId: string; name: string; boardId: string; rawRate: string; rawPer: string; term: RateTerm }
  | { state: 'missing' | 'redacted' | 'unparseable' | 'unknown-currency' | 'unknown-unit'; memberId: string; name: string; boardId: string; rawRate: string; rawPer: string; reason: string };

function projectCurrency(project: Project): { code: string; symbol?: string } | null {
  if (!project.budget) return null;
  const version = activeBudgetVersion(project.budget);
  if (!version) return null;
  const settings = { ...project.budget.settings, ...(version.settings || {}) };
  return settings.currency ? { code: settings.currency, ...(settings.currencySymbol ? { symbol: settings.currencySymbol } : {}) } : null;
}

function projectCurrencyCodes(project: Project): Set<string> {
  const codes = new Set<string>(KNOWN_CURRENCY_CODES);
  for (const currency of project.budget?.currencies || []) {
    if (currency.code) codes.add(currency.code.toUpperCase());
  }
  return codes;
}

interface ResolvedRateCurrency { code: string; assumed: boolean; explicit: boolean }

function resolveRateCurrency(
  project: Project,
  parsed: { symbol?: string; code?: string },
): ResolvedRateCurrency | { error: string } {
  const allowed = projectCurrencyCodes(project);
  if (parsed.symbol && parsed.code) {
    const code = parsed.code.toUpperCase();
    const mapped = CURRENCY_SYMBOLS[parsed.symbol];
    const projectMatch = (project.budget?.currencies || []).find(currency => currency.code.toUpperCase() === code);
    const symbolMatchesCode = mapped === code || (projectMatch?.symbol || '') === parsed.symbol;
    if (!symbolMatchesCode) return { error: `Rate mixes a currency symbol with a conflicting currency code (${parsed.symbol} / ${code}).` };
    if (!allowed.has(code)) return { error: `Currency ${code} is not recognised.` };
    return { code, assumed: false, explicit: true };
  }
  if (parsed.code) {
    const code = parsed.code.toUpperCase();
    if (!allowed.has(code)) return { error: `Currency ${code} is not recognised.` };
    return { code, assumed: false, explicit: true };
  }
  if (parsed.symbol) {
    // Prefer a unique project-library currency for this symbol; otherwise the
    // standard symbol mapping.
    const matches = (project.budget?.currencies || []).filter(currency => (currency.symbol || '') === parsed.symbol);
    const matchCodes = [...new Set(matches.map(currency => currency.code.toUpperCase()))];
    if (matchCodes.length === 1) return { code: matchCodes[0], assumed: false, explicit: true };
    if (matchCodes.length > 1) return { error: `Currency symbol ${parsed.symbol} matches more than one currency — use the 3-letter code.` };
    const mapped = CURRENCY_SYMBOLS[parsed.symbol];
    if (mapped) return { code: mapped, assumed: false, explicit: true };
    return { error: `Unknown currency symbol ${parsed.symbol}.` };
  }
  const base = projectCurrency(project);
  if (base) return { code: base.code.toUpperCase(), assumed: true, explicit: false };
  return { error: 'Rate currency is unknown.' };
}

export function projectBaseCurrency(project: Project): { code: string; symbol?: string } | null {
  return projectCurrency(project);
}

export function normalizeRateUnit(raw: string): RateUnit {
  return normalizeUnit(raw);
}

function normalizeUnit(raw: string): RateUnit {
  return strictRateUnit(raw);
}

export function classifyCastRate(project: Project, member: CastMember): RateClassification {
  const rawRate = String(member.rate ?? '').trim();
  const rawPer = String(member.per ?? '').trim();
  if (isRedactedRate(rawRate, rawPer)) {
    // Redacted records expose neither raw field anywhere in answers.
    return {
      state: 'redacted', memberId: member.id, name: member.name, boardId: member.id,
      rawRate: '', rawPer: '', reason: 'Booking rate is redacted or hidden.',
    };
  }
  const base = { memberId: member.id, name: member.name, boardId: member.id, rawRate, rawPer };
  if (!rawRate && !rawPer && member.rateCents == null) {
    return { state: 'missing', ...base, reason: 'No booking rate is recorded.' };
  }
  const structured = member.rateCents != null && Number.isFinite(member.rateCents) && !!member.rateUnit;
  const projectSymbols = (project.budget?.currencies || [])
    .map(currency => currency.symbol || '')
    .filter(Boolean);
  let parsed: ReturnType<typeof parseRateText> | null = null;
  if (rawRate || rawPer) {
    if (rawRate) {
      const textParse = parseRateText(rawRate, rawPer, { symbols: projectSymbols });
      if ('message' in textParse) {
        // A structured numeric rate is authoritative; tolerate a legacy/display
        // text string that is a range, old label or otherwise non-authoritative.
        if (!structured) return { state: 'unparseable', ...base, reason: textParse.message };
        parsed = null;
      } else {
        parsed = textParse;
      }
    } else if (rawPer && strictRateUnit(rawPer) === 'unknown') {
      if (!structured) return { state: 'unparseable', ...base, reason: 'Booking rate is not a number.' };
    }
  }
  let value: number;
  let unit: RateUnit;
  let source: RateTerm['source'];
  if (structured) {
    value = (member.rateCents as number) / 100;
    unit = normalizeUnit(String(member.rateUnit));
    source = 'structured';
  } else {
    if (!parsed || 'message' in parsed) {
      return { state: 'unparseable', ...base, reason: 'Booking rate is not a number.' };
    }
    value = parsed.amount;
    if (!Number.isFinite(value)) return { state: 'unparseable', ...base, reason: 'Booking rate is not a finite number.' };
    if (value < 0) return { state: 'unparseable', ...base, reason: 'Negative rates are not comparable.' };
    unit = normalizeUnit(parsed.unitText || rawPer);
    source = 'booking';
  }
  const parsedOk = parsed && !('message' in parsed) ? parsed : null;
  const currencyInfo = parsedOk
    ? resolveRateCurrency(project, { ...(parsedOk.symbol ? { symbol: parsedOk.symbol } : {}), ...(parsedOk.code ? { code: parsedOk.code } : {}) })
    : resolveRateCurrency(project, {});
  if ('error' in currencyInfo) {
    const unknownCodeOnly = !parsedOk || (!parsedOk.symbol && !!parsedOk.code);
    if (unknownCodeOnly && parsedOk && parsedOk.code && !projectCurrencyCodes(project).has(parsedOk.code.toUpperCase())) {
      return { state: 'unknown-currency', ...base, reason: `Currency ${parsedOk.code.toUpperCase()} is not recognised.` };
    }
    if (parsedOk && parsedOk.symbol && parsedOk.code) {
      return { state: 'unparseable', ...base, reason: currencyInfo.error };
    }
    return { state: 'unknown-currency', ...base, reason: 'Rate currency is unknown.' };
  }
  if (unit === 'unknown') {
    return { state: 'unknown-unit', ...base, reason: 'Rate period/unit is unknown.' };
  }
  return {
    state: 'known',
    ...base,
    term: {
      memberId: member.id,
      name: member.name,
      boardId: member.id,
      value,
      currency: currencyInfo.code,
      currencyKnown: true,
      assumedProjectCurrency: currencyInfo.assumed,
      unit,
      zero: value === 0,
      source,
      rawRate,
      rawPer,
    },
  };
}

export function formatRateValue(value: number): string {
  return Number.isInteger(value) ? value.toLocaleString('en-US') : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function rateBasisLabel(unit: RateUnit): string {
  if (unit === 'day') return 'per day';
  if (unit === 'hour') return 'per hour';
  if (unit === 'flat') return 'flat';
  if (unit === 'week') return 'per week';
  return 'unit unknown';
}

export interface AppearanceRateRow {
  memberId: string;
  name: string;
  boardId: string;
  classification: RateClassification;
  appearances: number;
  days: string[];
}

/** Join cast booking terms to dated appearances from the canonical DayView. */
export function appearancesWithRates(project: Project, snapshot: ScheduleSnapshot, date?: string): AppearanceRateRow[] {
  const days = date ? snapshot.days.filter(day => day.date === date) : snapshot.days;
  const members = new Map((project.castMembers || []).map(member => [member.id, member]));
  const seen = new Map<string, { entry: { key: string; name: string; boardId?: string }; dates: Set<string>; count: number }>();
  for (const day of days) {
    for (const entry of day.cast) {
      const current = seen.get(entry.key) || { entry, dates: new Set<string>(), count: 0 };
      current.dates.add(day.date);
      current.count += 1;
      seen.set(entry.key, current);
    }
  }
  return [...seen.entries()].map(([key, value]) => {
    const member = members.get(key);
    if (!member) {
      const classification: RateClassification = {
        state: 'missing',
        memberId: key,
        name: value.entry.name || 'Unknown cast',
        boardId: value.entry.boardId || key,
        rawRate: '',
        rawPer: '',
        reason: 'Cast member is no longer in the project roster.',
      };
      return {
        memberId: key,
        name: classification.name,
        boardId: classification.boardId,
        classification,
        appearances: value.count,
        days: [...value.dates].sort(),
      };
    }
    const classification = classifyCastRate(project, member);
    return {
      memberId: member.id,
      name: member.name,
      boardId: member.id,
      classification,
      appearances: value.count,
      days: [...value.dates].sort(),
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || a.boardId.localeCompare(b.boardId));
}

export interface RateThreshold {
  amount: number;
  currency: string;
  unit: RateUnit;
}

export function parseRateThreshold(rawThreshold: string, rawUnit: string, project: Project): RateThreshold | { error: string } {
  const text = String(rawThreshold || '').trim();
  const parsed = parseRateText(text, rawUnit);
  if ('message' in parsed) return { error: parsed.message };
  const unit = normalizeUnit(parsed.unitText || rawUnit);
  if (unit === 'unknown') return { error: 'Say which rate period — per day, per hour, flat or per week.' };
  const currencyInfo = resolveRateCurrency(project, {
    ...(parsed.symbol ? { symbol: parsed.symbol } : {}),
    ...(parsed.code ? { code: parsed.code } : {}),
  });
  if ('error' in currencyInfo) {
    return { error: currencyInfo.error === 'Rate currency is unknown.'
      ? 'That rate has no currency and the project budget has no base currency.'
      : currencyInfo.error };
  }
  return { amount: parsed.amount, currency: currencyInfo.code, unit };
}

export function rateCompareLabel(term: RateTerm): string {
  const currency = term.assumedProjectCurrency ? `${term.currency} (project base)` : term.currency;
  return `${currency} ${formatRateValue(term.value)} ${rateBasisLabel(term.unit)}`;
}

/** Map a rate-query currency token (code or symbol) to its ISO code. */
export function currencyTokenCode(raw: string | undefined): string | undefined {
  const token = String(raw || '').trim();
  if (!token) return undefined;
  if (CURRENCY_SYMBOLS[token]) return CURRENCY_SYMBOLS[token];
  return /^[a-z]{3}$/i.test(token) ? token.toUpperCase() : undefined;
}

export function aboveThreshold(rows: AppearanceRateRow[], threshold: RateThreshold, inclusive = false): {
  matching: AppearanceRateRow[];
  excluded: { row: AppearanceRateRow; reason: string }[];
  below: AppearanceRateRow[];
} {
  const matching: AppearanceRateRow[] = [];
  const excluded: { row: AppearanceRateRow; reason: string }[] = [];
  const below: AppearanceRateRow[] = [];
  for (const row of rows) {
    if (row.classification.state !== 'known') {
      excluded.push({ row, reason: row.classification.reason });
      continue;
    }
    const term = row.classification.term;
    if (term.currency !== threshold.currency) {
      excluded.push({ row, reason: `Currency is ${term.currency}, not ${threshold.currency}.` });
      continue;
    }
    if (term.unit !== threshold.unit) {
      excluded.push({ row, reason: `Rate is ${rateBasisLabel(term.unit)}, not ${rateBasisLabel(threshold.unit)}.` });
      continue;
    }
    if (inclusive ? term.value >= threshold.amount : term.value > threshold.amount) matching.push(row);
    else below.push(row);
  }
  const byValue = (a: AppearanceRateRow, b: AppearanceRateRow) =>
    ((b.classification as { term: RateTerm }).term.value - (a.classification as { term: RateTerm }).term.value)
    || a.name.localeCompare(b.name);
  return { matching: matching.sort(byValue), excluded, below: below.sort(byValue) };
}

export function castRateClassifications(project: Project): RateClassification[] {
  return (project.castMembers || [])
    .map(member => classifyCastRate(project, member))
    .sort((a, b) => a.name.localeCompare(b.name) || a.memberId.localeCompare(b.memberId));
}

export function rateMatchesBasis(classification: RateClassification, currency: string | undefined, unit: RateUnit | undefined): boolean {
  if (classification.state !== 'known') return false;
  if (currency && classification.term.currency !== currency) return false;
  if (unit && classification.term.unit !== unit) return false;
  return true;
}

export function dayCastNames(day: DayView): string[] {
  return day.cast.map(entry => entry.name);
}
