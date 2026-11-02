/** Where a booking's payment stands: due until paid, under way with the provider, waiting for the traveller's action, or paid. */
export type BookingPaymentStatus = 'due' | 'pending' | 'requires_action' | 'paid';

/**
 * A booking's payment, as Booking shows it: its status, what it is for, and the fee the provider charged once paid, in cents.
 * While the provider waits for the traveller's action, `actionUrl` is where they act (docs/adr/0030-strong-authentication.md).
 */
export interface BookingPayment {
  status: BookingPaymentStatus;
  amount: number;
  fee: number;
  actionUrl?: string;
}

/**
 * A booking's payment, a fact Payments owns, asked through a port Booking owns: the adapter over Payments' read model
 * sits in Booking's Infrastructure. A request still waiting owes nothing yet, so it has no payment.
 */
export interface IPaymentStatus {
  paymentOf(bookingId: string): Promise<BookingPayment | undefined>;
}
