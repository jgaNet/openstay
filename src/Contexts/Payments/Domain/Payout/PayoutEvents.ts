import { DomainEvent } from '@Architecture/Domain';

/** The provider accepted the payout owed to a host: it is pending until the provider says it is paid (ADR 37). */
export class PayoutRequestedEvent extends DomainEvent<{
  payoutId: string;
  reference: string;
  bookingIds: string[];
  hostId: string;
  providerPayoutId: string;
  amount: number;
}> {}

/** The provider said the payout failed and no money moved: it reads `failed`, and what it carried is owed again by a new payout (ADR 38). */
export class PayoutFailedEvent extends DomainEvent<{
  payoutId: string;
  reference: string;
  bookingIds: string[];
  hostId: string;
  providerPayoutId: string;
  amount: number;
}> {}

/** The provider said the payout was paid: the host has the money (ADR 37). */
export class PayoutPaidEvent extends DomainEvent<{
  payoutId: string;
  reference: string;
  bookingIds: string[];
  hostId: string;
  amount: number;
}> {}
