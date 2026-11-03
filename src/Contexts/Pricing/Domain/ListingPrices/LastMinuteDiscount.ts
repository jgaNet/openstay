import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidLastMinuteDays, InvalidLastMinutePercent } from './PricingExceptions';

export interface LastMinuteDiscountDetails {
  /** The discount applies to a stay that starts at most this many days from today. */
  withinDays: number;
  /** The discount, as a whole percentage of the nights. */
  percent: number;
}

/**
 * The last-minute discount of a listing: a whole percentage from 0 to 50 for the stays that start at most a number of days from
 * today, the number a whole day from 1 to 30. Until its host sets it a listing has none. Which stays it applies to is the
 * pricing rule of a stay (StayDiscount), and the host only declares the two numbers.
 */
export class LastMinuteDiscount extends ValueObject<LastMinuteDiscountDetails> {
  static readonly DAYS_MIN = 1;
  static readonly DAYS_MAX = 30;
  static readonly PERCENT_MIN = 0;
  static readonly PERCENT_MAX = 50;

  static create(raw: { withinDays: unknown; percent: unknown }): IResult<LastMinuteDiscount> {
    if (!isWithin(raw.withinDays, LastMinuteDiscount.DAYS_MIN, LastMinuteDiscount.DAYS_MAX)) {
      return Result.fail(new InvalidLastMinuteDays(raw.withinDays));
    }
    if (!isWithin(raw.percent, LastMinuteDiscount.PERCENT_MIN, LastMinuteDiscount.PERCENT_MAX)) {
      return Result.fail(new InvalidLastMinutePercent(raw.percent));
    }
    return Result.ok(new LastMinuteDiscount({ withinDays: raw.withinDays as number, percent: raw.percent as number }));
  }

  get withinDays(): number {
    return this.value.withinDays;
  }

  get percent(): number {
    return this.value.percent;
  }

  protected equalsValue(a: LastMinuteDiscountDetails, b: LastMinuteDiscountDetails): boolean {
    return a.withinDays === b.withinDays && a.percent === b.percent;
  }
}

function isWithin(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}
