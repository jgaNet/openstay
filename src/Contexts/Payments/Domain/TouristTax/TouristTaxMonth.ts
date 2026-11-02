import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { TouristTaxMonthInvalid } from '@Contexts/Payments/Domain/TouristTax/TouristTaxExceptions';

export interface TouristTaxMonthValue {
  /** The month as written, YYYY-MM. */
  month: string;
  /** The first day of the month, YYYY-MM-DD. */
  from: string;
  /** The first day of the month after it, YYYY-MM-DD: the month is the days from `from` up to it, not including it. */
  to: string;
}

const MONTH = /^(\d{4})-(\d{2})$/;

/**
 * A month a host reads its tourist tax for, valid by construction: a calendar month written YYYY-MM. The tax is counted by the day
 * its booking checks in, so the month is the days from its first day up to the first day of the next (docs/adr/0040-tourist-tax-collected.md).
 */
export class TouristTaxMonth extends ValueObject<TouristTaxMonthValue> {
  private constructor(value: TouristTaxMonthValue) {
    super(value);
  }

  static from(raw: string): IResult<TouristTaxMonth> {
    const match = MONTH.exec(raw);
    const year = match ? Number(match[1]) : NaN;
    const monthNumber = match ? Number(match[2]) : NaN;
    if (!match || monthNumber < 1 || monthNumber > 12) return Result.fail(new TouristTaxMonthInvalid({ month: raw }));

    const from = `${match[1]}-${match[2]}-01`;
    const next =
      monthNumber === 12
        ? `${String(year + 1).padStart(4, '0')}-01-01`
        : `${match[1]}-${String(monthNumber + 1).padStart(2, '0')}-01`;
    return Result.ok(new TouristTaxMonth({ month: raw, from, to: next }));
  }

  get month(): string {
    return this.value.month;
  }

  get from(): string {
    return this.value.from;
  }

  get to(): string {
    return this.value.to;
  }

  protected equalsValue(a: TouristTaxMonthValue, b: TouristTaxMonthValue): boolean {
    return a.month === b.month;
  }
}
