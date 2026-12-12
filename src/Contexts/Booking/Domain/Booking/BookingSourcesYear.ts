import { IResult, Result } from '@Architecture/Domain';

import { InvalidBookingSourcesYear } from './BookingExceptions';

const YEAR = /^\d{4}$/;

/**
 * The calendar year a host reads where their bookings came from, written YYYY, as the earnings by month are read (the
 * direct-channel storm). Its stays are those that check in from its first day, inclusive, to the next year's, exclusive. The years
 * are 1000 to 9998, so that the next year is still written with four digits.
 */
export class BookingSourcesYear {
  readonly year: number;

  private constructor(year: number) {
    this.year = year;
  }

  static create(raw: unknown): IResult<BookingSourcesYear> {
    if (typeof raw !== 'string' || !YEAR.test(raw)) return Result.fail(new InvalidBookingSourcesYear(raw));
    const year = Number(raw);
    if (year < 1000 || year > 9998) return Result.fail(new InvalidBookingSourcesYear(raw));
    return Result.ok(new BookingSourcesYear(year));
  }

  /** The first day of the year, inclusive, as a night is written. */
  get firstDay(): string {
    return `${this.year}-01-01`;
  }

  /** The first day of the next year, exclusive. */
  get nextYearsFirstDay(): string {
    return `${this.year + 1}-01-01`;
  }
}
