import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidArrivalInstructions } from './ListingExceptions';

/** The longest arrival instructions, in characters. */
export const ARRIVAL_INSTRUCTIONS_MAX = 2000;

/**
 * What a traveller needs to get in: the address details, the keys or the code, whom to call. Private: only the host side reads them,
 * and the traveller of a paid booking from the day before the arrival. Text of 1 to 2,000 characters once trimmed; anything else is
 * refused by name.
 */
export class ArrivalInstructions extends ValueObject<{ text: string }> {
  static create(raw: unknown): IResult<ArrivalInstructions> {
    if (typeof raw !== 'string') return Result.fail(new InvalidArrivalInstructions());
    const text = raw.trim();
    if (text.length < 1 || text.length > ARRIVAL_INSTRUCTIONS_MAX) return Result.fail(new InvalidArrivalInstructions());
    return Result.ok(new ArrivalInstructions({ text }));
  }

  get text(): string {
    return this.value.text;
  }

  protected equalsValue(a: { text: string }, b: { text: string }): boolean {
    return a.text === b.text;
  }
}
