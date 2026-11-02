import { Exception, NotAllowedException } from '@Architecture/Domain';

const SERVICE = 'Pricing';

/** The fee is refused when the guests it includes are not a whole number from 1 to 20, or its fee not a whole number of cents, 0 or more. */
export class ExtraGuestFeeInvalid extends Exception {
  constructor({ fromGuests, perGuestPerNight }: { fromGuests: unknown; perGuestPerNight: unknown }) {
    super({
      service: SERVICE,
      type: 'ExtraGuestFeeInvalid',
      message:
        'The extra-guest fee includes from 1 to 20 guests, as a whole number, and costs a whole number of cents per guest per night, 0 or more',
      context: { fromGuests, perGuestPerNight },
    });
  }
}

/** Only the listing's host, or a manager of its organisation, prices it. */
export class ListingNotPriceable extends NotAllowedException {
  constructor({ listingId }: { listingId: string }) {
    super(SERVICE, 'Only the host of this listing, or a manager of its organisation, sets its prices', { listingId });
  }
}
