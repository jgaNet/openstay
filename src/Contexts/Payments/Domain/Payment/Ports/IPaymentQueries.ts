/** A booking's payment, as a screen or another context reads it: its status, what it is for, and the fee once paid. */
export interface PaymentView {
  id: string;
  bookingId: string;
  status: string;
  amount: number;
  /** The provider's fee in cents: 0 until the provider says the payment succeeded. */
  fee: number;
  /** Where the refund stands (owed, pending or refunded); null while none is owed. */
  refund: string | null;
  /** What the provider refunded so far, in cents. */
  refunded: number;
  /** Where the traveller acts while the provider waits for it (strong authentication); null otherwise. */
  actionUrl: string | null;
}

/**
 * What Payments reads of payments, answered from committed rows. It is a port of Payments' Domain, so that another context's
 * Infrastructure may answer its own port from it, and read models only: never a payment, which is written, not read.
 */
export interface IPaymentQueries {
  /** The payment of this booking, or undefined when it owes none (a request still waiting owes nothing yet). */
  ofBooking(bookingId: string): Promise<PaymentView | undefined>;
}
