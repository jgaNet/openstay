import { DomainEvent } from '@Architecture/Domain';
import { DisputeOutcome } from './PaymentReadModels';

/** A booking owes its total, and the payment for it is due until it is paid. One per booking (ADR 32). */
export class PaymentDueEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  travellerId: string;
  amount: number;
}> {}

/** The payment is under way at the provider: the traveller may pay it there, and asking again gives the same payment. */
export class PaymentStartedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  providerPaymentId: string;
  amount: number;
}> {}

/**
 * The provider says the payment waits for the traveller's action at the bank (strong authentication): the traveller acts at the
 * page the provider named, and the payment stays so until the provider says it succeeded or failed (ADR 33).
 */
export class PaymentRequiresActionEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  providerPaymentId: string;
  actionUrl: string;
}> {}

/**
 * A host declared the booking's payment made directly, outside Port Ouvert (ADR 40). Payments does not verify it: the payment is
 * `declared`, and the booking is marked paid for the lapse only.
 */
export class PaymentDeclaredEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  amount: number;
}> {}

/** The provider said the payment failed: it is due again, and the traveller may pay again, with a new payment. */
export class PaymentFailedEvent extends DomainEvent<{ paymentId: string; bookingId: string; reason: string }> {}

/**
 * A refund is owed back to the traveller, `amount` in cents: the booking lapsed or was cancelled and what it owes back is owed now, or
 * once the payment under way succeeds, or a host refunds part of the paid booking (ADR 34, ADR 35, ADR 36). Recorded once per refund.
 */
export class RefundOwedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  refundId: string;
  amount: number;
}> {}

/**
 * Port Ouvert asked the provider for the refund and the provider accepted it: the refund is pending, under the provider's
 * `providerRefundId`.
 */
export class RefundRequestedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  refundId: string;
  providerRefundId: string;
  amount: number;
}> {}

/** The provider said the refund was made: the traveller has their money back (ADR 34, ADR 35). */
export class RefundSucceededEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  refundId: string;
  amount: number;
}> {}

/** The provider said the refund failed: it is owed again, and the next run asks for it again (ADR 35). */
export class RefundFailedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  refundId: string;
  amount: number;
}> {}

/** The provider said the payment succeeded: the booking is paid, and the fee is the provider's, as it gave it. */
export class PaymentSucceededEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  amount: number;
  fee: number;
}> {}

/** The provider says the traveller's bank disputes the payment: its payout is held until the dispute closes (ADR 43). */
export class DisputeOpenedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  disputeId: string;
  amount: number;
}> {}

/** The provider says the dispute closed: `won` lets the payout go ahead, `lost` takes the disputed amount out of the host's money (ADR 43). */
export class DisputeClosedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  disputeId: string;
  outcome: DisputeOutcome;
  amount: number;
}> {}

/** The traveller sent a proof of a direct transfer while the payment was due: the host side checks it (feature 73). */
export class TransferProofSentEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  proofId: string;
  sentAt: string;
}> {}

/** The host side confirmed the transfer: the payment is declared, never verified, as a host declares it (feature 73, ADR 40). */
export class TransferConfirmedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  proofId: string;
  confirmedAt: string;
}> {}

/** The host side contested the transfer: the payment is due again, under its original dueBy (feature 73). */
export class TransferContestedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  proofId: string;
  reason: string;
  contestedAt: string;
}> {}

/**
 * Booking says the stay's arrival is settled, confirmed by its traveller or presumed: the host's payout of a card payment is released
 * from then on, unless a claim holds it (ADR 118). Recorded once per payment.
 */
export class PaymentReleasedEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  presumed: boolean;
  at: string;
}> {}

/** Support says a claim was opened on the booking: the host's payout is held until the claim is decided (ADR 118). */
export class PaymentHeldEvent extends DomainEvent<{ paymentId: string; bookingId: string; claimId: string }> {}

/** Support says the claim that held the payout was decided: the hold is lifted (ADR 118). */
export class PaymentHoldLiftedEvent extends DomainEvent<{ paymentId: string; bookingId: string; claimId: string }> {}
