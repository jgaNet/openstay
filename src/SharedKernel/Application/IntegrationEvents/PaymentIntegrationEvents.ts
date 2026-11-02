import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** What Booking hears of a payment: the booking that is now paid, and nothing else (ADR 32). Booking keeps "paid" as its own fact. */
export interface BookingPaidPayload {
  bookingId: string;
}

/** The provider confirmed the payment of a booking's total: the booking is paid, and its status does not change (ADR 32). */
export class BookingPaidIntegrationEvent extends IntegrationEvent<BookingPaidPayload> {}
