import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidHouseRule, InvalidTime } from './ListingExceptions';

export interface HouseRulesDetails {
  pets: boolean;
  smoking: boolean;
  events: boolean;
  /** The earliest time a guest may arrive, as HH:MM. */
  checkInFrom: string;
  /** The time before which a guest must leave, as HH:MM. */
  checkOutBefore: string;
}

/**
 * The house rules of a listing: whether pets, smoking and events are allowed, and the times guests may arrive and must
 * leave by. Validated as a whole, so a value it does not hold is refused. Until the host declares them: no pets, smoking
 * or events, arrival from 15:00 and departure before 11:00.
 */
export class HouseRules extends ValueObject<HouseRulesDetails> {
  static create(raw: {
    pets: unknown;
    smoking: unknown;
    events: unknown;
    checkInFrom: unknown;
    checkOutBefore: unknown;
  }): IResult<HouseRules> {
    if (typeof raw.pets !== 'boolean') return Result.fail(new InvalidHouseRule('pets', raw.pets));
    if (typeof raw.smoking !== 'boolean') return Result.fail(new InvalidHouseRule('smoking', raw.smoking));
    if (typeof raw.events !== 'boolean') return Result.fail(new InvalidHouseRule('events', raw.events));
    if (!isTime(raw.checkInFrom)) return Result.fail(new InvalidTime('checkInFrom', raw.checkInFrom));
    if (!isTime(raw.checkOutBefore)) return Result.fail(new InvalidTime('checkOutBefore', raw.checkOutBefore));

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

  /** The house rules a listing has until its host declares them. */
  static unset(): HouseRules {
    return new HouseRules({
      pets: false,
      smoking: false,
      events: false,
      checkInFrom: '15:00',
      checkOutBefore: '11:00',
    });
  }

  protected equalsValue(a: HouseRulesDetails, b: HouseRulesDetails): boolean {
    return (
      a.pets === b.pets &&
      a.smoking === b.smoking &&
      a.events === b.events &&
      a.checkInFrom === b.checkInFrom &&
      a.checkOutBefore === b.checkOutBefore
    );
  }
}

/** HH:MM from 00:00 to 23:59: two digits of hour from 00 to 23, a colon, and two digits of minute from 00 to 59. */
function isTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
