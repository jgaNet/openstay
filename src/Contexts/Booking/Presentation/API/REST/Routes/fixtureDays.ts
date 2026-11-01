/**
 * The days the e2e fixtures stay on. They were written for 2030, but a stay must now start within the listing's booking
 * window, a year from today (docs/adr/0018-the-booking-window.md). So each 2030 day is moved to the place it keeps among
 * the fixtures: 2030-06-01 is the first day of a year's window, 31 days from today, and every other day keeps its gap
 * from it. A fixture reads as it did, and its stay is always within the window.
 */
const ANCHOR = Date.parse('2030-06-01T00:00:00Z');
const MS_PER_DAY = 86_400_000;

export function inWindow(day: string): string {
  const today = Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`);
  const gap = (Date.parse(`${day}T00:00:00Z`) - ANCHOR) / MS_PER_DAY;
  return new Date(today + (31 + gap) * MS_PER_DAY).toISOString().slice(0, 10);
}
