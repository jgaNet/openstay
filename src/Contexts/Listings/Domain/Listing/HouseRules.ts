import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { HouseRuleTimeInvalid } from '@Contexts/Listings/Domain/Listing/HouseRulesExceptions';

/** The house rules as the request sends them: whether pets, smoking and events are allowed, and the times, `HH:MM`. */
export interface HouseRulesFields {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  checkInFrom: string;
  checkOutBefore: string;
}

/** A time of day as the house rules name it: two digits of hour, from 00 to 23, a colon, two of minute, from 00 to 59. */
const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * The house rules of a listing, valid by construction: each time is `HH:MM`, from `00:00` to `23:59`. Until its host
 * declares them, pets, smoking and events are not allowed, guests arrive from 15:00 and leave before 11:00.
 */
export class HouseRules extends ValueObject<HouseRulesFields> {
  private constructor(value: HouseRulesFields) {
    super(value);
  }

  /** The rules a listing has until its host declares its own. */
  static defaults(): HouseRules {
    return new HouseRules({
      pets: false,
      smoking: false,
      events: false,
      checkInFrom: '15:00',
      checkOutBefore: '11:00',
    });
  }

  /** Checks the rules a host sent, or stored ones, and makes the value object if both times are times of day. */
  static from(raw: HouseRulesFields): IResult<HouseRules> {
    if (!TIME_OF_DAY.test(raw.checkInFrom)) {
      return Result.fail(new HouseRuleTimeInvalid({ field: 'checkInFrom', time: raw.checkInFrom }));
    }
    if (!TIME_OF_DAY.test(raw.checkOutBefore)) {
      return Result.fail(new HouseRuleTimeInvalid({ field: 'checkOutBefore', time: raw.checkOutBefore }));
    }
    return Result.ok(
      new HouseRules({
        pets: raw.pets,
        smoking: raw.smoking,
        events: raw.events,
        checkInFrom: raw.checkInFrom,
        checkOutBefore: raw.checkOutBefore,
      }),
    );
  }

  /** The rules as plain values, for a snapshot or a quote. */
  get fields(): HouseRulesFields {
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
