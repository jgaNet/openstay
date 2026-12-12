export const DAY_MS = 24 * 60 * 60 * 1000;

/** A day written YYYY-MM-DD, as a UTC midnight; anything else, or a day the calendar does not have, is null. */
export function parseDay(raw: unknown): Date | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const day = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== raw ? null : day;
}

/** The day of an instant, YYYY-MM-DD, in UTC. */
export function dayOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** The day after a day written YYYY-MM-DD. */
export function dayAfter(day: string): string {
  return dayOf(new Date((parseDay(day) as Date).getTime() + DAY_MS));
}

/**
 * Each night from `from` up to the night before `to`, in date order, kept between `first` and the night before `end` (both
 * YYYY-MM-DD); none when a day is not one.
 */
export function nightsBetween(from: string, to: string, first: string, end: string): string[] {
  const start = parseDay(from > first ? from : first);
  const stop = parseDay(to < end ? to : end);
  if (!start || !stop || !parseDay(from) || !parseDay(to)) return [];
  const nights: string[] = [];
  for (let at = start.getTime(); at < stop.getTime(); at += DAY_MS) nights.push(dayOf(new Date(at)));
  return nights;
}
