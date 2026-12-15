/**
 * Pure time helpers (no React/DOM/UI imports) shared by the UI and the room
 * Durable Object worker module graph. `utils.ts` re-exports every function here
 * so existing importers keep working unchanged.
 */

// Convert "1h 30m", "45m", "0d" to total minutes
export function parseDuration(duration: string): number {
  if (!duration) return 0;
  const str = duration.toLowerCase().trim();
  if (str === '0d' || str === '0') return 0;
  
  let totalMinutes = 0;
  const hoursMatch = str.match(/(\d+)\s*h/);
  if (hoursMatch) totalMinutes += parseInt(hoursMatch[1], 10) * 60;
  
  const minsMatch = str.match(/(\d+)\s*m/);
  if (minsMatch) totalMinutes += parseInt(minsMatch[1], 10);
  
  // If hours given but no explicit "m", treat trailing number as minutes (e.g. "1h25")
  if (hoursMatch && !minsMatch) {
    const afterH = str.slice(hoursMatch.index! + hoursMatch[0].length).trim();
    const trailingNum = afterH.match(/^(\d+)/);
    if (trailingNum) totalMinutes += parseInt(trailingNum[1], 10);
  }
  
  if (!hoursMatch && !minsMatch) {
    // maybe it's just a number like "45"
    const parsed = parseInt(str, 10);
    if (!Number.isNaN(parsed)) return parsed;
  }
  
  return totalMinutes;
}

export function formatDuration(minutes: number): string {
  if (minutes === 0) return '0m';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

// Time from "12:00" string
export function parseTime(timeStr: string): { hour: number; minute: number } {
  const [h, m] = (timeStr || '00:00').split(':');
  return {
    hour: parseInt(h || '0', 10),
    minute: parseInt(m || '0', 10)
  };
}

export function addMinutesToTime(timeStr: string, minutesToAdd: number): string {
  const { hour, minute } = parseTime(timeStr);
  // Work in total minutes so NEGATIVE offsets borrow correctly (the old
  // hour/minute split left a negative minute remainder → "04:-15").
  let total = hour * 60 + minute + minutesToAdd;
  total = ((total % 1440) + 1440) % 1440; // positive modulo, wraps at midnight
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Normalizes an absolute time expression to 24h "HH:MM", or null when the
 * input is not an absolute time (relative offsets, blank). Accepts:
 *   "7:30", "07:30", "7.30", "730", "0730", "7", "7:30am", "7:30 pm",
 *   "7a", "7p". Hours 0–23 (am/pm maps 12a→00, 12p→12).
 * The one canonical normalizer — used by TimeField and the call-times helper.
 */
export function normalizeTime(raw: string): string | null {
  const s = (raw || '').trim().toLowerCase();
  if (!s) return null;
  if (s.startsWith('-') || s.startsWith('+')) return null;

  const m = s.match(/^(\d{1,2})(?:[:.]?(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!m) return null;
  let hour = parseInt(m[1], 10);
  const minute = m[2] !== undefined ? parseInt(m[2], 10) : 0;
  if (Number.isNaN(hour) || minute > 59) return null;
  const mer = m[3];
  if (mer) {
    if (hour < 1 || hour > 12) return null;
    if (mer.startsWith('p') && hour !== 12) hour += 12;
    if (mer.startsWith('a') && hour === 12) hour = 0;
  } else if (hour > 23) {
    return null;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}
