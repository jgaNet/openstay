import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidAdvanceDays, InvalidNoticeDays, NoticeLongerThanAdvance } from './ListingExceptions';

export interface BookingWindowDetails {
  /** The fewest days of notice a stay needs: the days from today to its check-in. */
  minNoticeDays: number;
  /** The most days ahead a stay may start: the days from today to its check-in. */
  maxAdvanceDays: number;
}

/**
 * The window a listing takes its stays in: the fewest days of notice a stay needs (0 to 30) and how many days ahead it
 * may start (1 to 730), each a whole number, validated as a whole. The notice is no longer than the advance. Which stay
 * falls outside the window is Booking's rule, decided by the quote; the listing only declares the window. Until the host
 * sets it the notice is 0 and the advance 365.
 */
export class BookingWindow extends ValueObject<BookingWindowDetails> {
  static readonly NOTICE_MIN = 0;
  static readonly NOTICE_MAX = 30;
  static readonly ADVANCE_MIN = 1;
  static readonly ADVANCE_MAX = 730;

  static create(raw: { minNoticeDays: unknown; maxAdvanceDays: unknown }): IResult<BookingWindow> {
    if (!isWhole(raw.minNoticeDays, BookingWindow.NOTICE_MIN, BookingWindow.NOTICE_MAX)) {
      return Result.fail(new InvalidNoticeDays(raw.minNoticeDays));
    }
    if (!isWhole(raw.maxAdvanceDays, BookingWindow.ADVANCE_MIN, BookingWindow.ADVANCE_MAX)) {
      return Result.fail(new InvalidAdvanceDays(raw.maxAdvanceDays));
    }
    const minNoticeDays = raw.minNoticeDays as number;
    const maxAdvanceDays = raw.maxAdvanceDays as number;
    if (minNoticeDays > maxAdvanceDays) return Result.fail(new NoticeLongerThanAdvance(minNoticeDays, maxAdvanceDays));

    return Result.ok(new BookingWindow({ minNoticeDays, maxAdvanceDays }));
  }

  /** The window a listing has until its host sets it: no notice, and a stay may start within a year. */
  static unset(): BookingWindow {
    return new BookingWindow({ minNoticeDays: 0, maxAdvanceDays: 365 });
  }

  protected equalsValue(a: BookingWindowDetails, b: BookingWindowDetails): boolean {
    return a.minNoticeDays === b.minNoticeDays && a.maxAdvanceDays === b.maxAdvanceDays;
  }
}

function isWhole(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}
