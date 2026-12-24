/**
 * Calendar dates as text (`YYYY-MM-DD`), counted in UTC: days, not instants; no clock is read. What a calendar of nights counts
 * with (the assistant's availability calendar).
 */
import { daysBetween, plusDays } from '@web/lib/dates';

export { plusDays as addDays };

/** The day's midnight, in UTC. */
export const at = (date: string): Date => new Date(`${date}T00:00:00Z`);

/** The first day of the date's month, or of the month `months` after it. */
export const firstOf = (date: string, months = 0): string => {
  const time = at(date);
  return new Date(Date.UTC(time.getUTCFullYear(), time.getUTCMonth() + months, 1)).toISOString().slice(0, 10);
};

/** The days from one date to another. */
export const between = daysBetween;

/** A month's weeks, Monday first: each day its date, the days before the first and after the last empty. */
export const weeksOf = (first: string): (string | null)[][] => {
  const days = between(first, firstOf(first, 1));
  const offset = (at(first).getUTCDay() + 6) % 7;
  const cells = [...Array<null>(offset).fill(null), ...Array.from({ length: days }, (_, i) => plusDays(first, i))];
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
};
