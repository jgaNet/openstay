import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { JourneyPartyInput, JourneyPartyValue } from './DTOs';
import { InvalidJourneyParty } from './JourneyExceptions';

/** Who travels: one adult or more, and zero children or more (none when not said), in whole numbers. */
export class JourneyParty extends ValueObject<JourneyPartyValue> {
  static readonly MIN_ADULTS = 1;

  private constructor(value: JourneyPartyValue) {
    super(value);
  }

  static create(input: JourneyPartyInput): IResult<JourneyParty> {
    const adults = input.adults;
    const children = input.children ?? 0;
    if (!Number.isInteger(adults) || adults < JourneyParty.MIN_ADULTS || !Number.isInteger(children) || children < 0) {
      return Result.fail(new InvalidJourneyParty(adults, children));
    }
    return Result.ok(new JourneyParty({ adults, children }));
  }

  protected equalsValue(a: JourneyPartyValue, b: JourneyPartyValue): boolean {
    return a.adults === b.adults && a.children === b.children;
  }
}
