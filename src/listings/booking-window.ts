import { daysBetween } from './dates';
import { isRecord, Problem } from './listing-description';

/** The most days of notice a host may ask for before a stay starts. */
export const MAX_MIN_NOTICE_DAYS = 30;

/** The furthest ahead a stay may start, in days, the longest a host may allow. */
export const MAX_MAX_ADVANCE_DAYS = 730;

/** The notice a listing takes until its host sets one: none. */
export const DEFAULT_MIN_NOTICE_DAYS = 0;

/** How far ahead a listing takes a stay until its host sets it: a year. */
export const DEFAULT_MAX_ADVANCE_DAYS = 365;

/**
 * How soon and how far ahead a stay may start, counted in days from today's date (UTC) to the check-in date. The fewest
 * days of notice, and the most days ahead.
 */
export interface BookingWindow {
  readonly minNoticeDays: number;
  readonly maxAdvanceDays: number;
}

export const DEFAULT_BOOKING_WINDOW: BookingWindow = {
  minNoticeDays: DEFAULT_MIN_NOTICE_DAYS,
  maxAdvanceDays: DEFAULT_MAX_ADVANCE_DAYS,
};

/**
 * Reads a booking window from a request body: both values, which the request replaces together. A value of the wrong
 * JSON type is a 400; a value that is not a whole number of days in its range, or a notice longer than the advance, is
 * a 422.
 */
export function describeBookingWindow(body: unknown): BookingWindow | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { minNoticeDays, maxAdvanceDays } = body;
  if (typeof minNoticeDays !== 'number' || typeof maxAdvanceDays !== 'number') {
    return { status: 400, error: 'minNoticeDays and maxAdvanceDays must be numbers' };
  }
  const validNotice = (days: number) => Number.isInteger(days) && days >= 0 && days <= MAX_MIN_NOTICE_DAYS;
  const validAdvance = (days: number) => Number.isInteger(days) && days >= 1 && days <= MAX_MAX_ADVANCE_DAYS;
  if (!validNotice(minNoticeDays)) {
    return {
      status: 422,
      error: `minNoticeDays must be a whole number of days from 0 to ${MAX_MIN_NOTICE_DAYS}`,
    };
  }
  if (!validAdvance(maxAdvanceDays)) {
    return {
      status: 422,
      error: `maxAdvanceDays must be a whole number of days from 1 to ${MAX_MAX_ADVANCE_DAYS}`,
    };
  }
  if (minNoticeDays > maxAdvanceDays) {
    return { status: 422, error: 'minNoticeDays must not be above maxAdvanceDays' };
  }
  return { minNoticeDays, maxAdvanceDays };
}

/**
 * Whether a stay that checks in on `checkIn` starts within the window, counted from `today`: its notice is at least the
 * fewest days, and at most the most days ahead. Both dates are written `YYYY-MM-DD`.
 */
export function startsInWindow(window: BookingWindow, checkIn: string, today: string): boolean {
  const notice = daysBetween(today, checkIn);
  return notice >= window.minNoticeDays && notice <= window.maxAdvanceDays;
}
