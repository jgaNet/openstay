import { DomainEvent } from '@Architecture/Domain';

/** A traveller's booking was confirmed: its nights are taken, and it keeps the lines and policy of its quote. */
export class BookingConfirmedEvent extends DomainEvent<{
  bookingId: string;
  quoteId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
}> {}
