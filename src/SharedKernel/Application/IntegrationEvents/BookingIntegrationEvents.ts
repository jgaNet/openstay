import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** What any context hears of a new booking or request: who it concerns, and nothing it would have to ask back. */
export interface NewBookingPayload {
  bookingId: string;
  hostId: string;
  travellerId: string;
  listingId: string;
  checkIn: string;
  checkOut: string;
}

/** Booking: a traveller booked a stay and it is confirmed at once. Not published when a request is accepted. */
export class BookingConfirmedIntegrationEvent extends IntegrationEvent<NewBookingPayload> {}

/** Booking: a traveller asked to book a stay; its host decides before `expiresAt`. */
export class BookingRequestedIntegrationEvent extends IntegrationEvent<NewBookingPayload & { expiresAt: string }> {}
