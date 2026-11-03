import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidEarningsYear } from '@Contexts/Payments/Domain/Ledger/LedgerExceptions';

/** A year as the request gives it: YYYY. */
export interface EarningsYearFields {
  year: string;
}

/**
 * The year a host's earnings are read for, written YYYY and a real year: the months of it are read by the provider's time of each
 * movement, in UTC (feature 48).
 */
export class EarningsYear extends ValueObject<EarningsYearFields> {
  static create(raw: EarningsYearFields): IResult<EarningsYear> {
    if (!/^\d{4}$/.test(raw.year) || Number(raw.year) < 1) return Result.fail(new InvalidEarningsYear());
    return Result.ok(new EarningsYear({ year: raw.year }));
  }

  private constructor(fields: EarningsYearFields) {
    super(fields);
  }

  get details(): EarningsYearFields {
    return this.value;
  }

  protected equalsValue(a: EarningsYearFields, b: EarningsYearFields): boolean {
    return a.year === b.year;
  }
}
