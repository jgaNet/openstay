import { DomainEvent } from '@Architecture/Domain';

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

/** The provider said the payment failed: it is due again, and the traveller may pay again, with a new payment. */
export class PaymentFailedEvent extends DomainEvent<{ paymentId: string; bookingId: string; reason: string }> {}

/**
 * The booking lapsed before its payment was made, or it was paid and lapsed: the whole payment is owed back to the traveller. Recorded
 * once per payment, when the lapse meets the payment, or when a payment succeeds for a lapsed booking (ADR 34).
 */
export class RefundOwedEvent extends DomainEvent<{ paymentId: string; bookingId: string; amount: number }> {}

/** The provider said the refund of the whole payment was made: the traveller has their money back (ADR 34). */
export class RefundedEvent extends DomainEvent<{ paymentId: string; bookingId: string; amount: number }> {}

/** The provider said the payment succeeded: the booking is paid, and the fee is the provider's, as it gave it. */
export class PaymentSucceededEvent extends DomainEvent<{
  paymentId: string;
  bookingId: string;
  amount: number;
  fee: number;
}> {}
