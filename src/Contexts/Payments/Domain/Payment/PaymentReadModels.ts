/**
 * Where a booking's payment is: `due` until it is paid, `pending` while a payment is under way at the provider, `requires_action`
 * while the traveller must act at the bank (strong authentication), `paid` once the provider says it is. `declared` is a payment the
 * host says was paid directly, outside Port Ouvert: it is never verified, and the provider never moves it (ADR 40).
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
  /** The currency of the amount, the fee and the refunds: the booking's, ISO 4217 (ADR 86). */
  currency: string;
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
  /** The proof of a direct transfer the traveller sent, or null while none was (feature 73). Never makes the payment verified. */
  transfer: TransferView | null;
}

/**
 * One refund of a booking as a screen reads it: its amount in cents, why it was given and by whom (`by` is null for the one a
 * cancellation or a lapse owes), where it is, and when it was owed (ADR 36).
 */
export interface RefundView {
  id: string;
  amount: number;
  /** The currency of the refund: its payment's, ISO 4217 (ADR 86). */
  currency: string;
  reason: string | null;
  by: string | null;
  status: RefundStatus;
  at: string;
}

/** What a refund of a booking may still take, read to prepare one (ADR 100): the payment's state the preview and its digest bind. */
export interface RefundableView {
  bookingId: string;
  travellerId: string;
  listingId: string | null;
  status: PaymentStatus;
  currency: string;
  /** What a refund may still take, in cents: what is left of what was paid, less the card fee the provider keeps. */
  refundable: number;
}

/**
 * The intention of a refund, prepared for whoever may refund (ADR 100): the amount asked, what is refundable now, what would remain
 * after, and the digest that binds an approval to the amount and to the payment's state as previewed.
 */
export interface RefundPreviewView {
  bookingId: string;
  amount: number;
  currency: string;
  refundable: number;
  remainingAfter: number;
  digest: string;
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
  /** The currency of the refund: the booking's payment's (ADR 86). */
  currency: string;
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

/**
 * Where a proof of transfer is (feature 73): `proof-sent` while the host side checks it, `confirmed-by-host` once it confirmed it (the
 * payment is then declared, never verified), `contested` once it contested it (the payment is due again). `unconfirmed` is never
 * stored: it is a proof still `proof-sent` once `TRANSFER_CONFIRM_DAYS` days have passed since it was sent, read from Port Ouvert's clock.
 */
export type TransferStatus = 'proof-sent' | 'confirmed-by-host' | 'contested' | 'unconfirmed';

/** The types a proof of transfer may have, read from its first bytes. */
export type TransferProofType = 'application/pdf' | 'image/jpeg' | 'image/png';

/** A booking's proof of transfer as a screen reads it, `at` when it was sent, an ISO instant (feature 73). */
export interface TransferView {
  status: TransferStatus;
  proof: { id: string; name: string; type: TransferProofType; size: number };
  at: string;
}

/** A proof of transfer's bytes, with the parties that may download it: the traveller, and the listing's host side (feature 73). */
export interface TransferProofFileView {
  bookingId: string;
  travellerId: string;
  listingId: string | null;
  type: TransferProofType;
  bytes: Uint8Array;
}
