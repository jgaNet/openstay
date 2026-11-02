import { DomainEvent } from '@Architecture/Domain';

/** A host, or a manager of the listing's organisation, set the extra-guest fee of a listing: the fact, with its terms. */
export class ExtraGuestFeeSetEvent extends DomainEvent<{
  listingId: string;
  fromGuests: number;
  perGuestPerNight: number;
}> {}
