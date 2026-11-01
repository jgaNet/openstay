import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { StayLimitsInverted, StayLimitsOutOfRange } from '@Contexts/Listings/Domain/Listing/StayLimitsExceptions';

/** The shortest and the longest stay a host sets, in nights, as the request sent them. */
export interface StayLimitsFields {
  minNights: number;
  maxNights: number;
}

/** The longest stay the application takes, in nights. */
export const MAX_STAY_NIGHTS = 365;

/**
 * The stay limits of a listing, valid by construction: each is a whole number of nights from 1 to 365, and the
 * shortest is not above the longest. Until its host sets them, a listing takes stays from 1 to 365 nights.
 */
export class StayLimits extends ValueObject<StayLimitsFields> {
  private constructor(value: StayLimitsFields) {
    super(value);
  }

  /** The limits a listing has until its host sets its own. */
  static defaults(): StayLimits {
    return new StayLimits({ minNights: 1, maxNights: MAX_STAY_NIGHTS });
  }

  /** Checks the limits a host sent, or stored ones, and makes the value object if they are allowed. */
  static from(raw: StayLimitsFields): IResult<StayLimits> {
    const inRange = (nights: number) => Number.isInteger(nights) && nights >= 1 && nights <= MAX_STAY_NIGHTS;
    if (!inRange(raw.minNights) || !inRange(raw.maxNights)) {
      return Result.fail(new StayLimitsOutOfRange({ minNights: raw.minNights, maxNights: raw.maxNights }));
    }
    if (raw.minNights > raw.maxNights) {
      return Result.fail(new StayLimitsInverted({ minNights: raw.minNights, maxNights: raw.maxNights }));
    }
    return Result.ok(new StayLimits({ minNights: raw.minNights, maxNights: raw.maxNights }));
  }

  get minNights(): number {
    return this.value.minNights;
  }

  get maxNights(): number {
    return this.value.maxNights;
  }

  protected equalsValue(a: StayLimitsFields, b: StayLimitsFields): boolean {
    return a.minNights === b.minNights && a.maxNights === b.maxNights;
  }
}
