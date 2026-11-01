import { Refusal } from '../errors';

/**
 * How much notice a stay needs, and how far ahead it may start, both in whole days counted from today to the check-in
 * date in UTC. Until a host sets them, a listing takes stays with no notice and up to a year ahead.
 */
export interface BookingWindow {
  minNoticeDays: number;
  maxAdvanceDays: number;
}

export const MIN_NOTICE_DAYS = 0;
export const MAX_NOTICE_DAYS = 30;
export const MIN_ADVANCE_DAYS = 1;
export const MAX_ADVANCE_DAYS = 730;

export const DEFAULT_BOOKING_WINDOW: BookingWindow = { minNoticeDays: 0, maxAdvanceDays: 365 };

/**
 * Checks a booking window: the notice is a whole number of days from 0 to 30, the advance one from 1 to 730, and the
 * notice is not longer than the advance. Returns it. A window that fails is refused with a 422.
 */
export function checkBookingWindow({ minNoticeDays, maxAdvanceDays }: BookingWindow): BookingWindow {
  if (!Number.isSafeInteger(minNoticeDays) || minNoticeDays < MIN_NOTICE_DAYS || minNoticeDays > MAX_NOTICE_DAYS) {
    throw new Refusal(422, `the notice is a whole number of days from ${MIN_NOTICE_DAYS} to ${MAX_NOTICE_DAYS}`);
  }
  if (!Number.isSafeInteger(maxAdvanceDays) || maxAdvanceDays < MIN_ADVANCE_DAYS || maxAdvanceDays > MAX_ADVANCE_DAYS) {
    throw new Refusal(422, `the advance is a whole number of days from ${MIN_ADVANCE_DAYS} to ${MAX_ADVANCE_DAYS}`);
  }
  if (minNoticeDays > maxAdvanceDays) {
    throw new Refusal(422, 'the notice is not longer than the advance');
  }
  return { minNoticeDays, maxAdvanceDays };
}

/** Whether a stay that starts `days` from today is inside the window: not with less notice, nor further ahead. */
export function inBookingWindow(window: BookingWindow, days: number): boolean {
  return days >= window.minNoticeDays && days <= window.maxAdvanceDays;
}
