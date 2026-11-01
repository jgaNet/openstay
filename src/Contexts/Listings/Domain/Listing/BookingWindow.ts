import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidAdvanceDays,
  InvalidNoticeDays,
  NoticeAboveAdvance,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** The notice and the advance of a listing's stays, in days, as they arrived. */
export interface BookingWindowFields {
  minNoticeDays: number;
  maxAdvanceDays: number;
}

/**
 * How soon and how far ahead a stay may start: the fewest days of notice a stay needs, from 0 to 30 (0 until set), and
 * how many days ahead it may start, from 1 to 730 (365 until set). A notice longer than the advance is refused. Days
 * count from today to the check-in, in UTC; which stay is refused is Booking's to decide (ADR 21).
 */
export class BookingWindow extends ValueObject<BookingWindowFields> {
  static readonly MAX_NOTICE_DAYS = 30;
  static readonly MAX_ADVANCE_DAYS = 730;
  static readonly DEFAULT_ADVANCE_DAYS = 365;

  static defaults(): BookingWindow {
    return new BookingWindow({ minNoticeDays: 0, maxAdvanceDays: BookingWindow.DEFAULT_ADVANCE_DAYS });
  }

  static create(raw: BookingWindowFields): IResult<BookingWindow> {
    const { minNoticeDays, maxAdvanceDays } = raw;
    if (!isWhole(minNoticeDays, 0, BookingWindow.MAX_NOTICE_DAYS)) return Result.fail(new InvalidNoticeDays());
    if (!isWhole(maxAdvanceDays, 1, BookingWindow.MAX_ADVANCE_DAYS)) return Result.fail(new InvalidAdvanceDays());
    if (minNoticeDays > maxAdvanceDays) return Result.fail(new NoticeAboveAdvance());

    return Result.ok(new BookingWindow({ minNoticeDays, maxAdvanceDays }));
  }

  private constructor(fields: BookingWindowFields) {
    super(fields);
  }

  get details(): BookingWindowFields {
    return this.value;
  }

  protected equalsValue(a: BookingWindowFields, b: BookingWindowFields): boolean {
    return a.minNoticeDays === b.minNoticeDays && a.maxAdvanceDays === b.maxAdvanceDays;
  }
}

function isWhole(value: number, min: number, max: number): boolean {
  return Number.isSafeInteger(value) && value >= min && value <= max;
}
