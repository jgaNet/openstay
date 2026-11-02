import { DomainEvent } from '@Architecture/Domain';

/** The facts of one payment, as every event of it names them. */
export interface PaymentFacts {
  paymentId: string;
  bookingId: string;
  travellerId: string;
  amount: number;
}

/** A booking owes its total: its payment is due until the traveller pays it, and the provider says it is paid. */
export class PaymentDueEvent extends DomainEvent<PaymentFacts> {}

/** The traveller started a payment with the provider: it is under way until the provider says how it ended. */
export class PaymentStartedEvent extends DomainEvent<PaymentFacts & { providerPaymentId: string }> {}

/** The provider needs the traveller to act (strong authentication) before it takes the payment: the url where they act. */
export class PaymentRequiresActionEvent extends DomainEvent<
  PaymentFacts & { providerPaymentId: string; actionUrl: string }
> {}

/** The provider said the payment succeeded, with the fee it charged, in cents: the booking is paid. */
export class PaymentSucceededEvent extends DomainEvent<PaymentFacts & { providerPaymentId: string; fee: number }> {}

/** The provider said the payment failed: it is due again, and the traveller may pay with a new one. */
export class PaymentFailedEvent extends DomainEvent<PaymentFacts & { providerPaymentId: string; reason: string }> {}

/** What one refund of a payment says: the payment's facts, the provider's payment it is for, and the refund's amount in cents. */
export type RefundFacts = PaymentFacts & { providerPaymentId: string; refundAmount: number };

/** Money is owed back to the traveller (a cancellation's refund, or a payment taken after its booking lapsed): the provider is to be asked. */
export class RefundOwedEvent extends DomainEvent<RefundFacts> {}

/** The provider took the request for the refund: it works on it, and the refund is pending until it says how it ended. */
export class RefundRequestedEvent extends DomainEvent<RefundFacts> {}

/** The provider said the refund succeeded: the money is back with the traveller. */
export class RefundSucceededEvent extends DomainEvent<RefundFacts> {}

/** The provider said the refund failed: it is owed again, and asked again. */
export class RefundFailedEvent extends DomainEvent<RefundFacts> {}
