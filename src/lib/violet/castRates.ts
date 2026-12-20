/** Cast booking-rate comparisons for Violet (RM-501). Read-only; compares
 * only known matching currency + unit, excludes unknowns/redactions, and
 * never posts pay or interprets booking text into project state. */
import type { CastMember, Project } from '../../types';
import type { DayView } from '../dayViewModel';
import { activeBudgetVersion } from '../budget/model';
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

const CURRENCY_SYMBOLS: Record<string, string> = { '£': 'GBP', '$': 'USD', '€': 'EUR', '¥': 'JPY' };
const CURRENCY_CODES = ['GBP', 'USD', 'EUR', 'JPY', 'CAD', 'AUD', 'CHF'];
const REDACTED_RE = /\b(?:redacted|hidden|withheld|confidential|private)\b|\[[^\]]*\]|\*{2,}|—/i;
const RANGE_RE = /\d[\d,]*(?:\.\d+)?\s*(?:-|–|—|\bto\b)\s*[£$€¥]?\s*\d[\d,]*(?:\.\d+)?/i;

function projectCurrency(project: Project): { code: string; symbol?: string } | null {
  if (!project.budget) return null;
  const version = activeBudgetVersion(project.budget);
  if (!version) return null;
  const settings = { ...project.budget.settings, ...(version.settings || {}) };
  return settings.currency ? { code: settings.currency, ...(settings.currencySymbol ? { symbol: settings.currencySymbol } : {}) } : null;
}

function detectCurrency(raw: string, project: Project): { code: string; assumed: boolean; explicit: boolean } {
  const codeMatch = CURRENCY_CODES.find(code => new RegExp(`\\b${code}\\b`, 'i').test(raw));
  if (codeMatch) return { code: codeMatch, assumed: false, explicit: true };
  for (const [symbol, code] of Object.entries(CURRENCY_SYMBOLS)) {
    if (raw.includes(symbol)) return { code, assumed: false, explicit: true };
  }
  const base = projectCurrency(project);
  if (base) {
    if (raw.includes(base.symbol || '')) return { code: base.code, assumed: true, explicit: false };
    return { code: base.code, assumed: true, explicit: false };
  }
  return { code: '', assumed: false, explicit: false };
}

export function projectBaseCurrency(project: Project): { code: string; symbol?: string } | null {
  return projectCurrency(project);
}

export function normalizeRateUnit(raw: string): RateUnit {
  return normalizeUnit(raw);
}

function normalizeUnit(raw: string): RateUnit {
  const text = raw.trim().toLowerCase().replace(/^per\s+/, '').replace(/^a\s+/, '').replace(/^\/\s*/, '');
  if (!text) return 'unknown';
  if (/^(?:day|daily|days)$/.test(text)) return 'day';
  if (/^(?:hour|hourly|hr|hrs)$/.test(text)) return 'hour';
  if (/^(?:flat|fitting|one[-\s]?off|session)$/.test(text)) return 'flat';
  if (/^(?:week|weekly|wk)$/.test(text)) return 'week';
  return 'unknown';
}

function parseBookingUnit(rawRate: string, rawPer: string): { unit: RateUnit; text: string } {
  const fromPer = normalizeUnit(rawPer);
  if (fromPer !== 'unknown') return { unit: fromPer, text: rawPer };
  const suffix = /\/([A-Za-z]+)\s*$/.exec(rawRate.trim());
  if (suffix) return { unit: normalizeUnit(suffix[1]), text: suffix[1] };
  const per = /\b(?:per|a)\s+(day|hour|week|flat|fitting)\b/i.exec(rawRate);
  if (per) return { unit: normalizeUnit(per[1]), text: per[1] };
  return { unit: 'unknown', text: rawPer };
}

export function classifyCastRate(project: Project, member: CastMember): RateClassification {
  const rawRate = String(member.rate ?? '').trim();
  const rawPer = String(member.per ?? '').trim();
  const base = { memberId: member.id, name: member.name, boardId: member.id, rawRate, rawPer };
  if (REDACTED_RE.test(rawRate) || REDACTED_RE.test(rawPer)) {
    return { state: 'redacted', ...base, reason: 'Booking rate is redacted or hidden.' };
  }
  if (!rawRate && !rawPer && member.rateCents == null) {
    return { state: 'missing', ...base, reason: 'No booking rate is recorded.' };
  }
  const currencyInfo = detectCurrency(`${rawRate} ${rawPer}`, project);
  let value: number | null = null;
  let source: RateTerm['source'] = 'booking';
  let unit: RateUnit = 'unknown';
  if (member.rateCents != null && Number.isFinite(member.rateCents) && member.rateUnit) {
    value = member.rateCents / 100;
    unit = member.rateUnit;
    source = 'structured';
  } else {
    if (RANGE_RE.test(rawRate)) {
      return { state: 'unparseable', ...base, reason: 'Booking rate is a range, not a single number.' };
    }
    const numberMatch = /-?\d[\d,]*(?:\.\d+)?/.exec(rawRate);
    if (!numberMatch) return { state: 'unparseable', ...base, reason: 'Booking rate is not a number.' };
    value = Number(numberMatch[0].replace(/,/g, ''));
    if (!Number.isFinite(value)) return { state: 'unparseable', ...base, reason: 'Booking rate is not a finite number.' };
    if (value < 0) return { state: 'unparseable', ...base, reason: 'Negative rates are not comparable.' };
    unit = parseBookingUnit(rawRate, rawPer).unit;
  }
  if (!currencyInfo.code) {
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
  const match = /([£$€¥])?\s*([\d,]+(?:\.\d+)?)/.exec(text);
  if (!match) return { error: `I could not read “${text}” as a rate amount.` };
  const amount = Number(match[2].replace(/,/g, ''));
  if (!Number.isFinite(amount)) return { error: 'That rate threshold is not a finite number.' };
  const unit = normalizeUnit(rawUnit);
  if (unit === 'unknown') return { error: 'Say which rate period — per day, per hour, flat or per week.' };
  const currency = match[1] ? CURRENCY_SYMBOLS[match[1]] : projectCurrency(project)?.code;
  if (!currency) return { error: 'That rate has no currency and the project budget has no base currency.' };
  return { amount, currency, unit };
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
