import { IResult, Result, ValueObject } from '@Architecture/Domain';

import {
  InvalidMaxNights,
  InvalidMinNights,
  MinNightsAboveMax,
} from '@Contexts/Listings/Domain/Listing/ListingExceptions';

/** The shortest and the longest stay a listing takes, in nights, as they arrived. */
export interface StayLimitsFields {
  minNights: number;
  maxNights: number;
}

/**
 * The shortest and the longest stay a listing takes: each a whole number of nights from 1 to 365, the shortest not
 * above the longest. Until its host sets them, a listing takes any stay from 1 to 365 nights.
 */
export class StayLimits extends ValueObject<StayLimitsFields> {
  static readonly MIN = 1;
  static readonly MAX = 365;

  static defaults(): StayLimits {
    return new StayLimits({ minNights: StayLimits.MIN, maxNights: StayLimits.MAX });
  }

  static create(raw: StayLimitsFields): IResult<StayLimits> {
    const { minNights, maxNights } = raw;
    if (!isNights(minNights)) return Result.fail(new InvalidMinNights());
    if (!isNights(maxNights)) return Result.fail(new InvalidMaxNights());
    if (minNights > maxNights) return Result.fail(new MinNightsAboveMax());

    return Result.ok(new StayLimits({ minNights, maxNights }));
  }

  private constructor(fields: StayLimitsFields) {
    super(fields);
  }

  get details(): StayLimitsFields {
    return this.value;
  }

  protected equalsValue(a: StayLimitsFields, b: StayLimitsFields): boolean {
    return a.minNights === b.minNights && a.maxNights === b.maxNights;
  }
}

function isNights(value: number): boolean {
  return Number.isInteger(value) && value >= StayLimits.MIN && value <= StayLimits.MAX;
}
