import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** A booking's payment was made at the provider: the booking is paid, and its status does not change (ADR 32). */
export interface BookingPaidPayload {
  bookingId: string;
}

/** Published by Payments in its own words; Booking keeps "paid" as a fact of its own from it. */
export class BookingPaidIntegrationEvent extends IntegrationEvent<BookingPaidPayload> {}

/**
 * A host declared the booking paid directly, outside OpenStay: Booking keeps "paid" as a fact of its own, so that the lapse stops, as
 * for BookingPaid. The payment is never verified by OpenStay, and the booking's status does not change (ADR 40).
 */
export class BookingDeclaredPaidIntegrationEvent extends IntegrationEvent<BookingPaidPayload> {}
