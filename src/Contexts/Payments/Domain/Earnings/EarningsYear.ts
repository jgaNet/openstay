import { IResult, Result } from '@Architecture/Domain';

import { InvalidEarningsYear } from './EarningsExceptions';

const YEAR = /^\d{4}$/;

/**
 * The calendar year a host reads their earnings for, written YYYY. Its range runs from the year's first instant, inclusive, to the
 * next year's, exclusive, as UTC midnights, the provider's moments being UTC too (ADR 50). The years are 1000 to 9998, so that the
 * next year is still written with four digits.
 */
export class EarningsYear {
  readonly year: number;

  private constructor(year: number) {
    this.year = year;
  }

  static create(raw: unknown): IResult<EarningsYear> {
    if (typeof raw !== 'string' || !YEAR.test(raw)) return Result.fail(new InvalidEarningsYear(raw));
    const year = Number(raw);
    if (year < 1000 || year > 9998) return Result.fail(new InvalidEarningsYear(raw));
    return Result.ok(new EarningsYear(year));
  }

  /** The first instant of the year, inclusive. */
  get fromInstant(): string {
    return `${this.year}-01-01T00:00:00.000Z`;
  }

  /** The end of the year, exclusive: the first instant of the next one. */
  get toInstant(): string {
    return `${this.year + 1}-01-01T00:00:00.000Z`;
  }
}
