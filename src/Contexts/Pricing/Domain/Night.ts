export const DAY_MS = 24 * 60 * 60 * 1000;

/** A day written YYYY-MM-DD, as a UTC midnight; anything else, or a day the calendar does not have, is null. */
export function parseDay(raw: unknown): Date | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const day = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== raw ? null : day;
}

/** The nights from the day `from` up to the day `to`, not included, each written YYYY-MM-DD, in date order. */
export function nightsBetween(from: string, to: string): string[] {
  const first = parseDay(from) as Date;
  const count = ((parseDay(to) as Date).getTime() - first.getTime()) / DAY_MS;
  return Array.from({ length: count }, (_, i) => new Date(first.getTime() + i * DAY_MS).toISOString().slice(0, 10));
}

/** The day `at` falls on, as its UTC day, written YYYY-MM-DD: the form the nights of a stay are kept in. */
export function dayOf(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/**
 * The whole days from the UTC day of `at` to the check-in (YYYY-MM-DD): 0 for a stay that starts today, and negative for one
 * that started before. Counted as Booking counts the notice of a stay (request 17), so the two contexts agree on the day.
 */
export function daysToCheckIn(checkIn: string, at: Date): number {
  return ((parseDay(checkIn) as Date).getTime() - (parseDay(dayOf(at)) as Date).getTime()) / DAY_MS;
}
