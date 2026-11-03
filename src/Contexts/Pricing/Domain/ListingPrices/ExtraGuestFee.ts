import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidExtraGuestFee, InvalidExtraGuestsFrom } from './PricingExceptions';

export interface ExtraGuestFeeDetails {
  /** The guests the listing's price includes: a stay above this many guests pays the fee for each guest above it. */
  fromGuests: number;
  /** The fee for each guest above `fromGuests`, for each night, in cents. */
  perGuestPerNight: number;
}

/**
 * The extra guest fee of a listing, validated as a whole: how many guests its price includes, from 1 to 20, and a fee in
 * whole cents, 0 or more, for each guest above them and each night. A fee of 0 charges nothing. Until its host sets it
 * a listing has none.
 */
export class ExtraGuestFee extends ValueObject<ExtraGuestFeeDetails> {
  static readonly GUESTS_MIN = 1;
  static readonly GUESTS_MAX = 20;

  static create(raw: { fromGuests: unknown; perGuestPerNight: unknown }): IResult<ExtraGuestFee> {
    if (!isGuests(raw.fromGuests)) return Result.fail(new InvalidExtraGuestsFrom(raw.fromGuests));
    if (!Number.isInteger(raw.perGuestPerNight) || (raw.perGuestPerNight as number) < 0) {
      return Result.fail(new InvalidExtraGuestFee(raw.perGuestPerNight));
    }
    return Result.ok(
      new ExtraGuestFee({ fromGuests: raw.fromGuests as number, perGuestPerNight: raw.perGuestPerNight as number }),
    );
  }

  get fromGuests(): number {
    return this.value.fromGuests;
  }

  get perGuestPerNight(): number {
    return this.value.perGuestPerNight;
  }

  protected equalsValue(a: ExtraGuestFeeDetails, b: ExtraGuestFeeDetails): boolean {
    return a.fromGuests === b.fromGuests && a.perGuestPerNight === b.perGuestPerNight;
  }
}

function isGuests(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= ExtraGuestFee.GUESTS_MIN &&
    (value as number) <= ExtraGuestFee.GUESTS_MAX
  );
}
