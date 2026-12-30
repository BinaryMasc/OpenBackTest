import { format } from 'date-fns';

/** Candle time in the browser's timezone, which is also the one the charts use. */
export function formatCandleTime(seconds: number | undefined): string {
  return seconds === undefined ? '' : format(seconds * 1000, 'yyyy-MM-dd HH:mm');
}

/** The browser's UTC offset at a given moment, e.g. "UTC+10" or "UTC-3:30". It changes with daylight saving. */
export function getUtcOffsetLabel(seconds: number): string {
  const offset = -new Date(seconds * 1000).getTimezoneOffset();
  if (offset === 0) return 'UTC';
  const minutes = Math.abs(offset) % 60;
  return `UTC${offset < 0 ? '-' : '+'}${Math.floor(Math.abs(offset) / 60)}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''}`;
}

/** Name of the browser's timezone, e.g. "Australia/Brisbane". */
export const LOCAL_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
