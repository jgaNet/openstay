export const DAY_MS = 24 * 60 * 60 * 1000;

/** A day written YYYY-MM-DD, as a UTC midnight; anything else, or a day the calendar does not have, is null. */
export function parseDay(raw: unknown): Date | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const day = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== raw ? null : day;
}

/** The night that starts on this UTC midnight, written YYYY-MM-DD: the form a calendar keeps nights in. */
export function nightOf(day: Date): string {
  return day.toISOString().slice(0, 10);
}

/** The `count` nights from `first`, each written YYYY-MM-DD, in date order. */
export function nightsFrom(first: Date, count: number): string[] {
  return Array.from({ length: count }, (_, i) => nightOf(new Date(first.getTime() + i * DAY_MS)));
}
