import { IResult, Result } from '@Architecture/Domain';

import { InvalidMonth } from './TransparencyExceptions';

/**
 * A calendar month of the transparency figures, written YYYY-MM (feature 82). It runs from its first day in UTC, inclusive, up to the first
 * day of the next month, which is not part of it. `from` and `to` are written as Port Ouvert keeps its times, so a time is in the month when
 * `from <= at < to` as text.
 */
export class Month {
  private constructor(
    readonly key: string,
    readonly from: string,
    readonly to: string,
  ) {}

  static create(raw: unknown): IResult<Month> {
    const match = typeof raw === 'string' ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(raw) : null;
    if (!match) return Result.fail(new InvalidMonth());

    const year = Number(match[1]);
    const month = Number(match[2]);
    const next = month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
    return Result.ok(
      new Month(
        `${match[1]}-${match[2]}`,
        `${match[1]}-${match[2]}-01T00:00:00.000Z`,
        `${String(next.year).padStart(4, '0')}-${String(next.month).padStart(2, '0')}-01T00:00:00.000Z`,
      ),
    );
  }
}
