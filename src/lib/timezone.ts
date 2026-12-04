export const BERLIN_TIMEZONE = 'Europe/Berlin';

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Returns today's date in Europe/Berlin as YYYY-MM-DD without UTC off-by-one bugs.
 */
export function getBerlinTodayDate(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: BERLIN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(now);
}

/**
 * Validates that a string is a real YYYY-MM-DD calendar date.
 */
export function isValidDateStr(dateStr: string): boolean {
  const match = DATE_RE.exec(dateStr);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function isValidTimeStr(timeStr: string): boolean {
  return TIME_RE.test(timeStr);
}

/**
 * Formats a YYYY-MM-DD date string to German DD.MM.YYYY without timezone conversion.
 */
export function formatGermanDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const match = DATE_RE.exec(dateStr);
  if (!match) return dateStr;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

/**
 * Formats a YYYY-MM-DD date string with weekday, e.g. "Friday, 04.12.2026".
 */
export function formatBerlinHeaderDate(dateStr: string): string {
  const match = DATE_RE.exec(dateStr);
  if (!match) return dateStr;
  const probe = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
  );
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'long',
  }).format(probe);
  return `${weekday}, ${match[3]}.${match[2]}.${match[1]}`;
}

/**
 * Formats an ISO timestamp in Europe/Berlin as "DD.MM.YYYY, HH:mm" (24-hour).
 */
export function formatBerlinDateTime(isoStr: string | null | undefined): string {
  if (!isoStr) return '—';
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('de-DE', {
    timeZone: BERLIN_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('day')}.${get('month')}.${get('year')}, ${get('hour')}:${get('minute')}`;
}

/**
 * Formats an ISO timestamp in Europe/Berlin as "HH:mm" (24-hour).
 */
export function formatBerlinTime(isoStr: string | null | undefined): string {
  if (!isoStr) return '—';
  const date = new Date(isoStr);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('de-DE', {
    timeZone: BERLIN_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

/**
 * Adds N calendar days to a YYYY-MM-DD date string using UTC noon to avoid DST issues.
 */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const match = DATE_RE.exec(dateStr);
  if (!match) throw new Error(`Invalid date string: ${dateStr}`);
  const d = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
  );
  d.setUTCDate(d.getUTCDate() + days);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Computes whole calendar day difference (toDateStr - fromDateStr).
 */
export function daysBetween(fromDateStr: string, toDateStr: string): number {
  const a = DATE_RE.exec(fromDateStr);
  const b = DATE_RE.exec(toDateStr);
  if (!a || !b) return 0;
  const msA = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]), 12, 0, 0);
  const msB = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]), 12, 0, 0);
  return Math.round((msB - msA) / 86_400_000);
}
