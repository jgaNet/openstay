import { DomainEvent } from '@Architecture/Domain';

import type { DisputeOutcome } from '@Contexts/Payments/Domain/Payment/Dispute';
import type { RefundKind } from '@Contexts/Payments/Domain/Payment/Refund';

/** A booking owes its traveller its total: a payment is due, until the provider says it is paid (ADR 32). */
export interface PaymentDuePayload {
  bookingId: string;
  payerId: string;
  amount: number;
}

export class PaymentDueEvent extends DomainEvent<PaymentDuePayload> {}

/** The traveller asked to pay, and the provider opened the payment: it is under way, at `paymentId` (the provider's id). */
export interface PaymentStartedPayload {
  bookingId: string;
  paymentId: string;
  amount: number;
}

export class PaymentStartedEvent extends DomainEvent<PaymentStartedPayload> {}

/** The provider holds the payment for the traveller's action, at `actionUrl`: the traveller acts there, and it stays so until the provider says it succeeded or failed (ADR 33). */
export interface PaymentRequiresActionPayload {
  bookingId: string;
  paymentId: string;
  actionUrl: string;
}

export class PaymentRequiresActionEvent extends DomainEvent<PaymentRequiresActionPayload> {}

/** The provider said the payment succeeded, with the fee it charged: the booking is paid (ADR 32). */
export interface PaymentSucceededPayload {
  bookingId: string;
  paymentId: string;
  amount: number;
  fee: number;
}

export class PaymentSucceededEvent extends DomainEvent<PaymentSucceededPayload> {}

/**
 * The host declared the booking's total paid directly (feature 36): the payment reads `declared`, and it is never verified. OpenStay
 * holds no proof of the money, so no provider refund or payout follows from it.
 */
export interface PaymentDeclaredPayload {
  bookingId: string;
  amount: number;
  by: string;
}

export class PaymentDeclaredEvent extends DomainEvent<PaymentDeclaredPayload> {}

/** The provider said the payment failed: it is due again, and the traveller may pay with a new one. */
export interface PaymentFailedPayload {
  bookingId: string;
  paymentId: string;
  reason: string | null;
}

export class PaymentFailedEvent extends DomainEvent<PaymentFailedPayload> {}

/**
 * A refund is owed: the payment's booking lapsed or was cancelled and the payment is paid (ADR 34, ADR 35), or a host refunds part
 * of the paid booking (ADR 36). The refund is OpenStay's to ask the provider for, until it is accepted.
 */
export interface RefundOwedPayload {
  bookingId: string;
  paymentId: string;
  refundId: string;
  amount: number;
  kind: RefundKind;
}

export class RefundOwedEvent extends DomainEvent<RefundOwedPayload> {}

/** The refund is asked of the provider, and the provider holds it pending (ADR 35, ADR 36): `refundId` is OpenStay's own id of it. */
export interface RefundRequestedPayload {
  bookingId: string;
  paymentId: string;
  refundId: string;
  amount: number;
}

export class RefundRequestedEvent extends DomainEvent<RefundRequestedPayload> {}

/** The provider said the refund succeeded: the money went back to the traveller, and the payment is refunded (ADR 35). */
export interface RefundSucceededPayload {
  bookingId: string;
  refundId: string;
  amount: number;
}

export class RefundSucceededEvent extends DomainEvent<RefundSucceededPayload> {}

/** The provider said the refund failed: it is owed again, and is asked for again (ADR 35). */
export interface RefundFailedPayload {
  bookingId: string;
  refundId: string;
}

export class RefundFailedEvent extends DomainEvent<RefundFailedPayload> {}

/**
 * The provider said a dispute was opened on the paid payment (feature 39): the payment reads disputed, and its payout waits until the
 * dispute closes. `disputeId` is the provider's id of the dispute, and `amount` what it disputes, in cents.
 */
export interface DisputeOpenedPayload {
  bookingId: string;
  paymentId: string;
  disputeId: string;
  amount: number;
}

export class DisputeOpenedEvent extends DomainEvent<DisputeOpenedPayload> {}

/** The provider said the dispute closed, won or lost: a lost one takes the disputed amount and the payout of the booking for good (feature 39). */
export interface DisputeClosedPayload {
  bookingId: string;
  paymentId: string;
  disputeId: string;
  amount: number;
  outcome: DisputeOutcome;
}

export class DisputeClosedEvent extends DomainEvent<DisputeClosedPayload> {}
