import { DomainEvent } from '@Architecture/Domain';

/** A host set how the bookings of a listing are confirmed: at once (instant) or by the host's decision (request). */
export class BookingModeSetEvent extends DomainEvent<{
  listingId: string;
  hostId: string;
  mode: string;
}> {}
