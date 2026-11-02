/** A booking's payment, as a screen or another context reads it: its status, what it is for, and the fee once paid. */
export interface PaymentView {
  id: string;
  bookingId: string;
  status: string;
  amount: number;
  /** The provider's fee in cents: 0 until the provider says the payment succeeded. */
  fee: number;
  /** Where the newest refund of the booking stands (owed, pending or refunded); null while none is made. */
  refund: string | null;
  /** What the provider refunded so far, in cents: the refunds it says succeeded, all of them together. */
  refunded: number;
  /** Where the traveller acts while the provider waits for it (strong authentication); null otherwise. */
  actionUrl: string | null;
  /** Whether the traveller's bank took the payment back and the dispute is still open (docs/adr/0041-disputes.md). */
  disputed: boolean;
  /** How the dispute closed, won or lost; null while it is open, or when none was made. */
  disputeOutcome: 'won' | 'lost' | null;
}

/** One refund of a booking, as a screen reads it: `by` is the account that refunded, null for the cancellation's or lapse's. */
export interface RefundView {
  id: string;
  amount: number;
  reason: string;
  by: string | null;
  status: string;
  at: string;
}

/** The refunds of a booking, with who may read them: its traveller, and who acts for its listing. Oldest refund first. */
export interface BookingRefunds {
  travellerId: string;
  listingId: string;
  refunds: RefundView[];
}

/**
 * What Payments reads of payments, answered from committed rows. It is a port of Payments' Domain, so that another context's
 * Infrastructure may answer its own port from it, and read models only: never a payment, which is written, not read.
 */
export interface IPaymentQueries {
  /** The payment of this booking, or undefined when it owes none (a request still waiting owes nothing yet). */
  ofBooking(bookingId: string): Promise<PaymentView | undefined>;
  /** The refunds of this booking, or undefined when it has no payment. */
  refundsOfBooking(bookingId: string): Promise<BookingRefunds | undefined>;
}
