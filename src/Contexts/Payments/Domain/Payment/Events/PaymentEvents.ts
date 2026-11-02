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

/** A payment the booking lapsed on was taken all the same: the whole of it is owed back to the traveller, and the provider is asked. */
export class RefundOwedEvent extends DomainEvent<PaymentFacts & { providerPaymentId: string }> {}

/** The provider took the request for the refund of a payment: it is no longer owed, only the provider's to make. */
export class RefundAskedEvent extends DomainEvent<PaymentFacts & { providerPaymentId: string }> {}
