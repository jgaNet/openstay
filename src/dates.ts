const DAY_MS = 86_400_000;
const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The day a `YYYY-MM-DD` date names, as a count of days since 1970-01-01, or `undefined` when the text
 * is not a calendar date that exists (`2027-02-29`, `2027-3-1`, `tomorrow` are not).
 */
export function dayOf(value: string): number | undefined {
  if (!DATE_SHAPE.test(value)) {
    return undefined;
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== value) {
    return undefined;
  }
  return time / DAY_MS;
}

/** The day `at` falls on in UTC, as a count of days since 1970-01-01: the day the server's dates are kept in. */
export function todayAsDay(at: Date = new Date()): number {
  return dayOf(at.toISOString().slice(0, 10))!;
}

/** The `count` dates from `first` on, one per day, as `YYYY-MM-DD`, in date order. `first` must be a real date. */
export function datesFrom(first: string, count: number): string[] {
  const start = Date.parse(`${first}T00:00:00Z`);
  return Array.from({ length: count }, (_, index) => new Date(start + index * DAY_MS).toISOString().slice(0, 10));
}
