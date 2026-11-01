const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** A calendar date written `YYYY-MM-DD`, as the milliseconds at its start in UTC; undefined when it is not one. */
export function parseDate(value: string): number | undefined {
  if (!DATE_PATTERN.test(value)) {
    return undefined;
  }
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value ? undefined : time;
}

/** Today's date in UTC, written `YYYY-MM-DD`. */
export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** The whole days from the date `from` to the date `to`: negative when `to` is the earlier one. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

/** The nights from the date `from` up to the night before `to`, each written `YYYY-MM-DD`, in date order. */
export function nightsBetween(from: string, to: string): string[] {
  const nights: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let time = Date.parse(`${from}T00:00:00Z`); time < end; time += DAY_MS) {
    nights.push(new Date(time).toISOString().slice(0, 10));
  }
  return nights;
}
