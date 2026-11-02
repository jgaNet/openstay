import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * A stay was booked and is confirmed at once. Published by Booking in its own words, for the contexts that tell people of it,
 * and for Payments, which opens the payment the stay owes: `total` is what it costs, in cents (ADR 32).
 */
export interface BookingConfirmedPayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
  total: number;
}

/** A stay was requested at a listing in request mode: it waits for its host until `expiresAt`. */
export interface BookingRequestedPayload extends BookingConfirmedPayload {
  expiresAt: string;
}

/** A request waiting for its host was accepted: the booking is confirmed, and owes its total (ADR 32). */
export type BookingAcceptedPayload = BookingConfirmedPayload;

/** A confirmed booking moved to other dates: what it owes is now `total`, the new stay's (ADR 32). */
export interface BookingDatesChangedPayload {
  bookingId: string;
  total: number;
}

export class BookingConfirmedIntegrationEvent extends IntegrationEvent<BookingConfirmedPayload> {}

export class BookingRequestedIntegrationEvent extends IntegrationEvent<BookingRequestedPayload> {}

export class BookingAcceptedIntegrationEvent extends IntegrationEvent<BookingAcceptedPayload> {}

export class BookingDatesChangedIntegrationEvent extends IntegrationEvent<BookingDatesChangedPayload> {}
