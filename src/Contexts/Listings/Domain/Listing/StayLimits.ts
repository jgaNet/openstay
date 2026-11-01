import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidStayLimits, MinNightsAboveMaxNights } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

export type StayLimitsValue = { minNights: number; maxNights: number };

const SHORTEST = 1;
const LONGEST = 365;

const isNights = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= SHORTEST && value <= LONGEST;

/**
 * The shortest and the longest stay a listing takes, in nights: whole numbers from 1 to 365, the shortest
 * not above the longest. Until its host sets them, a listing takes 1 to 365.
 */
export class StayLimits extends ValueObject<StayLimitsValue> {
  static readonly DEFAULT: StayLimitsValue = { minNights: SHORTEST, maxNights: LONGEST };

  static create({ minNights, maxNights }: { minNights: unknown; maxNights: unknown }): IResult<StayLimits> {
    if (!isNights(minNights) || !isNights(maxNights)) {
      return Result.fail(new InvalidStayLimits(minNights, maxNights));
    }
    if (minNights > maxNights) return Result.fail(new MinNightsAboveMaxNights(minNights, maxNights));
    return Result.ok(new StayLimits({ minNights, maxNights }));
  }

  protected equalsValue(a: StayLimitsValue, b: StayLimitsValue): boolean {
    return a.minNights === b.minNights && a.maxNights === b.maxNights;
  }
}
