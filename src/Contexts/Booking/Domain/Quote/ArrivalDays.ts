import { dayOf } from '@Contexts/Booking/Domain/Days';

/**
 * The days of the week a stay may start on and end on, as a listing states them: each a list of weekday names, from
 * `monday` to `sunday` (ADR 22). Every day is allowed until the listing's host sets them.
 */
export interface ArrivalDaysTerms {
  checkInDays: string[];
  checkOutDays: string[];
}

/** The weekday names, indexed by the day of the week JavaScript gives in UTC, which starts on sunday. */
const WEEKDAYS_FROM_SUNDAY = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** The weekday of a YYYY-MM-DD day, in UTC, or undefined when the text names no real day. */
export function weekdayOf(day: string): string | undefined {
  const ms = dayOf(day);
  if (ms === undefined) return undefined;
  return WEEKDAYS_FROM_SUNDAY[new Date(ms).getUTCDay()];
}

/** Whether a stay may start on `checkIn`: its weekday is one the listing allows for check-ins (ADR 22). */
export function checkInAllowed(terms: ArrivalDaysTerms, checkIn: string): boolean {
  const weekday = weekdayOf(checkIn);
  return weekday !== undefined && terms.checkInDays.includes(weekday);
}

/** Whether a stay may end on `checkOut`: its weekday is one the listing allows for check-outs (ADR 22). */
export function checkOutAllowed(terms: ArrivalDaysTerms, checkOut: string): boolean {
  const weekday = weekdayOf(checkOut);
  return weekday !== undefined && terms.checkOutDays.includes(weekday);
}
