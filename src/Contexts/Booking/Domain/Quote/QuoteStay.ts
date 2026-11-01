import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DAY_MS, nightsFrom, parseDay } from '@Contexts/Booking/Domain/Night';
import { InvalidDate, InvalidGuests, NoNight } from '@Contexts/Booking/Domain/Search/SearchExceptions';

export interface QuoteStayDetails {
  /** The first night, YYYY-MM-DD. */
  checkIn: string;
  /** The day the stay ends, YYYY-MM-DD: the nights are the ones before it. */
  checkOut: string;
  guests: number;
}

/**
 * The stay a quote is asked for, validated as a whole: a check-in and a check-out that are days, the check-out at
 * least one night after the check-in, and a whole number of guests, 1 or more. The listing's limits are not here:
 * they are the listing's, and the quote checks them against its terms.
 */
export class QuoteStay extends ValueObject<QuoteStayDetails> {
  static create(raw: { checkIn: unknown; checkOut: unknown; guests: unknown }): IResult<QuoteStay> {
    const from = parseDay(raw.checkIn);
    if (!from) return Result.fail(new InvalidDate(raw.checkIn));
    const to = parseDay(raw.checkOut);
    if (!to) return Result.fail(new InvalidDate(raw.checkOut));
    if (to.getTime() <= from.getTime()) return Result.fail(new NoNight(raw.checkIn, raw.checkOut));
    if (!Number.isInteger(raw.guests) || (raw.guests as number) < 1) {
      return Result.fail(new InvalidGuests(raw.guests));
    }

    return Result.ok(
      new QuoteStay({ checkIn: raw.checkIn as string, checkOut: raw.checkOut as string, guests: raw.guests as number }),
    );
  }

  get checkIn(): string {
    return this.value.checkIn;
  }

  get checkOut(): string {
    return this.value.checkOut;
  }

  get guests(): number {
    return this.value.guests;
  }

  /** The number of nights of the stay: from the check-in up to the check-out. */
  get nights(): number {
    const from = parseDay(this.value.checkIn) as Date;
    const to = parseDay(this.value.checkOut) as Date;
    return (to.getTime() - from.getTime()) / DAY_MS;
  }

  /** Each night of the stay, written YYYY-MM-DD, in date order. */
  get nightList(): string[] {
    return nightsFrom(parseDay(this.value.checkIn) as Date, this.nights);
  }

  protected equalsValue(a: QuoteStayDetails, b: QuoteStayDetails): boolean {
    return a.checkIn === b.checkIn && a.checkOut === b.checkOut && a.guests === b.guests;
  }
}
