import { DomainEvent } from '@Architecture/Domain';

/** The provider accepted the payout owed to a host: it is pending until the provider says it is paid (ADR 37). */
export class PayoutRequestedEvent extends DomainEvent<{
  payoutId: string;
  bookingId: string;
  hostId: string;
  providerPayoutId: string;
  amount: number;
}> {}

/** The provider said the payout was paid: the host has the money (ADR 37). */
export class PayoutPaidEvent extends DomainEvent<{
  payoutId: string;
  bookingId: string;
  hostId: string;
  amount: number;
}> {}
