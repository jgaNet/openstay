import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * What a host hears of a new booking: the booking and the host it concerns, and nothing else. Booking publishes it; Notifications
 * owes the host a notice of it (ADR 11).
 */
export interface HostBookingPayload {
  bookingId: string;
  hostId: string;
}

/** A traveller's booking was confirmed at once, in an instant listing: its host hears of a new booking (ADR 11). */
export class BookingConfirmedIntegrationEvent extends IntegrationEvent<HostBookingPayload> {}

/** A traveller asked to book a request listing: its host hears of a new request (ADR 11). */
export class BookingRequestedIntegrationEvent extends IntegrationEvent<HostBookingPayload> {}
