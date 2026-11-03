import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidTaxMonth } from '@Contexts/Payments/Domain/Ledger/LedgerExceptions';

/** A month as the request gives it: YYYY-MM. */
export interface TaxMonthFields {
  month: string;
}

/**
 * The month the tourist tax is read for, written YYYY-MM and a real month: the month a stay's check-in falls in (feature 38).
 */
export class TaxMonth extends ValueObject<TaxMonthFields> {
  static create(raw: TaxMonthFields): IResult<TaxMonth> {
    if (!isMonth(raw.month)) return Result.fail(new InvalidTaxMonth());
    return Result.ok(new TaxMonth({ month: raw.month }));
  }

  private constructor(fields: TaxMonthFields) {
    super(fields);
  }

  get details(): TaxMonthFields {
    return this.value;
  }

  protected equalsValue(a: TaxMonthFields, b: TaxMonthFields): boolean {
    return a.month === b.month;
  }
}

function isMonth(text: string): boolean {
  if (!/^\d{4}-\d{2}$/.test(text)) return false;
  const month = Number(text.slice(5, 7));
  return month >= 1 && month <= 12;
}
