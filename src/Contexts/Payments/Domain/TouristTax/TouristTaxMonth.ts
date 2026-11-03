import { IResult, Result } from '@Architecture/Domain';

import { InvalidTouristTaxMonth } from './TouristTaxExceptions';

/**
 * A calendar month a host reads the tourist tax of, written YYYY-MM (ADR 42). It runs from its first day, inclusive, up to the first
 * day of the next month, which is not part of it. The month is a day range, as a statement's is (ADR 39), so a check-in is in it when
 * its day is.
 */
export class TouristTaxMonth {
  private constructor(
    readonly from: string,
    readonly to: string,
  ) {}

  static create(raw: unknown): IResult<TouristTaxMonth> {
    const match = typeof raw === 'string' ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(raw) : null;
    if (!match) return Result.fail(new InvalidTouristTaxMonth(raw));

    const year = Number(match[1]);
    const month = Number(match[2]);
    const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
    return Result.ok(
      new TouristTaxMonth(
        `${match[1]}-${match[2]}-01`,
        `${String(next.year).padStart(4, '0')}-${String(next.month).padStart(2, '0')}-01`,
      ),
    );
  }
}
