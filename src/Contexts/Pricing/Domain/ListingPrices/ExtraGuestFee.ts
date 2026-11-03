import { IResult, Result, ValueObject } from '@Architecture/Domain';

import { InvalidExtraGuestFee } from '@Contexts/Pricing/Domain/ListingPrices/PricingExceptions';

/** The fee for the guests above the ones the price includes, as the host gives it. */
export interface ExtraGuestFeeFields {
  /** How many guests the price includes: 1 to 20. */
  fromGuests: number;
  /** Cents per guest above `fromGuests` and per night: 0 or more. */
  perGuestPerNight: number;
}

/**
 * The fee a host asks for each guest above the ones the price includes, per night. A fee of 0 is a fee that asks nothing:
 * the quote shows no line for it.
 */
export class ExtraGuestFee extends ValueObject<ExtraGuestFeeFields> {
  static readonly MAX_FROM_GUESTS = 20;

  static create(raw: ExtraGuestFeeFields): IResult<ExtraGuestFee> {
    const { fromGuests, perGuestPerNight } = raw;
    const valid =
      Number.isSafeInteger(fromGuests) &&
      fromGuests >= 1 &&
      fromGuests <= ExtraGuestFee.MAX_FROM_GUESTS &&
      Number.isSafeInteger(perGuestPerNight) &&
      perGuestPerNight >= 0;
    if (!valid) return Result.fail(new InvalidExtraGuestFee());
    return Result.ok(new ExtraGuestFee({ fromGuests, perGuestPerNight }));
  }

  /** Rebuilds the fee from storage: throws on corrupted data. */
  static fromSnapshot(fields: ExtraGuestFeeFields): ExtraGuestFee {
    const fee = ExtraGuestFee.create(fields);
    if (fee.isFailure()) throw new Error('The stored extra guest fee is corrupted');
    return fee.data;
  }

  private constructor(fields: ExtraGuestFeeFields) {
    super(fields);
  }

  get details(): ExtraGuestFeeFields {
    return this.value;
  }

  protected equalsValue(a: ExtraGuestFeeFields, b: ExtraGuestFeeFields): boolean {
    return a.fromGuests === b.fromGuests && a.perGuestPerNight === b.perGuestPerNight;
  }
}
