/** Deterministic date and time resolution for Violet (no locale guessing). */

export type DateOption = { date: string; label: string };
export type DateResolution =
  | { kind: 'resolved'; date: string }
  | { kind: 'ambiguous'; options: DateOption[] }
  | { kind: 'invalid'; message: string }
  | { kind: 'missing' };

export type TimeResolution =
  | { kind: 'resolved'; time: string }
  | { kind: 'ambiguous'; options: { time: string; label: string }[] }
  | { kind: 'invalid'; message: string };

const WEEKDAYS: { name: string; day: number }[] = [
  { name: 'sunday', day: 0 }, { name: 'sun', day: 0 },
  { name: 'monday', day: 1 }, { name: 'mon', day: 1 },
  { name: 'tuesday', day: 2 }, { name: 'tue', day: 2 }, { name: 'tues', day: 2 },
  { name: 'wednesday', day: 3 }, { name: 'wed', day: 3 },
  { name: 'thursday', day: 4 }, { name: 'thu', day: 4 }, { name: 'thur', day: 4 }, { name: 'thurs', day: 4 },
  { name: 'friday', day: 5 }, { name: 'fri', day: 5 },
  { name: 'saturday', day: 6 }, { name: 'sat', day: 6 },
];

function pad2(n: number): string { return String(n).padStart(2, '0'); }

/** Local calendar date key (YYYY-MM-DD), never UTC-sliced. */
export function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function dateFromKey(key: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date;
}

export function addDaysToKey(key: string, days: number): string {
  const date = dateFromKey(key);
  if (!date) return key;
  date.setDate(date.getDate() + days);
  return localDateKey(date);
}

export function formatDateKey(key: string): string {
  const date = dateFromKey(key);
  if (!date) return key;
  return date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

export function formatDateShortKey(key: string): string {
  const date = dateFromKey(key);
  if (!date) return key;
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function cleanDatePhrase(raw: string): string {
  return raw.trim().replace(/\?+$/, '').replace(/[’]s$/i, "'s").replace(/'s$/i, '')
    .replace(/^on\s+/i, '').replace(/^the\s+/i, '').trim();
}

/** Resolve a date phrase against the supplied local clock. */
export function resolveDate(raw: string, now: Date): DateResolution {
  const phrase = cleanDatePhrase(raw).toLowerCase();
  if (!phrase) return { kind: 'missing' };
  const today = localDateKey(now);
  if (phrase === 'today' || phrase === 'tonight') return { kind: 'resolved', date: today };
  if (phrase === 'tomorrow' || phrase === 'tomorow') return { kind: 'resolved', date: addDaysToKey(today, 1) };
  if (phrase === 'yesterday') return { kind: 'resolved', date: addDaysToKey(today, -1) };
  if (/^(?:the\s+)?day\s+after\s+tomorrow$/.test(phrase)) return { kind: 'resolved', date: addDaysToKey(today, 2) };
  if (/^(?:the\s+)?day\s+before\s+yesterday$/.test(phrase)) return { kind: 'resolved', date: addDaysToKey(today, -2) };

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(phrase);
  if (iso) return dateFromKey(phrase) ? { kind: 'resolved', date: phrase } : { kind: 'invalid', message: 'That date does not exist.' };

  const relativeWeekday = /^(next|last|this)\s+([a-z]+)$/.exec(phrase);
  if (relativeWeekday) {
    const weekday = WEEKDAYS.find(w => w.name === relativeWeekday[2]);
    if (weekday) {
      const current = now.getDay();
      const forward = (weekday.day - current + 7) % 7;
      if (relativeWeekday[1] === 'this') return { kind: 'resolved', date: addDaysToKey(today, forward) };
      if (relativeWeekday[1] === 'next') return { kind: 'resolved', date: addDaysToKey(today, forward === 0 ? 7 : forward) };
      const backward = (current - weekday.day + 7) % 7 || 7;
      return { kind: 'resolved', date: addDaysToKey(today, -backward) };
    }
  }

  const weekday = WEEKDAYS.find(w => w.name === phrase);
  if (weekday) {
    const current = now.getDay();
    const delta = (weekday.day - current + 7) % 7;
    return { kind: 'resolved', date: addDaysToKey(today, delta) };
  }

  // Numeric day/month dates are ambiguous when both readings are valid.
  const numeric = /^(\d{1,2})[\/\-](\d{1,2})$/.exec(phrase);
  if (numeric) {
    const a = Number(numeric[1]), b = Number(numeric[2]);
    const year = now.getFullYear();
    const valid = (m: number, d: number) => {
      const dt = new Date(year, m - 1, d);
      return dt.getFullYear() === year && dt.getMonth() === m - 1 && dt.getDate() === d;
    };
    const options: DateOption[] = [];
    const add = (m: number, d: number) => {
      if (!valid(m, d)) return;
      const key = `${year}-${pad2(m)}-${pad2(d)}`;
      if (!options.some(o => o.date === key)) options.push({ date: key, label: formatDateKey(key) });
    };
    if (a > 12 && b <= 12) add(b, a);
    else if (b > 12 && a <= 12) add(a, b);
    else { add(b, a); add(a, b); }
    if (options.length === 0) return { kind: 'invalid', message: 'That date does not exist.' };
    if (options.length === 1) return { kind: 'resolved', date: options[0].date };
    return { kind: 'ambiguous', options };
  }

  return { kind: 'invalid', message: `I do not recognise “${raw.trim()}” as a date. Try “tomorrow” or 2026-12-21.` };
}

function timeLabel(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${pad2(m)} ${suffix}`;
}

/** Resolve a clock time. A bare “7” asks 07:00 or 19:00 rather than guessing. */
export function resolveTime(raw: string): TimeResolution {
  let text = raw.trim().replace(/\?+$/, '').replace(/^at\s+/i, '').replace(/\s+/g, ' ').toLowerCase();
  if (!text) return { kind: 'invalid', message: 'Which time? Try 07:30 or 7:30 PM.' };
  if (text === 'noon' || text === 'midday') return { kind: 'resolved', time: '12:00' };
  if (text === 'midnight') return { kind: 'resolved', time: '00:00' };
  const partOfDay = /^(\d{1,2})(?::(\d{2}))?(?:\s*o'?clock)?\s+in\s+the\s+(morning|afternoon|evening)$/.exec(text)
    ?? /^(\d{1,2})(?::(\d{2}))?(?:\s*o'?clock)?\s+at\s+night$/.exec(text);
  if (partOfDay) {
    const rawHour = Number(partOfDay[1]);
    const minute = Number(partOfDay[2] ?? 0);
    if (rawHour < 1 || rawHour > 12 || minute > 59) return { kind: 'invalid', message: 'Give a time such as 7:30 AM or 19:30.' };
    const period = partOfDay[3] || 'night';
    const morning = period === 'morning';
    const noon = period === 'afternoon';
    // 12 at night / 12 in the evening is midnight (00:00); 12 in the afternoon is noon.
    const h = morning || (!noon && rawHour === 12)
      ? (rawHour === 12 ? 0 : rawHour)
      : (rawHour === 12 ? 12 : rawHour + 12);
    return { kind: 'resolved', time: `${pad2(h)}:${pad2(minute)}` };
  }
  const halfQuarter = /^(half|quarter)\s+(past|to)\s+(\d{1,2})(?:\s*(am|pm|a\.m\.|p\.m\.))?$/.exec(text);
  if (halfQuarter) {
    const rawHour = Number(halfQuarter[3]);
    if (rawHour < 1 || rawHour > 12) return { kind: 'invalid', message: 'Give an hour from 1 to 12 for half/quarter past or to.' };
    const offset = halfQuarter[1] === 'half' ? 30 : 15;
    const isTo = halfQuarter[2] === 'to';
    const fromBase = (baseHour: number): { time: string; minutes: number } => {
      let minutes = baseHour * 60 + (isTo ? -offset : offset);
      minutes = ((minutes % 1440) + 1440) % 1440;
      return { time: `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`, minutes };
    };
    const mer = halfQuarter[4]?.replace(/\./g, '');
    if (mer) {
      const rawBase = mer === 'am' ? (rawHour === 12 ? 0 : rawHour) : (rawHour === 12 ? 12 : rawHour + 12);
      return { kind: 'resolved', time: fromBase(rawBase).time };
    }
    // Any 12-hour half/quarter expression without AM/PM asks (including 12).
    const amBase = rawHour === 12 ? 0 : rawHour;
    const pmBase = rawHour === 12 ? 12 : rawHour + 12;
    const am = fromBase(amBase);
    const pm = fromBase(pmBase);
    return {
      kind: 'ambiguous',
      options: [
        { time: am.time, label: timeLabel(am.time) },
        { time: pm.time, label: timeLabel(pm.time) },
      ],
    };
  }
  text = text.replace(/\s*o'?clock$/, '');
  const match = /^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/.exec(text);
  if (!match) return { kind: 'invalid', message: 'I can read times like 07:30, 7:30 PM or 19:30.' };
  const rawHour = Number(match[1]);
  const minute = match[2] === undefined ? 0 : Number(match[2]);
  if (minute > 59) return { kind: 'invalid', message: 'Minutes must be between 00 and 59.' };
  const mer = match[3]?.replace(/\./g, '');
  if (mer) {
    if (rawHour < 1 || rawHour > 12) return { kind: 'invalid', message: 'A 12-hour time needs an hour from 1 to 12.' };
    const h = mer === 'am' ? (rawHour === 12 ? 0 : rawHour) : (rawHour === 12 ? 12 : rawHour + 12);
    return { kind: 'resolved', time: `${pad2(h)}:${pad2(minute)}` };
  }
  if (rawHour > 23) return { kind: 'invalid', message: 'Hours must be between 0 and 23.' };
  const zeroPadded = /^0\d/.test(match[1]);
  if (rawHour >= 1 && rawHour <= 11 && !zeroPadded) {
    const am = `${pad2(rawHour)}:${pad2(minute)}`;
    const pm = `${pad2(rawHour + 12)}:${pad2(minute)}`;
    return {
      kind: 'ambiguous',
      options: [
        { time: am, label: timeLabel(am) },
        { time: pm, label: timeLabel(pm) },
      ],
    };
  }
  if (rawHour === 12) {
    // With minutes, 12:MM is explicit 24-hour noon (and a choice value such
    // as “12:00” must resolve without looping). Bare “12” still asks.
    if (match[2] !== undefined) return { kind: 'resolved', time: `12:${pad2(minute)}` };
    const noon = `12:${pad2(minute)}`;
    const midnight = `00:${pad2(minute)}`;
    return {
      kind: 'ambiguous',
      options: [
        { time: noon, label: timeLabel(noon) },
        { time: midnight, label: timeLabel(midnight) },
      ],
    };
  }
  return { kind: 'resolved', time: `${pad2(rawHour)}:${pad2(minute)}` };
}

/** Return the first date-like phrase in a fragment (or the entire fragment). */
export function dateFragment(raw: string): string {
  return cleanDatePhrase(raw);
}
