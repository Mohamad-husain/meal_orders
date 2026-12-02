import { ENV } from '../config/env.js';

export interface TimezoneRange {
  startDate: Date;
  endDate: Date;
  isSingleDay: boolean;
  timezone: string;
}

export function getDateStringInTimezone(date: Date, timezone: string): string {
  // Returns YYYY-MM-DD
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  });
  return formatter.format(date);
}

export function parseDateInTimezone(dateStr: string, timezone: string, hour = 0): Date {
  // dateStr is 'YYYY-MM-DD'
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);

  // Approximate UTC date then compute exact offset
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, 0, 0));
  
  // Use Intl.DateTimeFormat to find local parts in target timezone
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hour12: false
  });

  const parts = formatter.formatToParts(utcGuess);
  const findPart = (type: string) => {
    const p = parts.find(x => x.type === type);
    return p ? parseInt(p.value, 10) : 0;
  };

  const localYear = findPart('year');
  const localMonth = findPart('month');
  const localDay = findPart('day');
  const localHour = findPart('hour') % 24;
  const localMin = findPart('minute');

  const localTimeInMillis = Date.UTC(localYear, localMonth - 1, localDay, localHour, localMin, 0);
  const targetTimeInMillis = Date.UTC(year, month - 1, day, hour, 0, 0);
  const offsetDiff = targetTimeInMillis - localTimeInMillis;

  return new Date(utcGuess.getTime() + offsetDiff);
}

export function calculateDateRange(
  period: string = 'today',
  customStart?: string,
  customEnd?: string,
  timezone: string = ENV.APP_TIMEZONE
): TimezoneRange {
  const now = new Date();
  const todayStr = getDateStringInTimezone(now, timezone);

  if (period === 'today') {
    const startDate = parseDateInTimezone(todayStr, timezone, 0);
    // Exclusive upper bound is start of next day
    const nextDay = new Date(startDate.getTime() + 24 * 60 * 60 * 1000 + 4 * 60 * 60 * 1000);
    const nextDayStr = getDateStringInTimezone(nextDay, timezone);
    const endDate = parseDateInTimezone(nextDayStr, timezone, 0);

    return {
      startDate,
      endDate,
      isSingleDay: true,
      timezone
    };
  }

  if (period === 'last7days') {
    // 7 full days ending at end of today (start of tomorrow)
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowStr = getDateStringInTimezone(tomorrow, timezone);
    const endDate = parseDateInTimezone(tomorrowStr, timezone, 0);

    const sevenDaysAgo = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
    const startStr = getDateStringInTimezone(sevenDaysAgo, timezone);
    const startDate = parseDateInTimezone(startStr, timezone, 0);

    return {
      startDate,
      endDate,
      isSingleDay: false,
      timezone
    };
  }

  if (period === 'last30days') {
    const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tomorrowStr = getDateStringInTimezone(tomorrow, timezone);
    const endDate = parseDateInTimezone(tomorrowStr, timezone, 0);

    const thirtyDaysAgo = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
    const startStr = getDateStringInTimezone(thirtyDaysAgo, timezone);
    const startDate = parseDateInTimezone(startStr, timezone, 0);

    return {
      startDate,
      endDate,
      isSingleDay: false,
      timezone
    };
  }

  // Custom range
  if (customStart && customEnd) {
    const startDate = parseDateInTimezone(customStart, timezone, 0);
    const endBase = parseDateInTimezone(customEnd, timezone, 0);
    // Add 1 day to make customEnd inclusive (so endDate is exclusive start of next day)
    const nextDay = new Date(endBase.getTime() + 28 * 60 * 60 * 1000);
    const nextDayStr = getDateStringInTimezone(nextDay, timezone);
    const endDate = parseDateInTimezone(nextDayStr, timezone, 0);

    const isSingleDay = customStart === customEnd;

    return {
      startDate,
      endDate,
      isSingleDay,
      timezone
    };
  }

  // Default fallback to today
  return calculateDateRange('today', undefined, undefined, timezone);
}
