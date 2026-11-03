import { BookingRefunds } from '@Contexts/Payments/Application/ReadModel/BookingRefund';

/**
 * The refunds of a booking, as its readers are shown them (ADR 36), read from Payments' own store. Null when no payment is owed for the
 * booking, so that no refund is known for it.
 */
export interface IPaymentRefunds {
  refundsOf(bookingId: string): Promise<BookingRefunds | null>;
}
