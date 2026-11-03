import { DomainEvent } from '@Architecture/Domain';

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

/** The provider said the payment failed: it is due again, and the traveller may pay with a new one. */
export interface PaymentFailedPayload {
  bookingId: string;
  paymentId: string;
  reason: string | null;
}

export class PaymentFailedEvent extends DomainEvent<PaymentFailedPayload> {}

/** A refund of the whole payment is owed: its booking lapsed and the payment came in, or was paid already (ADR 34). */
export interface RefundOwedPayload {
  bookingId: string;
  paymentId: string;
  amount: number;
}

export class RefundOwedEvent extends DomainEvent<RefundOwedPayload> {}

/** The refund of the payment is asked of the provider, and the provider holds it pending at `refundId` (ADR 35). */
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
