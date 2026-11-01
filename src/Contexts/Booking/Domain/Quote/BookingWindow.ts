import { DAY_MS, dayOf } from '@Contexts/Booking/Domain/Days';

/**
 * How soon and how far ahead a stay may start, in days, as a listing states it: the fewest days of notice a stay needs
 * and how many days ahead it may start (ADR 21).
 */
export interface BookingWindowTerms {
  minNoticeDays: number;
  maxAdvanceDays: number;
}

/**
 * The days from `at`'s day to the check-in, in UTC: 0 for a stay that starts today, negative for one that started
 * before. `at` is a moment (an ISO text) given by the caller, so the same moment gives the same count (ADR 21).
 */
export function noticeDays(checkIn: string, at: string): number {
  const checkInDay = dayOf(checkIn);
  const today = dayOf(at.slice(0, 10));
  if (checkInDay === undefined || today === undefined) return Number.NaN;
  return Math.round((checkInDay - today) / DAY_MS);
}

/** Whether a stay that starts on `checkIn` has enough notice and is not too far ahead, as of `at` (ADR 21). */
export function allowsCheckIn(window: BookingWindowTerms, checkIn: string, at: string): boolean {
  const notice = noticeDays(checkIn, at);
  return notice >= window.minNoticeDays && notice <= window.maxAdvanceDays;
}
