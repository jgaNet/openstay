import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { BookingWindowInvalid } from '@Contexts/Listings/Domain/Listing/BookingWindowExceptions';

/** The booking window as the request sent it: the days of notice a stay needs, and the days ahead it may start. */
export interface BookingWindowFields {
  minNoticeDays: number;
  maxAdvanceDays: number;
}

/** The fewest days of notice a host may ask for: a stay may start the same day. */
export const MAX_NOTICE_DAYS = 30;
/** The most days ahead a stay may start, as a host may ask for: two years. */
export const MAX_ADVANCE_DAYS = 730;
/** The days ahead a stay may start until a host sets its own. */
export const DEFAULT_ADVANCE_DAYS = 365;

/**
 * How soon, and how far ahead, a stay at a listing may start: a notice of 0 to 30 days (0 until set) and an advance of
 * 1 to 730 days (365 until set). The notice is never longer than the advance. Valid by construction: `from` refuses
 * a window that is not a whole number of days in those ranges, or whose notice is longer than its advance.
 */
export class BookingWindow extends ValueObject<BookingWindowFields> {
  private constructor(value: BookingWindowFields) {
    super(value);
  }

  /** The window a listing has until its host sets it. */
  static defaults(): BookingWindow {
    return new BookingWindow({ minNoticeDays: 0, maxAdvanceDays: DEFAULT_ADVANCE_DAYS });
  }

  /** Checks the window a host sent, or a stored one, and makes the value object if it is allowed. */
  static from(raw: BookingWindowFields): IResult<BookingWindow> {
    const { minNoticeDays, maxAdvanceDays } = raw;
    const valid =
      isWholeIn(minNoticeDays, 0, MAX_NOTICE_DAYS) &&
      isWholeIn(maxAdvanceDays, 1, MAX_ADVANCE_DAYS) &&
      minNoticeDays <= maxAdvanceDays;
    if (!valid) return Result.fail(new BookingWindowInvalid({ minNoticeDays, maxAdvanceDays }));
    return Result.ok(new BookingWindow({ minNoticeDays, maxAdvanceDays }));
  }

  get minNoticeDays(): number {
    return this.value.minNoticeDays;
  }

  get maxAdvanceDays(): number {
    return this.value.maxAdvanceDays;
  }

  protected equalsValue(a: BookingWindowFields, b: BookingWindowFields): boolean {
    return a.minNoticeDays === b.minNoticeDays && a.maxAdvanceDays === b.maxAdvanceDays;
  }
}

function isWholeIn(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;
}
