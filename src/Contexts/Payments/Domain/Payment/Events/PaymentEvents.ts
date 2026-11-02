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

/**
 * The provider said the payment succeeded, with the fee it charged, in cents: the booking is paid. `hostId` is the host it is
 * for, and `at` the moment the provider said so, as an ISO time: the statement's lines are written from both (ADR 37).
 * `touristTax` (cents), `city` and `checkIn` (YYYY-MM-DD) are what the tourist tax ledger is written with (ADR 40).
 */
export class PaymentSucceededEvent extends DomainEvent<
  PaymentFacts & {
    providerPaymentId: string;
    fee: number;
    hostId: string;
    at: string;
    touristTax: number;
    city: string;
    checkIn: string;
  }
> {}

/**
 * The host declared the payment paid directly (cash, or a transfer they arranged): the booking is paid as far as OpenStay knows,
 * and it is never verified (docs/adr/0038-direct-payment-declared-by-the-host.md).
 */
export class PaymentDeclaredEvent extends DomainEvent<PaymentFacts> {}

/** The provider said the payment failed: it is due again, and the traveller may pay with a new one. */
export class PaymentFailedEvent extends DomainEvent<PaymentFacts & { providerPaymentId: string; reason: string }> {}

/** What one refund of a payment says: the payment's facts, the provider's payment it is for, and the refund's amount in cents. */
export type RefundFacts = PaymentFacts & { providerPaymentId: string; refundId: string; refundAmount: number };

/** Money is owed back to the traveller (a cancellation's or a lapse's refund, or a host's): the provider is to be asked. */
export class RefundOwedEvent extends DomainEvent<RefundFacts> {}

/** The provider took the request for the refund: it works on it, and the refund is pending until it says how it ended. */
export class RefundRequestedEvent extends DomainEvent<RefundFacts> {}

/**
 * The provider said the refund succeeded: the money is back with the traveller. `hostId` and `at` (an ISO time, the moment the
 * provider said so) are what the host's statement records it with (ADR 37). `taxRefunded` is the part of the refund that is the
 * tourist tax, in cents, with the `city` and `checkIn` of the payment it is for (ADR 40).
 */
export class RefundSucceededEvent extends DomainEvent<
  RefundFacts & { hostId: string; at: string; taxRefunded: number; city: string; checkIn: string }
> {}

/** The provider said the refund failed: it is owed again, and asked again. */
export class RefundFailedEvent extends DomainEvent<RefundFacts> {}

/** What a dispute says: the payment's facts, the provider's payment it is for, the dispute's id and the disputed amount in cents. */
export type DisputeFacts = PaymentFacts & { providerPaymentId: string; disputeId: string; disputeAmount: number };

/** The traveller's bank took the payment back: it is disputed, and its payout is held until the dispute closes (docs/adr/0041-disputes.md). */
export class DisputeOpenedEvent extends DomainEvent<DisputeFacts> {}

/**
 * The provider said the dispute closed, won or lost. `hostId` and `at` (an ISO time, the moment the provider said so) are what the
 * host's statement records a lost dispute with (docs/adr/0037-the-host-statement.md, docs/adr/0041-disputes.md).
 */
export class DisputeClosedEvent extends DomainEvent<
  DisputeFacts & { outcome: 'won' | 'lost'; hostId: string; at: string }
> {}
