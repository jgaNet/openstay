import { DomainEvent } from '@Architecture/Domain';

/** A host declared the tourist tax of a listing, per guest and per night, in cents. */
export class TouristTaxDeclaredEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  perGuestPerNight: number;
}> {}
