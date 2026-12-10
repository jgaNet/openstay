import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidFreeStayLength } from './ListingExceptions';

/**
 * A listing its host offers for nothing (couch surfing, the free-hosting storm): the longest stay it takes, in nights, from 1 to 14,
 * 3 when its host says none. A free listing has no price, is always on request, and owes no tourist tax.
 */
export class FreeHosting extends ValueObject<{ maxNights: number }> {
  static readonly MAX_NIGHTS_MIN = 1;
  static readonly MAX_NIGHTS_MAX = 14;
  static readonly MAX_NIGHTS_DEFAULT = 3;

  static create(raw: unknown): IResult<FreeHosting> {
    const maxNights = raw === undefined || raw === null ? FreeHosting.MAX_NIGHTS_DEFAULT : raw;
    if (
      !Number.isInteger(maxNights) ||
      (maxNights as number) < FreeHosting.MAX_NIGHTS_MIN ||
      (maxNights as number) > FreeHosting.MAX_NIGHTS_MAX
    ) {
      return Result.fail(new InvalidFreeStayLength(raw));
    }
    return Result.ok(new FreeHosting({ maxNights: maxNights as number }));
  }

  get maxNights(): number {
    return this.value.maxNights;
  }

  protected equalsValue(a: { maxNights: number }, b: { maxNights: number }): boolean {
    return a.maxNights === b.maxNights;
  }

  private constructor(value: { maxNights: number }) {
    super(value);
  }
}
