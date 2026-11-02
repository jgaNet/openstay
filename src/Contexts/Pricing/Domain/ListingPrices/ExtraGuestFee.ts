import { IResult, Result } from '@Architecture/Domain';

import { ExtraGuestFeeInvalid } from '@Contexts/Pricing/Domain/ListingPrices/ExtraGuestFeeExceptions';

/** The fee of a listing: the guests its price includes, and what each guest above them costs per night, in cents. */
export interface ExtraGuestFeeFields {
  fromGuests: number;
  perGuestPerNight: number;
}

/** The fewest guests a price may include, and the most (docs/adr/0043-the-extra-guest-fee.md). */
export const MIN_FROM_GUESTS = 1;
export const MAX_FROM_GUESTS = 20;

/**
 * Checks a fee: `fromGuests` a whole number of guests from 1 to 20, `perGuestPerNight` a whole number of cents, 0 or more.
 * Zero is a fee that charges nothing, so it is allowed; it has no line on a quote.
 */
export function extraGuestFeeOf({ fromGuests, perGuestPerNight }: ExtraGuestFeeFields): IResult<ExtraGuestFeeFields> {
  const guestsValid = Number.isInteger(fromGuests) && fromGuests >= MIN_FROM_GUESTS && fromGuests <= MAX_FROM_GUESTS;
  const feeValid = Number.isInteger(perGuestPerNight) && perGuestPerNight >= 0;
  if (!guestsValid || !feeValid) return Result.fail(new ExtraGuestFeeInvalid({ fromGuests, perGuestPerNight }));
  return Result.ok({ fromGuests, perGuestPerNight });
}
