import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidCheckInTime,
  InvalidCheckOutTime,
  InvalidHouseRule,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** The house rules a host declares, as they arrived: whether pets, smoking and events are allowed, and the two times, `HH:MM`. */
export interface HouseRulesFields {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** `HH:MM` from `00:00` to `23:59`. */
const CLOCK_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The house rules of a listing: pets, smoking and events are each allowed or not, and guests may arrive from one time and
 * leave before another, each `HH:MM` from `00:00` to `23:59`. Until its host declares them, nothing is allowed and guests
 * arrive from `15:00` and leave before `11:00`. A quote and a booking keep them as they were when they were given (ADR 15).
 */
export class HouseRules extends ValueObject<HouseRulesFields> {
  static defaults(): HouseRules {
    return new HouseRules({
      pets: false,
      smoking: false,
      events: false,
      checkInFrom: '15:00',
      checkOutBefore: '11:00',
    });
  }

  static create(raw: HouseRulesFields): IResult<HouseRules> {
    const { pets, smoking, events, checkInFrom, checkOutBefore } = raw;
    if (![pets, smoking, events].every(value => typeof value === 'boolean')) return Result.fail(new InvalidHouseRule());
    if (!CLOCK_TIME.test(checkInFrom)) return Result.fail(new InvalidCheckInTime());
    if (!CLOCK_TIME.test(checkOutBefore)) return Result.fail(new InvalidCheckOutTime());

    return Result.ok(new HouseRules({ pets, smoking, events, checkInFrom, checkOutBefore }));
  }

  private constructor(fields: HouseRulesFields) {
    super(fields);
  }

  get details(): HouseRulesFields {
    return { ...this.value };
  }

  protected equalsValue(a: HouseRulesFields, b: HouseRulesFields): boolean {
    return (
      a.pets === b.pets &&
      a.smoking === b.smoking &&
      a.events === b.events &&
      a.checkInFrom === b.checkInFrom &&
      a.checkOutBefore === b.checkOutBefore
    );
  }
}
