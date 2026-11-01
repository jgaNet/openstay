import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** A stay was booked and is confirmed at once. Published by Booking in its own words, for the contexts that tell people of it. */
export interface BookingConfirmedPayload {
  bookingId: string;
  listingId: string;
  travellerId: string;
  hostId: string;
  checkIn: string;
  checkOut: string;
}

/** A stay was requested at a listing in request mode: it waits for its host until `expiresAt`. */
export interface BookingRequestedPayload extends BookingConfirmedPayload {
  expiresAt: string;
}

export class BookingConfirmedIntegrationEvent extends IntegrationEvent<BookingConfirmedPayload> {}

export class BookingRequestedIntegrationEvent extends IntegrationEvent<BookingRequestedPayload> {}
