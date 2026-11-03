import { DomainEvent } from '@Architecture/Domain';

/** The facts of one payout, as every event of it names them: the bookings it pays for (each with its amount), the reference the provider knows it by, the host, the total in cents. */
export interface PayoutFacts {
  payoutId: string;
  reference: string;
  bookings: { bookingId: string; amount: number }[];
  hostId: string;
  amount: number;
  providerPayoutId: string;
}

/** The provider took the payout: it is pending until the provider says it was paid. */
export class PayoutRequestedEvent extends DomainEvent<PayoutFacts> {}

/** The provider said the payout failed: it is over, and the booking is paid by a new payout at the next sweep. */
export class PayoutFailedEvent extends DomainEvent<PayoutFacts> {}

/**
 * The provider said the payout was paid: the host has the money. `at` is the moment the provider said so, as an ISO time: the
 * host's statement records the payout with it (ADR 37).
 */
export class PayoutPaidEvent extends DomainEvent<PayoutFacts & { at: string }> {}
