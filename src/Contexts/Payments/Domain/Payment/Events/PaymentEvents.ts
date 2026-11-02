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
