/**
 * A booking's payment as its traveller and host read it (ADR 32, ADR 33): `due` for the booking's total until it is paid, `pending` while a
 * payment is under way at the provider, `requires_action` while the traveller must act at `actionUrl`, `paid` once the provider said so.
 * `fee` is what the provider charged for that payment, given as it gave it, and is 0 until it is paid. `refunded` is what the provider
 * refunded so far, in cents (ADR 35).
 */
export interface BookingPayment {
  /** `declared` is a total the host says was paid directly: it is never verified (feature 36). */
  status: 'due' | 'pending' | 'requires_action' | 'paid' | 'declared';
  /** Whether the provider said the payment succeeded: only a paid payment is verified (feature 36). */
  verified: boolean;
  /** Whether a dispute the traveller's bank opened on the payment is still open: its payout waits for it (feature 39). */
  disputed: boolean;
  /** The outcome of the dispute once the provider closed it, won or lost (feature 39). */
  dispute?: { outcome: 'won' | 'lost' };
  amount: number;
  fee: number;
  refunded: number;
  actionUrl?: string;
  /** When the payment is due, ISO 8601: Booking's deadline for a confirmed booking, given with the payment (ADR 34). */
  dueBy?: string;
}

/** Where a payment's refund stands at Payments: none, owed, requested (pending at the provider) or refunded (ADR 35). */
export type PaymentRefundStatus = 'none' | 'owed' | 'requested' | 'refunded';

/** The payment as Payments says it, with where its refund stands: Booking shows the refund of a cancelled booking from it (ADR 35). */
export interface BookingPaymentStatus extends BookingPayment {
  refundStatus: PaymentRefundStatus;
}
