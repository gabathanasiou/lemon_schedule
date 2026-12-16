import type { DailyReport, DailyReportBaselineCrew } from '../types';
import { normalizeClockInput, resolveDailyReportCrew } from './dailyReport';
import { resolveReportPay } from './dailyReportPay';
import { removedReportCrew } from './dailyReportRegeneration';
import { productionDayIdOfMeta } from './dayMeta';
import { getBrowserTimeZone } from './timezones';

/**
 * RM-361 Wave 2a — neutral turnaround facts for a captured Daily Report.
 * Wave 4 adds a live rest-shortfall warning only where the report's saved pay
 * snapshot configures `minimumRestMinutes` on the person's profile. There is
 * no statutory default: absent terms mean no threshold and no warning.
 *
 * Pure, React-free projection. It compares each crew person's last reported
 * wrap on the report's captured baseline with their earliest planned call on a
 * strictly later live production day (matched by stable personId, across roles
 * and dates). Rest is elapsed time in the production timezone; the warning is
 * recalculated live and never mutates the saved report or its history.
 */

/** Narrow DayView shape needed by the projection (a full DayView is assignable). */
export interface TurnaroundDayLike {
  date: string;
  label?: string;
  chronoDay?: number;
  /** Canonical durable day identity carried on DayMeta. */
  meta?: { productionDayId?: string } | null;
  /** Governing daybreak row identity (canonical fallback for legacy reports). */
  daybreakRow?: {
    id?: string;
    daybreakMeta?: { productionDayId?: string } | null;
  } | null;
  crew: readonly {
    person: { id: string };
    role?: string;
    noCall?: boolean;
    resolvedCall: string;
  }[];
}

export interface TurnaroundNextCall {
  /** Calendar date `YYYY-MM-DD` from the live DayView. */
  date: string;
  /** Normalized `HH:MM` resolvedCall from the live DayView crew entry. */
  time: string;
  dayLabel: string;
  chronoDay: number;
}

export type TurnaroundRest =
  | { status: 'known'; minutes: number; label: string }
  | { status: 'not-reported'; label: string }
  | { status: 'unknown'; reason: 'no-next-call' | 'malformed'; label: string };

/** Live comparison of known rest with a configured optional minimum. */
export interface TurnaroundRestCheck {
  /** Optional minimum rest configured on the saved pay profile, in minutes. */
  minimumMinutes: number;
  /** Minutes short of the minimum (0 when the minimum is met). */
  shortfallMinutes: number;
  /** True only when known rest is below the configured minimum. */
  short: boolean;
  profileId: string;
  profileName: string;
  profileSource: string;
  /** Human-readable status, e.g. "4h 30m short of 11h 0m minimum". */
  label: string;
}

export interface DailyReportTurnaroundRow {
  personId: string;
  name: string;
  roleLabels: string[];
  /** Normalized `HH:MM` of the latest reported wrap, or ''. */
  reportedWrap: string;
  /** 1 when the reported wrap clock falls on the day after the baseline date. */
  reportedWrapDayOffset: 0 | 1;
  reportedWrapMalformed: boolean;
  nextCall: TurnaroundNextCall | null;
  nextCallMalformed: boolean;
  rest: TurnaroundRest;
  /**
   * Strictest optional minimum rest configured on this person's paid
   * assignments in the report's saved pay snapshot. Undefined when none is set
   * or the pay snapshot has no terms for the person.
   */
  minimumRestMinutes?: number;
  /** Known rest compared with the configured minimum; null otherwise. */
  restCheck: TurnaroundRestCheck | null;
  /** Non-null only when a configured minimum is short (never for unknown). */
  warning: TurnaroundRestCheck | null;
  /** Display-ready grid cells (Person, Reported wrap, Next planned call, Rest, Rest check). */
  cells: {
    person: string;
    reportedWrap: string;
    nextCall: string;
    rest: string;
    restCheck: string;
  };
}

interface ParsedClock {
  normalized: string;
  minutes: number;
}

interface ParsedDate {
  year: number;
  month: number;
  day: number;
  epochDay: number;
  iso: string;
}

interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

interface ReportDayIdentity {
  productionDayId?: string;
  governingRowId: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** Strict clock parse after the shared absolute-time normalizer. */
export function parseTurnaroundClock(raw?: string | null): ParsedClock | null {
  const normalized = normalizeClockInput(raw);
  if (!normalized) return null;
  const [h, m] = normalized.split(':').map(Number);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return { normalized, minutes: h * 60 + m };
}

/** Strict `YYYY-MM-DD` calendar date parsed with UTC fields only. */
function parseTurnaroundDate(raw?: string | null): ParsedDate | null {
  const s = (raw || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) return null;
  return {
    year,
    month,
    day,
    epochDay: Math.floor(date.getTime() / 86400000),
    iso: `${match[1]}-${match[2]}-${match[3]}`,
  };
}

function isoFromEpochDay(epochDay: number): string {
  const date = new Date(epochDay * 86400000);
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function addCalendarDays(isoDate: string, days: number): string | null {
  const parsed = parseTurnaroundDate(isoDate);
  if (!parsed) return null;
  return isoFromEpochDay(parsed.epochDay + days);
}

function addCalendarDaysParsed(parsed: ParsedDate, days: number): ParsedDate | null {
  return parseTurnaroundDate(isoFromEpochDay(parsed.epochDay + days));
}

function wallClockAsUtcMs(year: number, month: number, day: number, hour: number, minute: number, second = 0): number {
  const date = new Date(0);
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(year, month - 1, day);
  return date.getTime() + (((hour * 60 + minute) * 60) + second) * 1000;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getZoneFormatter(timeZone: string): Intl.DateTimeFormat | null {
  const cached = formatterCache.get(timeZone);
  if (cached) return cached;
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, formatter);
    return formatter;
  } catch {
    return null;
  }
}

function isValidTimeZone(timeZone: string): boolean {
  return !!getZoneFormatter(timeZone);
}

/** Production timezone when configured/valid, else the browser timezone. */
export function resolveTurnaroundTimeZone(timeZone?: string | null): string {
  const trimmed = (timeZone || '').trim();
  if (trimmed && isValidTimeZone(trimmed)) return trimmed;
  const browser = getBrowserTimeZone();
  return isValidTimeZone(browser) ? browser : 'UTC';
}

function zonedPartsAt(epochMs: number, formatter: Intl.DateTimeFormat): ZonedParts | null {
  try {
    const parts = formatter.formatToParts(new Date(epochMs));
    let year = NaN;
    let month = NaN;
    let day = NaN;
    let hour = NaN;
    let minute = NaN;
    let second = NaN;
    for (const part of parts) {
      if (part.type === 'year') year = Number(part.value);
      else if (part.type === 'month') month = Number(part.value);
      else if (part.type === 'day') day = Number(part.value);
      else if (part.type === 'hour') hour = Number(part.value);
      else if (part.type === 'minute') minute = Number(part.value);
      else if (part.type === 'second') second = Number(part.value);
    }
    if (![year, month, day, hour, minute, second].every(Number.isFinite)) return null;
    return { year, month, day, hour: hour === 24 ? 0 : hour, minute, second };
  } catch {
    return null;
  }
}

/** Offset of the zone at a UTC instant: local wall clock minus UTC. */
function zoneOffsetMsAt(epochMs: number, formatter: Intl.DateTimeFormat): number | null {
  const parts = zonedPartsAt(epochMs, formatter);
  if (!parts) return null;
  const localAsUtc = wallClockAsUtcMs(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second);
  const utcWholeSecond = Math.floor(epochMs / 1000) * 1000;
  return localAsUtc - utcWholeSecond;
}

/**
 * Convert a local calendar date + HH:MM in an IANA timezone to a UTC instant.
 * Null when the wall clock is nonexistent (spring-forward gap), ambiguous
 * (occurs twice during fall-back), or the zone is unusable. Both ambiguous
 * instants reproduce the same wall time, so a single result is never guessed.
 */
function zonedWallClockToEpochMs(date: ParsedDate, clock: ParsedClock, timeZone: string): number | null {
  const formatter = getZoneFormatter(timeZone);
  if (!formatter) return null;
  const hour = Math.floor(clock.minutes / 60);
  const minute = clock.minutes % 60;
  const wallMs = wallClockAsUtcMs(date.year, date.month, date.day, hour, minute, 0);

  // Collect every zone offset in force around the wall clock (±2 days covers
  // both sides of any DST transition) and keep the instants that round-trip.
  const candidateOffsets = new Set<number>();
  for (const probeDeltaDays of [-2, -1, 0, 1, 2]) {
    const offset = zoneOffsetMsAt(wallMs + probeDeltaDays * 86400000, formatter);
    if (offset == null) return null;
    candidateOffsets.add(offset);
  }
  const matches: number[] = [];
  for (const offset of candidateOffsets) {
    const candidate = wallMs - offset;
    const actual = zonedPartsAt(candidate, formatter);
    if (!actual) return null;
    if (
      actual.year === date.year
      && actual.month === date.month
      && actual.day === date.day
      && actual.hour === hour
      && actual.minute === minute
      && actual.second === 0
    ) matches.push(candidate);
  }
  const uniqueMatches = [...new Set(matches)].sort((a, b) => a - b);
  if (uniqueMatches.length !== 1) return null;
  return uniqueMatches[0];
}

/**
 * Rest minutes between two calendar date+HH:MM wall-clock values in the
 * production timezone (or the browser timezone when omitted). Uses real
 * timezone offsets, so DST spring-forward/fall-back transitions count as
 * elapsed time rather than nominal 24h days. Null on malformed input, a
 * nonexistent local time, or when the next call precedes the wrap.
 */
export function turnaroundRestMinutes(
  wrapDate: string,
  wrapClock: string,
  nextDate: string,
  nextClock: string,
  timeZone?: string | null,
): number | null {
  const wrapDay = parseTurnaroundDate(wrapDate);
  const wrapTime = parseTurnaroundClock(wrapClock);
  const nextDay = parseTurnaroundDate(nextDate);
  const nextTime = parseTurnaroundClock(nextClock);
  if (!wrapDay || !wrapTime || !nextDay || !nextTime) return null;
  const zone = resolveTurnaroundTimeZone(timeZone);
  const wrapMs = zonedWallClockToEpochMs(wrapDay, wrapTime, zone);
  const nextMs = zonedWallClockToEpochMs(nextDay, nextTime, zone);
  if (wrapMs == null || nextMs == null) return null;
  const minutes = (nextMs - wrapMs) / 60000;
  if (!Number.isFinite(minutes) || minutes < 0) return null;
  return Math.round(minutes);
}

/** Neutral elapsed-rest label: always `Xh Ym`. */
export function formatTurnaroundRest(minutes: number): string {
  const safe = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return `${hours}h ${mins}m`;
}

/** Defensive read of the optional saved-profile minimum (positive integer). */
function validMinimumRest(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value
    : undefined;
}

/** Compare known rest with an optional configured minimum. */
function buildRestCheck(
  rest: TurnaroundRest,
  minimum: { minutes: number; profileId: string; profileName: string; profileSource: string } | null,
): TurnaroundRestCheck | null {
  if (!minimum || rest.status !== 'known') return null;
  const short = rest.minutes < minimum.minutes;
  const shortfallMinutes = short ? minimum.minutes - rest.minutes : 0;
  const label = short
    ? `${formatTurnaroundRest(shortfallMinutes)} short of ${formatTurnaroundRest(minimum.minutes)} minimum`
    : `Meets ${formatTurnaroundRest(minimum.minutes)} minimum`;
  return {
    minimumMinutes: minimum.minutes,
    shortfallMinutes,
    short,
    profileId: minimum.profileId,
    profileName: minimum.profileName,
    profileSource: minimum.profileSource,
    label,
  };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatCalendarDateUtc(isoDate: string): string {
  const parsed = parseTurnaroundDate(isoDate);
  if (!parsed) return isoDate;
  const date = new Date(parsed.epochDay * 86400000);
  return `${WEEKDAYS[date.getUTCDay()]}, ${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
}

export function formatTurnaroundNextCall(nextCall: TurnaroundNextCall): string {
  const bits: string[] = [];
  if (nextCall.dayLabel) bits.push(nextCall.dayLabel);
  bits.push(formatCalendarDateUtc(nextCall.date));
  bits.push(nextCall.time);
  return bits.join(' · ');
}

function reportDayIdentity(report: DailyReport): ReportDayIdentity {
  return {
    productionDayId: productionDayIdOfMeta(report.source),
    governingRowId: typeof report.source?.governingRowId === 'string' ? report.source.governingRowId.trim() : '',
  };
}

/** True when this live day IS the report's own captured day, using canonical
 *  durable identity first and the governing daybreak row as fallback. This
 *  prevents a moved/swapped own day from becoming a false "next call". */
function isReportOwnDay(day: TurnaroundDayLike, identity: ReportDayIdentity): boolean {
  const reportDurable = identity.productionDayId;
  const dayDurable = productionDayIdOfMeta(day.meta)
    ?? productionDayIdOfMeta(day.daybreakRow?.daybreakMeta);
  if (reportDurable) return dayDurable === reportDurable;
  // Row-id fallback is legacy-only; a reused governing row id on another day
  // must never hide that day from rest calculation.
  const dayGov = typeof day.daybreakRow?.id === 'string' ? day.daybreakRow.id.trim() : '';
  if (identity.governingRowId && dayGov && identity.governingRowId === dayGov) return true;
  return false;
}

interface NextCallResult {
  nextCall: TurnaroundNextCall | null;
  malformed: boolean;
}

function findNextPlannedCall(
  personId: string,
  baselineEpochDay: number,
  days: readonly TurnaroundDayLike[],
  timeZone: string,
  identity: ReportDayIdentity,
): NextCallResult {
  let best: { epoch: number; nextCall: TurnaroundNextCall } | null = null;
  let malformed = false;
  for (const day of days) {
    if (!day) continue;
    // The report's own day is never a "later" day, even if its date changed.
    if (isReportOwnDay(day, identity)) continue;
    const crew = Array.isArray(day.crew) ? day.crew : [];
    const rawDate = typeof day.date === 'string' ? day.date.trim() : '';
    const parsedDay = rawDate ? parseTurnaroundDate(rawDate) : null;
    if (!parsedDay) {
      // Blank/undated or malformed day that still names this person cannot be
      // compared safely — surface malformed rather than a false no-next-call.
      if (crew.some(entry => entry?.person?.id === personId && !entry?.noCall)) malformed = true;
      continue;
    }
    if (parsedDay.epochDay <= baselineEpochDay) continue;
    for (const entry of crew) {
      if (!entry || entry.person?.id !== personId) continue;
      if (entry.noCall) continue;
      const call = parseTurnaroundClock(entry.resolvedCall);
      if (!call) {
        malformed = true;
        continue;
      }
      const epoch = zonedWallClockToEpochMs(parsedDay, call, timeZone);
      if (epoch == null) {
        malformed = true;
        continue;
      }
      if (!best || epoch < best.epoch) {
        best = {
          epoch,
          nextCall: {
            date: parsedDay.iso,
            time: call.normalized,
            dayLabel: (typeof day.label === 'string' ? day.label : '').trim(),
            chronoDay: typeof day.chronoDay === 'number' ? day.chronoDay : 0,
          },
        };
      }
    }
  }
  if (malformed) return { nextCall: null, malformed: true };
  return { nextCall: best?.nextCall ?? null, malformed: false };
}

/**
 * Project one row per person on the report's captured baseline, including
 * retained removed-crew rows reconstructed from prior revisions. Duplicate
 * baseline roles for the same person are collapsed into one row: the latest
 * reported finish is used and the earliest later planned call wins across all
 * of that person's roles and later days. The report's own live day is excluded
 * by canonical day identity, and rest math uses the production timezone.
 */
export function projectDailyReportTurnaround(
  report: DailyReport | null | undefined,
  days: readonly TurnaroundDayLike[] | null | undefined,
  timezone?: string | null,
): DailyReportTurnaroundRow[] {
  if (!report || !report.baseline) return [];
  const baselineDate = parseTurnaroundDate(report.baseline.date);
  const activeCrew = Array.isArray(report.baseline.crew) ? report.baseline.crew : [];
  const retainedCrew = removedReportCrew(report) || [];
  const crewRows = [...activeCrew, ...retainedCrew];
  const dayList = Array.isArray(days) ? days : [];
  const timeZone = resolveTurnaroundTimeZone(timezone);
  const identity = reportDayIdentity(report);

  // Optional minimum rest comes only from the report's saved pay snapshot
  // (never today's live pay settings). Covered duplicate roles are not paid
  // assignments; retained removed crew are not in the current pay rows.
  const payRowsBySlot = new Map<string, {
    profileId: string;
    profileName: string;
    profileSource: string;
    minimumMinutes: number;
  }>();
  if (report.pay) {
    for (const payRow of resolveReportPay(report)) {
      if (payRow.covered || !payRow.key.startsWith('crew:')) continue;
      const minimumMinutes = validMinimumRest(payRow.profile?.minimumRestMinutes);
      if (minimumMinutes === undefined) continue;
      const slotId = payRow.key.slice('crew:'.length);
      if (!slotId) continue;
      payRowsBySlot.set(slotId, {
        profileId: payRow.profile.id,
        profileName: payRow.profile.name,
        profileSource: payRow.profileSource,
        minimumMinutes,
      });
    }
  }

  const groups = new Map<string, {
    personId: string;
    name: string;
    roleLabels: string[];
    rows: DailyReportBaselineCrew[];
  }>();
  const order: string[] = [];
  crewRows.forEach((crew, index) => {
    if (!crew) return;
    const personId = (crew.personId || '').trim();
    const groupKey = personId || `slot:${crew.slotId || index}`;
    let group = groups.get(groupKey);
    if (!group) {
      group = { personId, name: '', roleLabels: [], rows: [] };
      groups.set(groupKey, group);
      order.push(groupKey);
    }
    if (!group.name && crew.name) group.name = String(crew.name);
    const roleLabel = (crew.roleLabel || crew.roleKey || '').trim();
    if (roleLabel && !group.roleLabels.includes(roleLabel)) group.roleLabels.push(roleLabel);
    group.rows.push(crew);
  });

  return order.map(key => {
    const group = groups.get(key)!;

    let wrapMalformed = false;
    let wrapAnchorMalformed = false;
    let hasWrap = false;
    let bestWrap: {
      normalized: string;
      offset: 0 | 1;
      offsetKnown: boolean;
      sortKey: number;
    } | null = null;

    for (const crew of group.rows) {
      const resolved = resolveDailyReportCrew(report, crew);
      const rawWrap = (resolved?.wrapTime || '').trim();
      if (!rawWrap) continue;
      const wrapClock = parseTurnaroundClock(rawWrap);
      if (!wrapClock) {
        wrapMalformed = true;
        continue;
      }
      const callClock = parseTurnaroundClock(resolved?.callTime);
      let offset: 0 | 1 = 0;
      let offsetKnown = false;
      if (callClock) {
        offset = wrapClock.minutes < callClock.minutes ? 1 : 0;
        offsetKnown = true;
      } else {
        // Never guess the day of an after-midnight wrap without a call anchor.
        wrapAnchorMalformed = true;
      }
      hasWrap = true;
      let sortKey: number;
      if (baselineDate && offsetKnown) {
        const wrapDate = addCalendarDaysParsed(baselineDate, offset);
        const wrapMs = wrapDate ? zonedWallClockToEpochMs(wrapDate, wrapClock, timeZone) : null;
        if (wrapMs == null) {
          wrapMalformed = true;
          continue;
        }
        sortKey = wrapMs / 60000;
      } else {
        sortKey = (baselineDate ? baselineDate.epochDay * 1440 : 0) + offset * 1440 + wrapClock.minutes;
      }
      if (!bestWrap || sortKey > bestWrap.sortKey) {
        bestWrap = { normalized: wrapClock.normalized, offset, offsetKnown, sortKey };
      }
    }

    let nextCall: TurnaroundNextCall | null = null;
    let nextCallMalformed = false;
    if (!group.personId) {
      nextCallMalformed = true;
    } else if (!baselineDate) {
      nextCallMalformed = true;
    } else {
      const found = findNextPlannedCall(group.personId, baselineDate.epochDay, dayList, timeZone, identity);
      nextCall = found.nextCall;
      nextCallMalformed = found.malformed;
    }

    let rest: TurnaroundRest;
    if (!baselineDate || wrapMalformed || wrapAnchorMalformed || nextCallMalformed) {
      rest = { status: 'unknown', reason: 'malformed', label: 'Unknown' };
    } else if (!hasWrap || !bestWrap) {
      rest = { status: 'not-reported', label: 'Not reported' };
    } else if (!nextCall) {
      rest = { status: 'unknown', reason: 'no-next-call', label: 'Unknown' };
    } else {
      const wrapDate = addCalendarDays(report.baseline.date, bestWrap.offset);
      const minutes = wrapDate
        ? turnaroundRestMinutes(wrapDate, bestWrap.normalized, nextCall.date, nextCall.time, timeZone)
        : null;
      rest = minutes == null
        ? { status: 'unknown', reason: 'malformed', label: 'Unknown' }
        : { status: 'known', minutes, label: formatTurnaroundRest(minutes) };
    }

    // Across multiple roles one person must satisfy the strictest configured
    // minimum among their paid assignments in the saved pay snapshot.
    let configuredMinimum: {
      minutes: number;
      profileId: string;
      profileName: string;
      profileSource: string;
    } | null = null;
    for (const crew of group.rows) {
      const payTerm = payRowsBySlot.get(crew.slotId);
      if (!payTerm) continue;
      if (!configuredMinimum || payTerm.minimumMinutes > configuredMinimum.minutes) {
        configuredMinimum = {
          minutes: payTerm.minimumMinutes,
          profileId: payTerm.profileId,
          profileName: payTerm.profileName,
          profileSource: payTerm.profileSource,
        };
      }
    }
    const minimumRestMinutes = configuredMinimum?.minutes;
    const restCheck = buildRestCheck(rest, configuredMinimum);
    const warning = restCheck?.short ? restCheck : null;

    const reportedWrap = bestWrap?.normalized || '';
    const reportedWrapDayOffset: 0 | 1 = bestWrap?.offset || 0;
    const offsetKnown = !!bestWrap?.offsetKnown;
    const personName = group.name || group.personId || 'Unnamed';
    const reportedWrapCell = wrapMalformed
      ? 'Unknown'
      : reportedWrap
        ? `${reportedWrap}${offsetKnown && reportedWrapDayOffset === 1 ? ' +1 day' : ''}`
        : 'Not reported';
    const nextCallCell = nextCall
      ? formatTurnaroundNextCall(nextCall)
      : nextCallMalformed
        ? 'Unknown'
        : 'No later call';
    // Unknown rest — including no later call — is never a warning.
    const restCheckCell = restCheck
      ? restCheck.label
      : minimumRestMinutes !== undefined
        ? (rest.status === 'not-reported' ? 'Not reported' : 'Unknown')
        : '';

    const row: DailyReportTurnaroundRow = {
      personId: group.personId,
      name: personName,
      roleLabels: group.roleLabels,
      reportedWrap,
      reportedWrapDayOffset,
      reportedWrapMalformed: wrapMalformed,
      nextCall,
      nextCallMalformed,
      rest,
      restCheck,
      warning,
      cells: {
        person: personName,
        reportedWrap: reportedWrapCell,
        nextCall: nextCallCell,
        rest: rest.label,
        restCheck: restCheckCell,
      },
    };
    if (minimumRestMinutes !== undefined) row.minimumRestMinutes = minimumRestMinutes;
    return row;
  });
}
