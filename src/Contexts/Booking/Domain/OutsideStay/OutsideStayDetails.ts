import { IResult, Result, ValueObject } from '@Architecture/Domain';
import { Currency, CurrencyCode } from '@SharedKernel/Domain/Money';

import { isOutsideChannel, OutsideChannel } from './OutsideChannel';
import {
  InvalidOutsideAmount,
  InvalidOutsideChannel,
  InvalidOutsideGuestName,
  InvalidOutsideGuests,
  InvalidOutsideNotes,
  OutsideAmountWithoutCurrency,
} from './OutsideStayExceptions';

/** What a host says of a stay taken elsewhere: each field null until said (the outside-stays storm). */
export interface OutsideStayFields {
  channel: OutsideChannel | null;
  guestName: string | null;
  guests: number | null;
  /** In the minor unit of `currency`. */
  amount: number | null;
  currency: CurrencyCode | null;
  notes: string | null;
}

export const NO_DETAILS: OutsideStayFields = {
  channel: null,
  guestName: null,
  guests: null,
  amount: null,
  currency: null,
  notes: null,
};

const KEYS = ['channel', 'guestName', 'guests', 'amount', 'currency', 'notes'] as const;

/** The most an amount may be, in a minor unit: a million in the major one. */
export const OUTSIDE_AMOUNT_MAX = 100_000_000;

/**
 * The fields a host gives when recording or completing a stay taken elsewhere (the outside-stays storm). Every field is optional: one left
 * out keeps what the stay has, one given as null clears it, and one given is validated by its own rule and refused by its name. A guest's
 * name and the notes are trimmed; an empty one is no name.
 */
export class OutsideStayDetails extends ValueObject<Partial<OutsideStayFields>> {
  static create(raw: Partial<Record<(typeof KEYS)[number], unknown>>): IResult<OutsideStayDetails> {
    const given: Partial<OutsideStayFields> = {};

    if (raw.channel !== undefined) {
      if (raw.channel !== null && !isOutsideChannel(raw.channel))
        return Result.fail(new InvalidOutsideChannel(raw.channel));
      given.channel = raw.channel;
    }
    if (raw.guestName !== undefined) {
      if (raw.guestName !== null && typeof raw.guestName !== 'string')
        return Result.fail(new InvalidOutsideGuestName());
      const name = raw.guestName === null ? '' : raw.guestName.trim();
      if (name.length > 100) return Result.fail(new InvalidOutsideGuestName());
      given.guestName = name === '' ? null : name;
    }
    if (raw.guests !== undefined) {
      const guests = raw.guests;
      if (guests !== null && (typeof guests !== 'number' || !Number.isInteger(guests) || guests < 1 || guests > 50))
        return Result.fail(new InvalidOutsideGuests(guests));
      given.guests = guests;
    }
    if (raw.amount !== undefined) {
      const amount = raw.amount;
      if (
        amount !== null &&
        (typeof amount !== 'number' || !Number.isInteger(amount) || amount < 0 || amount > OUTSIDE_AMOUNT_MAX)
      )
        return Result.fail(new InvalidOutsideAmount(amount));
      given.amount = amount;
    }
    if (raw.currency !== undefined) {
      if (raw.currency === null) given.currency = null;
      else {
        const currency = Currency.create(raw.currency);
        if (currency.isFailure()) return Result.fail(currency.error);
        given.currency = currency.data.code;
      }
    }
    if (raw.notes !== undefined) {
      if (raw.notes !== null && typeof raw.notes !== 'string') return Result.fail(new InvalidOutsideNotes());
      const notes = raw.notes === null ? '' : raw.notes.trim();
      if (notes.length > 2000) return Result.fail(new InvalidOutsideNotes());
      given.notes = notes === '' ? null : notes;
    }
    return Result.ok(new OutsideStayDetails(given));
  }

  /** The fields as they are once these are given over `fields`; an amount left with no currency is refused. */
  over(fields: OutsideStayFields): IResult<OutsideStayFields> {
    const merged = { ...fields, ...this.value };
    if (merged.amount !== null && merged.currency === null) return Result.fail(new OutsideAmountWithoutCurrency());
    return Result.ok(merged);
  }

  protected equalsValue(a: Partial<OutsideStayFields>, b: Partial<OutsideStayFields>): boolean {
    return KEYS.every(key => a[key] === b[key]);
  }
}
