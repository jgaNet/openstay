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

/**
 * What Booking tells other contexts of a booking it confirmed: the same facts, and the total it owes, in cents, of which
 * `touristTax` is the tourist tax the city asks for.
 */
export interface ConfirmedBookingPayload extends NewBookingPayload {
  total: number;
  touristTax: number;
}

/**
 * Published by Booking when a booking is confirmed: a traveller's booking confirmed at once, or a request its host
 * accepted. The booking owes its total from then on (docs/adr/0029).
 */
export class BookingConfirmedIntegrationEvent extends IntegrationEvent<ConfirmedBookingPayload> {}

/** Published by Booking when a traveller asked to book in request mode and the host has yet to decide. */
export class BookingRequestedIntegrationEvent extends IntegrationEvent<NewBookingPayload> {}

/**
 * Published by Booking when a confirmed booking nobody paid lapsed at its deadline: its nights are free again, and a payment
 * that arrives for it is refunded (docs/adr/0032).
 */
export class BookingLapsedIntegrationEvent extends IntegrationEvent<NewBookingPayload> {}

/**
 * What Booking tells other contexts of a booking it cancelled: the same facts, and what the cancellation owes back, in cents, of which
 * `refundableTax` is the tourist tax.
 */
export interface CancelledBookingPayload extends NewBookingPayload {
  refundable: number;
  refundableTax: number;
}

/**
 * Published by Booking when a confirmed booking was cancelled: the booking says what is refundable, and a payment made for it
 * is given back that much through the provider (docs/adr/0033).
 */
export class BookingCancelledIntegrationEvent extends IntegrationEvent<CancelledBookingPayload> {}
