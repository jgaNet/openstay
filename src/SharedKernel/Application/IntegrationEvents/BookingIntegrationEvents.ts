import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * What a host hears of a new booking: the booking and the host it concerns, and nothing else. Booking publishes it; Notifications
 * owes the host a notice of it (ADR 11).
 */
export interface HostBookingPayload {
  bookingId: string;
  hostId: string;
}

/**
 * A booking that is confirmed owes its total: what Payments opens a payment for, and the traveller who pays it (ADR 32). A host
 * hears of it as of any booking; the total is what the traveller owes, in cents. Its listing is what a host or a manager of the
 * listing's organisation is asked about when it refunds the booking (ADR 36).
 */
export interface ConfirmedBookingPayload extends HostBookingPayload {
  listingId: string;
  travellerId: string;
  total: number;
  /** The first night of the stay, as YYYY-MM-DD: the day from which the host of the booking is paid (ADR 37). */
  checkIn: string;
  /** The city's tourist tax the total includes, in cents: the external line of the stay, collected for the host (feature 38). */
  touristTax: number;
}

/**
 * A traveller's booking was confirmed, at once in an instant listing, or by its host's acceptance of a request: its host hears of
 * a new booking (ADR 11), and its traveller owes its total (ADR 32). A booking accepted after its request already told the host
 * owes that host no second notice (ADR 14).
 */
export class BookingConfirmedIntegrationEvent extends IntegrationEvent<ConfirmedBookingPayload> {}

/**
 * A confirmed booking nobody paid by its deadline lapsed, with nobody acting: its nights are free again (ADR 34). Payments hears of
 * it, so that a payment that succeeds for the booking afterwards is refunded in full.
 */
export interface LapsedBookingPayload {
  bookingId: string;
}

export class BookingLapsedIntegrationEvent extends IntegrationEvent<LapsedBookingPayload> {}

/**
 * A confirmed booking's dates were moved by its traveller, while its payment is not yet under way: its first night is now `checkIn`
 * (YYYY-MM-DD). Payments keeps it, so that its host is paid from the day the stay really begins (ADR 37).
 */
export interface MovedBookingPayload {
  bookingId: string;
  checkIn: string;
}

export class BookingDatesChangedIntegrationEvent extends IntegrationEvent<MovedBookingPayload> {}

/** A traveller asked to book a request listing: its host hears of a new request (ADR 11). */
export class BookingRequestedIntegrationEvent extends IntegrationEvent<HostBookingPayload> {}

/**
 * A confirmed booking was cancelled, by its traveller or its host: `refundable` is what the cancellation says is owed back, in cents
 * (ADR 35). Payments hears of it, so that the payment owed for the booking refunds that much, once it is paid.
 */
export interface CancelledBookingPayload {
  bookingId: string;
  refundable: number;
}

export class BookingCancelledIntegrationEvent extends IntegrationEvent<CancelledBookingPayload> {}
