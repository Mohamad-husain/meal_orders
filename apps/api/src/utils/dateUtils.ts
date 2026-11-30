export const JERUSALEM_TIMEZONE = 'Asia/Jerusalem';

/**
 * Returns today's date in YYYY-MM-DD in Asia/Jerusalem timezone.
 */
export function getJerusalemTodayDateString(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: JERUSALEM_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());
}

/**
 * Checks if a given YYYY-MM-DD string is before today in Asia/Jerusalem.
 */
export function isDateInPast(dateStr: string): boolean {
  const todayStr = getJerusalemTodayDateString();
  return dateStr < todayStr;
}

/**
 * Validates YYYY-MM-DD format and valid calendar date.
 */
export function isValidDateString(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const [year, month, day] = dateStr.split('-').map(Number);
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Computes difference in calendar days between two YYYY-MM-DD dates (d2 - d1).
 */
export function getDaysDiff(d1: string, d2: string): number {
  const date1 = new Date(`${d1}T00:00:00Z`);
  const date2 = new Date(`${d2}T00:00:00Z`);
  return Math.round((date2.getTime() - date1.getTime()) / (1000 * 60 * 60 * 24));
}
