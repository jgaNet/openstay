import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/** Published by Payments when the provider said a booking's payment succeeded: the booking is paid, and Booking keeps that fact. */
export interface BookingPaidPayload {
  bookingId: string;
}

/** What Payments tells other contexts once a booking is paid, in its public words. */
export class BookingPaidIntegrationEvent extends IntegrationEvent<BookingPaidPayload> {}
