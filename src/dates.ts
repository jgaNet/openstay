import { clockNow } from './clock';
/** The length of a day in milliseconds. */
export const DAY_MS = 86_400_000;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The UTC midnight of a real `YYYY-MM-DD` date, or `undefined` when the text is not one. */
export function dayOf(text: string): number | undefined {
  if (!DATE.test(text)) {
    return undefined;
  }
  const [year, month, day] = text.split('-').map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? time : undefined;
}

/** The `YYYY-MM-DD` text of the UTC midnight `time`. */
export function dateText(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** The nights from `from` up to, not including, `to`. Both must be real dates already checked by `dayOf`. */
export function nightsBetween(from: string, to: string): number {
  return ((dayOf(to) ?? NaN) - (dayOf(from) ?? NaN)) / DAY_MS;
}

/** The number of whole UTC days from today to the UTC midnight `time`: 0 for today, negative for a day already past. */
export function daysFromToday(time: number, now: number = clockNow()): number {
  const today = Math.floor(now / DAY_MS) * DAY_MS;
  return (time - today) / DAY_MS;
}
