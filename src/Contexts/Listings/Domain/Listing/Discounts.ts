import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidDiscount } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** The discounts a listing gives on longer stays, as they arrived: whole percentages. */
export interface DiscountsFields {
  weeklyPercent: number;
  monthlyPercent: number;
}

/**
 * The discounts of a listing: a weekly and a monthly percentage, each a whole number from 0 to 50, both 0 until the host
 * sets them. Which stay gets which is the quote's to decide, in Booking (ADR 20).
 */
export class Discounts extends ValueObject<DiscountsFields> {
  static readonly MAX_PERCENT = 50;

  static defaults(): Discounts {
    return new Discounts({ weeklyPercent: 0, monthlyPercent: 0 });
  }

  static create(raw: DiscountsFields): IResult<Discounts> {
    const { weeklyPercent, monthlyPercent } = raw;
    if (!isPercent(weeklyPercent) || !isPercent(monthlyPercent)) return Result.fail(new InvalidDiscount());

    return Result.ok(new Discounts({ weeklyPercent, monthlyPercent }));
  }

  private constructor(fields: DiscountsFields) {
    super(fields);
  }

  get details(): DiscountsFields {
    return this.value;
  }

  protected equalsValue(a: DiscountsFields, b: DiscountsFields): boolean {
    return a.weeklyPercent === b.weeklyPercent && a.monthlyPercent === b.monthlyPercent;
  }
}

function isPercent(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= Discounts.MAX_PERCENT;
}
