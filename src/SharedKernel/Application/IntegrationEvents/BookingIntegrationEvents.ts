import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** What Booking tells other contexts of a new booking or request, in its public words. */
export interface NewBookingPayload {
  bookingId: string;
  listingId: string;
  hostId: string;
  travellerId: string;
  checkIn: string;
  checkOut: string;
}

/** Published by Booking when a traveller's booking was confirmed at once. */
export class BookingConfirmedIntegrationEvent extends IntegrationEvent<NewBookingPayload> {}

/** Published by Booking when a traveller asked to book in request mode and the host has yet to decide. */
export class BookingRequestedIntegrationEvent extends IntegrationEvent<NewBookingPayload> {}
