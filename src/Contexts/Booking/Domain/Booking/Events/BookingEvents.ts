import { DomainEvent } from '@Architecture/Domain';

/** A traveller's booking of a quote was confirmed: its nights are taken, at the quote's price and policy (ADR 7). */
export interface BookingConfirmedPayload {
  bookingId: string;
  quoteId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
}

export class BookingConfirmedEvent extends DomainEvent<BookingConfirmedPayload> {}
