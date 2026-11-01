/** A day is a YYYY-MM-DD string: the nights of a stay and of a calendar are days, compared as text. */

export const DAY_MS = 86_400_000;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The day a YYYY-MM-DD string names, in milliseconds, or undefined when it names no real day. */
export function dayOf(text: string): number | undefined {
  if (!DATE.test(text)) return undefined;
  const day = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== text) return undefined;
  return day;
}

/** The YYYY-MM-DD text of a day given in milliseconds. */
export function dayText(day: number): string {
  return new Date(day).toISOString().slice(0, 10);
}
