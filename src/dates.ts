const DAY = 86_400_000;

/** Whether `value` is a real calendar date written `YYYY-MM-DD`. */
export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

/** The number of days from `from` to `to`. */
export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/** Every night from `from` to the night before `to`. */
export function nights(from: string, to: string): string[] {
  const result: string[] = [];
  for (let night = from; night < to; night = addDays(night, 1)) result.push(night);
  return result;
}

export const iso = (time: number) => new Date(time).toISOString();

/** The days of the week, from Monday, as the API names them. */
export const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/** The day of the week of `date`, in UTC, as an index into WEEKDAYS. */
export const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
