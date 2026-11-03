import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidDiscountPercent } from './PricingExceptions';

export interface DiscountsDetails {
  /** The discount a stay of 7 nights or more takes, as a whole percentage. */
  weeklyPercent: number;
  /** The discount a stay of 28 nights or more takes instead, as a whole percentage. */
  monthlyPercent: number;
}

/**
 * The weekly and the monthly discounts of a listing, each a whole percentage from 0 to 50, validated as a whole. Which
 * stay takes which discount is the pricing rule of a stay (StayDiscount): the host only declares the percentages. Until
 * the host sets them both are 0.
 */
export class Discounts extends ValueObject<DiscountsDetails> {
  static readonly PERCENT_MIN = 0;
  static readonly PERCENT_MAX = 50;

  static create(raw: { weeklyPercent: unknown; monthlyPercent: unknown }): IResult<Discounts> {
    if (!isPercent(raw.weeklyPercent)) {
      return Result.fail(new InvalidDiscountPercent('weeklyPercent', raw.weeklyPercent));
    }
    if (!isPercent(raw.monthlyPercent)) {
      return Result.fail(new InvalidDiscountPercent('monthlyPercent', raw.monthlyPercent));
    }
    return Result.ok(new Discounts({ weeklyPercent: raw.weeklyPercent, monthlyPercent: raw.monthlyPercent }));
  }

  /** The discounts a listing has until its host sets them: none. */
  static unset(): Discounts {
    return new Discounts({ weeklyPercent: 0, monthlyPercent: 0 });
  }

  protected equalsValue(a: DiscountsDetails, b: DiscountsDetails): boolean {
    return a.weeklyPercent === b.weeklyPercent && a.monthlyPercent === b.monthlyPercent;
  }
}

function isPercent(value: unknown): value is number {
  return (
    Number.isInteger(value) && (value as number) >= Discounts.PERCENT_MIN && (value as number) <= Discounts.PERCENT_MAX
  );
}
