/**
 * The weekdays on which a stay at a listing may start (check-in) and on which it may end (check-out), as Booking reads
 * them: each a list of `monday` … `sunday` (docs/adr/0019-the-arrival-days.md). Listings keeps the days; Booking copies them.
 */
export interface ArrivalDaysTerms {
  checkInDays: string[];
  checkOutDays: string[];
}

/** The weekday names, indexed as `Date#getUTCDay` numbers them: Sunday is 0. */
const WEEKDAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/**
 * The weekday of a day (YYYY-MM-DD), in UTC: the day of the week the date falls on, whatever the time of day. The
 * day is read as a date, so the same day always has the same weekday.
 */
export function weekdayOf(day: string): string {
  return WEEKDAY_NAMES[new Date(`${day}T00:00:00Z`).getUTCDay()];
}

/** Whether a stay may start on this day: its weekday is one of the check-in days of the listing. */
export function checkInAllowed(terms: ArrivalDaysTerms, checkIn: string): boolean {
  return terms.checkInDays.includes(weekdayOf(checkIn));
}

/** Whether a stay may end on this day: its weekday is one of the check-out days of the listing. */
export function checkOutAllowed(terms: ArrivalDaysTerms, checkOut: string): boolean {
  return terms.checkOutDays.includes(weekdayOf(checkOut));
}
