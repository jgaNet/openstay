/** Where a booking's payment stands: due until paid, under way with the provider, waiting for the traveller's action, or paid. */
export type BookingPaymentStatus = 'due' | 'pending' | 'requires_action' | 'paid' | 'declared';

/**
 * A booking's payment, as Booking shows it: its status, what it is for, and the fee the provider charged once paid, in cents.
 * While the provider waits for the traveller's action, `actionUrl` is where they act (docs/adr/0030-strong-authentication.md).
 */
export interface BookingPayment {
  status: BookingPaymentStatus;
  /** Whether the provider said the payment succeeded. A payment declared paid by its host is never verified. */
  verified: boolean;
  amount: number;
  fee: number;
  /** What the provider refunded so far, in cents. */
  refunded: number;
  /** Where the refund of the payment stands (owed, pending or refunded); absent while none is owed. */
  refund?: 'owed' | 'pending' | 'refunded';
  actionUrl?: string;
  /** Whether the traveller's bank took the payment back and the dispute is still open (docs/adr/0041-disputes.md). */
  disputed: boolean;
  /** How the dispute closed, once it did: `won`, or `lost` (the disputed amount is gone). Absent while open or none was made. */
  dispute?: { outcome: 'won' | 'lost' };
}

/**
 * A booking's payment, a fact Payments owns, asked through a port Booking owns: the adapter over Payments' read model
 * sits in Booking's Infrastructure. A request still waiting owes nothing yet, so it has no payment.
 */
export interface IPaymentStatus {
  paymentOf(bookingId: string): Promise<BookingPayment | undefined>;
}
