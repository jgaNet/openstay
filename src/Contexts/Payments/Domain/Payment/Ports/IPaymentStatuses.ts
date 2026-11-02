/** A booking's payment as its traveller and host read it (ADR 32): due, pending or paid, with the fee once paid. */
export interface PaymentStatusView {
  status: 'due' | 'pending' | 'paid';
  amount: number;
  fee: number;
}

/**
 * Payments' answer to the other contexts about a booking's payment (ADR 32). Booking asks it through a port of its own, and this is
 * the read model it is answered from. Null when no payment is owed for the booking.
 */
export interface IPaymentStatuses {
  statusOf(bookingId: string): Promise<PaymentStatusView | null>;
}
