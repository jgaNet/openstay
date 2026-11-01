const DAY = 24 * 60 * 60 * 1000;

/** A calendar day `YYYY-MM-DD` as midnight UTC, or null when it is not one (2026-02-30 is not). */
export function day(text: unknown): number | null {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const time = Date.parse(`${text}T00:00:00Z`);
  return Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== text ? null : time;
}

/** The nights from the first day to the night before the last; a night is named by the day it starts on. */
export function nightsBetween(from: string, to: string): string[] {
  const nights: string[] = [];
  const end = day(to)!;
  for (let night = day(from)!; night < end; night += DAY) nights.push(new Date(night).toISOString().slice(0, 10));
  return nights;
}

/** How many nights from the first day to the night before the last. */
export function countNights(from: number, to: number): number {
  return Math.round((to - from) / DAY);
}
