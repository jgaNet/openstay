import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** Published by Payments when the provider said a booking's payment succeeded: the booking is paid, and Booking keeps that fact. */
export interface BookingPaidPayload {
  bookingId: string;
}

/** What Payments tells other contexts once a booking is paid, in its public words. */
export class BookingPaidIntegrationEvent extends IntegrationEvent<BookingPaidPayload> {}

/**
 * Published by Payments when the host declared a booking's payment paid directly: as far as OpenStay knows the booking is paid,
 * and Booking keeps that fact, which stops its lapse. Nothing is verified by it (docs/adr/0038-direct-payment-declared-by-the-host.md).
 */
export class BookingDeclaredPaidIntegrationEvent extends IntegrationEvent<BookingPaidPayload> {}
