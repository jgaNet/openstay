/** Calendar dates written `YYYY-MM-DD`, and the nights between them. */

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY = 24 * 60 * 60 * 1000;

const toTime = (date: string) => Date.parse(`${date}T00:00:00Z`);
const fromTime = (time: number) => new Date(time).toISOString().slice(0, 10);

/** True for a `YYYY-MM-DD` that names a day of the calendar. */
export function isDate(value: string): boolean {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** How many nights from `from` to the night before `to`; 0 or less when `to` is not after `from`. */
export const nightsBetween = (from: string, to: string) => Math.round((toTime(to) - toTime(from)) / DAY);

/** The nights from `from` to the night before `to`, in date order. */
export function nightsOf(from: string, to: string): string[] {
  const nights: string[] = [];
  for (let time = toTime(from); time < toTime(to); time += DAY) nights.push(fromTime(time));
  return nights;
}
