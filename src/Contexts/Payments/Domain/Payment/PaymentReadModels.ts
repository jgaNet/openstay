/**
 * Where a booking's payment is: `due` until it is paid, `pending` while a payment is under way at the provider, `requires_action`
 * while the traveller must act at the bank (strong authentication), `paid` once the provider says it is. `declared` is a payment the
 * host says was paid directly, outside OpenStay: it is never verified, and the provider never moves it (ADR 40).
 */
export type PaymentStatus = 'due' | 'pending' | 'requires_action' | 'paid' | 'declared';

/**
 * Where a refund of a payment is: `owed` until it is asked of the provider, `pending` while the provider refunds it, `refunded`
 * once the provider says so. A refund is never more than what was paid, and is the amount a lapse or a cancellation owes back (ADR 34,
 * ADR 35).
 */
export type RefundStatus = 'owed' | 'pending' | 'refunded';

/**
 * How a dispute the traveller's bank opened ended: `won` lets the payout go ahead, `lost` takes the disputed amount out of the host's
 * money (ADR 43).
 */
export type DisputeOutcome = 'won' | 'lost';

/**
 * A booking's payment as a screen reads it: the amount the booking owes, the status, and the fee the provider took (0 until paid).
 * `actionUrl` is the page the traveller acts on, present only while the payment requires the traveller's action.
 */
export interface PaymentView {
  id: string;
  bookingId: string;
  status: PaymentStatus;
  amount: number;
  fee: number;
  actionUrl?: string;
  /** When the payment is due by, an ISO instant; present once the booking is confirmed (ADR 34). */
  dueBy?: string;
  /** What has been refunded to the traveller so far, in cents; 0 until the provider says a refund was made (ADR 35). */
  refunded: number;
  /** The refund owed for the payment, when one is: its amount, and where it is (ADR 35). */
  refund?: { amount: number; status: RefundStatus };
  /** True only when the provider said the payment succeeded: a payment declared directly is never verified (ADR 40). */
  verified: boolean;
  /** True while the traveller's bank disputes the payment: its payout is held until the dispute closes (ADR 43). */
  disputed: boolean;
  /** How the last dispute closed, once one has; absent while none has, or while one is open (ADR 43). */
  dispute?: { outcome: DisputeOutcome };
}

/**
 * One refund of a booking as a screen reads it: its amount in cents, why it was given and by whom (`by` is null for the one a
 * cancellation or a lapse owes), where it is, and when it was owed (ADR 36).
 */
export interface RefundView {
  id: string;
  amount: number;
  reason: string | null;
  by: string | null;
  status: RefundStatus;
  at: string;
}

/** The refunds of a booking, with the parties that may read them: the traveller, and the listing the booking is at (ADR 36). */
export interface BookingRefundsView {
  bookingId: string;
  travellerId: string;
  listingId: string | null;
  /** Oldest first. */
  refunds: RefundView[];
}

/**
 * The refund a claim decided for the traveller owes or has been paid, as the claim shows it: the amount refunded for it, in cents,
 * and where it is (request 72, ADR 75). A claim with no refund has none: the view is then absent, not zero.
 */
export interface ClaimRefundView {
  claimId: string;
  amount: number;
  status: RefundStatus;
}

/**
 * What paying answers: the provider's payment id and the page the traveller pays on, as the provider gave them. `actionUrl` is
 * present only while the payment requires the traveller's action, and it is the page to act on then (ADR 33).
 */
export interface PaymentOffer {
  paymentId: string;
  payUrl: string;
  actionUrl?: string;
}
