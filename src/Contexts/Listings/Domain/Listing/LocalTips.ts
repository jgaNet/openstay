import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidLocalTips } from './ListingExceptions';

/** The longest local tips, in characters. */
export const LOCAL_TIPS_MAX = 4000;

/**
 * The host's local tips: restaurants, bakeries, transport, what to see nearby, practical advice. Private, as the arrival instructions
 * are (they can tell where the home is exactly, ADR 115): only the host side reads them, and the traveller of a paid booking with the
 * arrival instructions, from the day before the arrival. Text of 1 to 4,000 characters once trimmed; anything else is refused by name.
 */
export class LocalTips extends ValueObject<{ text: string }> {
  static create(raw: unknown): IResult<LocalTips> {
    if (typeof raw !== 'string') return Result.fail(new InvalidLocalTips());
    const text = raw.trim();
    if (text.length < 1 || text.length > LOCAL_TIPS_MAX) return Result.fail(new InvalidLocalTips());
    return Result.ok(new LocalTips({ text }));
  }

  get text(): string {
    return this.value.text;
  }

  protected equalsValue(a: { text: string }, b: { text: string }): boolean {
    return a.text === b.text;
  }
}
