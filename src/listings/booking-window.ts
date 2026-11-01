import { requireNumber, requireObject } from '../fields';
import { HttpError } from '../http';

/** The most days of notice a host may ask for before a stay starts. */
export const MAX_MIN_NOTICE_DAYS = 30;
/** The most days ahead a host may let a stay start. */
export const MAX_MAX_ADVANCE_DAYS = 730;

/**
 * How much notice a stay needs and how far ahead it may start, in days counted from today to the check-in date (UTC).
 * `minNoticeDays` is from 0 to `MAX_MIN_NOTICE_DAYS`; `maxAdvanceDays` is from 1 to `MAX_MAX_ADVANCE_DAYS`.
 */
export interface BookingWindow {
  minNoticeDays: number;
  maxAdvanceDays: number;
}

/**
 * The window a host sets: `minNoticeDays` and `maxAdvanceDays` in the body. A missing or mistyped field is `400`;
 * a value not allowed, or a notice longer than the advance, is `422`.
 */
export function parseBookingWindow(body: unknown): BookingWindow {
  const fields = requireObject(body);
  const minNoticeDays = requireNumber(fields, 'minNoticeDays');
  const maxAdvanceDays = requireNumber(fields, 'maxAdvanceDays');
  if (!Number.isInteger(minNoticeDays) || minNoticeDays < 0 || minNoticeDays > MAX_MIN_NOTICE_DAYS) {
    throw new HttpError(422, `minNoticeDays must be a whole number of days from 0 to ${MAX_MIN_NOTICE_DAYS}`);
  }
  if (!Number.isInteger(maxAdvanceDays) || maxAdvanceDays < 1 || maxAdvanceDays > MAX_MAX_ADVANCE_DAYS) {
    throw new HttpError(422, `maxAdvanceDays must be a whole number of days from 1 to ${MAX_MAX_ADVANCE_DAYS}`);
  }
  if (minNoticeDays > maxAdvanceDays) {
    throw new HttpError(422, 'minNoticeDays must not be above maxAdvanceDays');
  }
  return { minNoticeDays, maxAdvanceDays };
}
