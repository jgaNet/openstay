import { IResult } from '@Architecture/Domain';

/** The extra-guest fee of a listing as Pricing set it: the guests it includes and the fee per extra guest per night. */
export interface ExtraGuestFeeCopy {
  fromGuests: number;
  perGuestPerNight: number;
}

/**
 * Listings' copy of the extra-guest fee Pricing owns, kept for its own read side so that a listing shows its fee without
 * importing Pricing (docs/adr/0043-the-extra-guest-fee.md). The copy is written only from Pricing's published event.
 */
export interface IExtraGuestFeeCopies {
  /** Stores the fee of the listing, replacing the one it had. */
  record(listingId: string, fee: ExtraGuestFeeCopy): Promise<IResult<unknown>>;
}
