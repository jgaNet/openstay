import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { EarningsYearInvalid } from '@Contexts/Payments/Domain/Earnings/EarningsExceptions';

export interface EarningsYearValue {
  /** The year as written, YYYY. */
  year: string;
  /** The first day of the year, YYYY-MM-DD. */
  from: string;
  /** The first day of the year after it, YYYY-MM-DD: the year is the days from `from` up to it, not including it. */
  to: string;
}

const YEAR = /^(\d{4})$/;

/**
 * A year a host reads its earnings for, valid by construction: a calendar year written YYYY. The money is counted by the day the
 * provider said it moved, so the year is the days from its first day up to the first day of the next (docs/adr/0049-earnings-by-month.md).
 */
export class EarningsYear extends ValueObject<EarningsYearValue> {
  private constructor(value: EarningsYearValue) {
    super(value);
  }

  static from(raw: string): IResult<EarningsYear> {
    const match = YEAR.exec(raw);
    if (!match) return Result.fail(new EarningsYearInvalid({ year: raw }));

    const next = String(Number(match[1]) + 1).padStart(4, '0');
    return Result.ok(new EarningsYear({ year: raw, from: `${match[1]}-01-01`, to: `${next}-01-01` }));
  }

  get year(): string {
    return this.value.year;
  }

  get from(): string {
    return this.value.from;
  }

  get to(): string {
    return this.value.to;
  }

  protected equalsValue(a: EarningsYearValue, b: EarningsYearValue): boolean {
    return a.year === b.year;
  }
}
