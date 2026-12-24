/**
 * Dates as the person's language writes them, given the locale, with nothing of the site's (window.Akoste) behind it: what a view
 * of the assistant shows (ADR 232) and what any component may use. No clock is read: each formats the date it is given.
 */

/** A calendar date (YYYY-MM-DD), counted in UTC, in `options` (a medium date by default); the text given when it is not one. */
export function calendarDay(
  date: string,
  locale = 'fr',
  options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' },
): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  return Number.isNaN(parsed.getTime())
    ? date
    : new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(parsed);
}

/** A moment (an ISO instant), its date and its time where the reader is; the text given when it is not one. */
export function instant(when: string, locale = 'fr'): string {
  const parsed = new Date(when);
  return Number.isNaN(parsed.getTime())
    ? when
    : new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(parsed);
}

/** A calendar date `days` days after `date` (before it when negative), YYYY-MM-DD, in UTC. */
export const plusDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** How many days from one calendar date to the other. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
