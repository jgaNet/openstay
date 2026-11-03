import { BookingPaymentStatus } from '@Contexts/Booking/Application/ReadModel/BookingPayment';

/**
 * A booking's payment, as Booking shows it: asked of Payments in Booking's own words, through this port, and answered from
 * Payments' read model (ADR 32). Null when no payment is owed, which is a request still waiting for its host.
 */
export interface IPaymentStatus {
  statusOf(bookingId: string): Promise<BookingPaymentStatus | null>;
}
