import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DiscountInvalid } from '@Contexts/Listings/Domain/Listing/DiscountExceptions';

/** The discounts as the request sent them: a whole percentage of the nights for a weekly and for a monthly stay. */
export interface DiscountsFields {
  weeklyPercent: number;
  monthlyPercent: number;
}

/** The highest discount a host may give, in whole percent of the nights. */
export const MAX_DISCOUNT_PERCENT = 50;

/**
 * The discounts a host gives for longer stays, as whole percentages from 0 to 50. Both are 0 until the host sets them.
 * Valid by construction: a percentage that is not a whole number, or is out of the range, is refused by `from`.
 */
export class Discounts extends ValueObject<DiscountsFields> {
  private constructor(value: DiscountsFields) {
    super(value);
  }

  /** The discounts a listing has until its host sets them: none. */
  static none(): Discounts {
    return new Discounts({ weeklyPercent: 0, monthlyPercent: 0 });
  }

  /** Checks the discounts a host sent, or a stored ones, and makes the value object if they are allowed. */
  static from(raw: DiscountsFields): IResult<Discounts> {
    const { weeklyPercent, monthlyPercent } = raw;
    if (!isPercent(weeklyPercent) || !isPercent(monthlyPercent)) {
      return Result.fail(new DiscountInvalid({ weeklyPercent, monthlyPercent }));
    }
    return Result.ok(new Discounts({ weeklyPercent, monthlyPercent }));
  }

  get weeklyPercent(): number {
    return this.value.weeklyPercent;
  }

  get monthlyPercent(): number {
    return this.value.monthlyPercent;
  }

  protected equalsValue(a: DiscountsFields, b: DiscountsFields): boolean {
    return a.weeklyPercent === b.weeklyPercent && a.monthlyPercent === b.monthlyPercent;
  }
}

function isPercent(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_DISCOUNT_PERCENT;
}
