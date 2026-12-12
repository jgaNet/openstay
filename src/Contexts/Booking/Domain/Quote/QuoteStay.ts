import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { DAY_MS, nightsFrom, parseDay } from '@Contexts/Booking/Domain/Night';
import { InvalidDate, InvalidGuests, NoNight } from '@Contexts/Booking/Domain/Search/SearchExceptions';

import { InvalidChildren, InvalidSleepers, MoreChildrenThanGuests } from './QuoteExceptions';

export interface QuoteStayDetails {
  /** The first night, YYYY-MM-DD. */
  checkIn: string;
  /** The day the stay ends, YYYY-MM-DD: the nights are the ones before it. */
  checkOut: string;
  guests: number;
  /** How many of the guests are children: younger than the age the city exempts (feature 91). 0 when none are given. */
  children: number;
  /** How many of the guests sleep, at an event venue (the event-venues storm): 0 when none are given. A home reads none. */
  sleepers: number;
}

/**
 * The stay a quote is asked for, validated as a whole: a check-in and a check-out that are days, the check-out at
 * least one night after the check-in, and a whole number of guests, 1 or more. Its children are a whole number of those
 * guests, 0 or more (feature 91, ADR 90). The listing's limits are not here: they are the listing's, and the quote checks
 * them against its terms.
 */
export class QuoteStay extends ValueObject<QuoteStayDetails> {
  static create(raw: {
    checkIn: unknown;
    checkOut: unknown;
    guests: unknown;
    children?: unknown;
    sleepers?: unknown;
  }): IResult<QuoteStay> {
    const from = parseDay(raw.checkIn);
    if (!from) return Result.fail(new InvalidDate(raw.checkIn));
    const to = parseDay(raw.checkOut);
    if (!to) return Result.fail(new InvalidDate(raw.checkOut));
    if (to.getTime() <= from.getTime()) return Result.fail(new NoNight(raw.checkIn, raw.checkOut));
    if (!Number.isInteger(raw.guests) || (raw.guests as number) < 1) {
      return Result.fail(new InvalidGuests(raw.guests));
    }
    const children = raw.children ?? 0;
    if (!Number.isInteger(children) || (children as number) < 0) return Result.fail(new InvalidChildren(children));
    if ((children as number) > (raw.guests as number)) {
      return Result.fail(new MoreChildrenThanGuests(children as number, raw.guests as number));
    }
    const sleepers = raw.sleepers ?? 0;
    if (!Number.isInteger(sleepers) || (sleepers as number) < 0) return Result.fail(new InvalidSleepers(sleepers));

    return Result.ok(
      new QuoteStay({
        checkIn: raw.checkIn as string,
        checkOut: raw.checkOut as string,
        guests: raw.guests as number,
        children: children as number,
        sleepers: sleepers as number,
      }),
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

  get children(): number {
    return this.value.children;
  }

  /** How many of the guests sleep, at an event venue (the event-venues storm); 0 when none were given. */
  get sleepers(): number {
    return this.value.sleepers;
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
    return (
      a.checkIn === b.checkIn &&
      a.checkOut === b.checkOut &&
      a.guests === b.guests &&
      a.children === b.children &&
      a.sleepers === b.sleepers
    );
  }
}
