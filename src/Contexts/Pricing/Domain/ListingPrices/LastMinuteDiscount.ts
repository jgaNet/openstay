import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidLastMinuteDiscount } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';

/** The last-minute discount as the host gives it. */
export interface LastMinuteDiscountFields {
  /** A stay whose check-in is at most this many days from today takes the discount: 1 to 30. */
  withinDays: number;
  /** The percentage taken off the nights of such a stay: a whole number from 0 to 50. */
  percent: number;
}

/**
 * The discount a host gives on the stays that start soon. A percentage of 0 is a discount that gives nothing: the quote shows no
 * line for it.
 */
export class LastMinuteDiscount extends ValueObject<LastMinuteDiscountFields> {
  static readonly MAX_WITHIN_DAYS = 30;
  static readonly MAX_PERCENT = 50;

  static create(raw: LastMinuteDiscountFields): IResult<LastMinuteDiscount> {
    const { withinDays, percent } = raw;
    const valid =
      Number.isSafeInteger(withinDays) &&
      withinDays >= 1 &&
      withinDays <= LastMinuteDiscount.MAX_WITHIN_DAYS &&
      Number.isSafeInteger(percent) &&
      percent >= 0 &&
      percent <= LastMinuteDiscount.MAX_PERCENT;
    if (!valid) return Result.fail(new InvalidLastMinuteDiscount());
    return Result.ok(new LastMinuteDiscount({ withinDays, percent }));
  }

  /** Rebuilds the discount from storage: throws on corrupted data. */
  static fromSnapshot(fields: LastMinuteDiscountFields): LastMinuteDiscount {
    const discount = LastMinuteDiscount.create(fields);
    if (discount.isFailure()) throw new Error('The stored last-minute discount is corrupted');
    return discount.data;
  }

  private constructor(fields: LastMinuteDiscountFields) {
    super(fields);
  }

  get details(): LastMinuteDiscountFields {
    return this.value;
  }

  protected equalsValue(a: LastMinuteDiscountFields, b: LastMinuteDiscountFields): boolean {
    return a.withinDays === b.withinDays && a.percent === b.percent;
  }
}
