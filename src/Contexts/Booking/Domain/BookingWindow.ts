import { nightsBetween } from '@Contexts/Booking/Domain/Day';

/**
 * A listing's booking window as Booking reads it: how many days of notice a stay needs, and how many days ahead it may
 * start. Both are whole numbers of days, as Listings states them (docs/adr/0018-the-booking-window.md).
 */
export interface BookingWindowTerms {
  minNoticeDays: number;
  maxAdvanceDays: number;
}

/**
 * The days of notice a stay starting on `checkIn` gives, counted from `today` (both YYYY-MM-DD, UTC days): zero when it
 * starts today, negative when it started before. Time is the caller's to give, so the rule is the same for the same day.
 */
export function noticeOf(checkIn: string, today: string): number {
  return nightsBetween(today, checkIn);
}

/** Whether a stay with this notice is within the window: not less notice than the window takes, not further ahead. */
export function withinBookingWindow(window: BookingWindowTerms, notice: number): boolean {
  return notice >= window.minNoticeDays && notice <= window.maxAdvanceDays;
}
