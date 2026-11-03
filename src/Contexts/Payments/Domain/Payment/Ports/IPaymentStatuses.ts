/**
 * A booking's payment as its traveller and host read it (ADR 32, ADR 33): due, pending, requires_action or paid, with the fee once
 * paid and the action url while the traveller must act.
 */
export interface PaymentStatusView {
  status: 'due' | 'pending' | 'requires_action' | 'paid' | 'declared';
  /** Whether the provider said the payment succeeded: only a paid payment is verified; a declared one never is (feature 36). */
  verified: boolean;
  amount: number;
  fee: number;
  actionUrl?: string;
  /** What the provider refunded so far, in cents (ADR 35). */
  refunded: number;
  /** Where the refund is: none, owed, requested (pending at the provider) or refunded (ADR 35). */
  refundStatus: 'none' | 'owed' | 'requested' | 'refunded';
  /** Whether a dispute the provider opened on the payment is still open: its payout waits for it (feature 39). */
  disputed: boolean;
  /** The outcome of the latest dispute the provider closed on the payment, once one is closed (feature 39). */
  dispute?: { outcome: 'won' | 'lost' };
}

/**
 * Payments' answer to the other contexts about a booking's payment (ADR 32). Booking asks it through a port of its own, and this is
 * the read model it is answered from. Null when no payment is owed for the booking.
 */
export interface IPaymentStatuses {
  statusOf(bookingId: string): Promise<PaymentStatusView | null>;
}
