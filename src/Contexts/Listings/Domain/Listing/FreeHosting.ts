import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidFreeStayLength } from './ListingExceptions';

/**
 * A listing its host offers for nothing (couch surfing, the free-hosting storm): the longest stay it takes, in nights, from 1 to 14,
 * 3 when its host says none, and whether its host asks the traveller for a card verified at the provider, never charged (not unless
 * they say so). A free listing has no price, is always on request, and owes no tourist tax.
 */
export class FreeHosting extends ValueObject<{ maxNights: number; cardRequired: boolean }> {
  static readonly MAX_NIGHTS_MIN = 1;
  static readonly MAX_NIGHTS_MAX = 14;
  static readonly MAX_NIGHTS_DEFAULT = 3;

  static create(raw: unknown, cardRequired = false): IResult<FreeHosting> {
    const maxNights = raw === undefined || raw === null ? FreeHosting.MAX_NIGHTS_DEFAULT : raw;
    if (
      !Number.isInteger(maxNights) ||
      (maxNights as number) < FreeHosting.MAX_NIGHTS_MIN ||
      (maxNights as number) > FreeHosting.MAX_NIGHTS_MAX
    ) {
      return Result.fail(new InvalidFreeStayLength(raw));
    }
    return Result.ok(new FreeHosting({ maxNights: maxNights as number, cardRequired: cardRequired === true }));
  }

  get maxNights(): number {
    return this.value.maxNights;
  }

  /** Whether its host asks the traveller for a card verified at the provider, never charged. */
  get cardRequired(): boolean {
    return this.value.cardRequired;
  }

  protected equalsValue(
    a: { maxNights: number; cardRequired: boolean },
    b: { maxNights: number; cardRequired: boolean },
  ): boolean {
    return a.maxNights === b.maxNights && a.cardRequired === b.cardRequired;
  }

  private constructor(value: { maxNights: number; cardRequired: boolean }) {
    super(value);
  }
}
