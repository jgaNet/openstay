import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidStayLimit, StayLimitsInverted } from './ListingExceptions';

export interface StayLimitsDetails {
  minNights: number;
  maxNights: number;
}

/**
 * The shortest and the longest stay a listing takes, in nights, validated as a whole: each is a whole number
 * from 1 to 365, and the shortest is not above the longest. Until the host sets them they are 1 and 365.
 */
export class StayLimits extends ValueObject<StayLimitsDetails> {
  static readonly NIGHTS_MIN = 1;
  static readonly NIGHTS_MAX = 365;

  static create(raw: { minNights: unknown; maxNights: unknown }): IResult<StayLimits> {
    if (!isNights(raw.minNights)) return Result.fail(new InvalidStayLimit('minNights', raw.minNights));
    if (!isNights(raw.maxNights)) return Result.fail(new InvalidStayLimit('maxNights', raw.maxNights));
    if (raw.minNights > raw.maxNights) return Result.fail(new StayLimitsInverted(raw.minNights, raw.maxNights));
    return Result.ok(new StayLimits({ minNights: raw.minNights, maxNights: raw.maxNights }));
  }

  /** The limits a listing has until its host sets them. */
  static unset(): StayLimits {
    return new StayLimits({ minNights: StayLimits.NIGHTS_MIN, maxNights: StayLimits.NIGHTS_MAX });
  }

  protected equalsValue(a: StayLimitsDetails, b: StayLimitsDetails): boolean {
    return a.minNights === b.minNights && a.maxNights === b.maxNights;
  }
}

function isNights(value: unknown): value is number {
  return (
    Number.isInteger(value) && (value as number) >= StayLimits.NIGHTS_MIN && (value as number) <= StayLimits.NIGHTS_MAX
  );
}
