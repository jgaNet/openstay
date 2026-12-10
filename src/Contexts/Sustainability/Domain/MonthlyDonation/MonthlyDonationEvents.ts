import { DomainEvent } from '@Architecture/Domain';

/** An account pledged a monthly donation: Payments is asked to open the provider's subscription of it (ADR 139). */
export class MonthlyDonationPledgedEvent extends DomainEvent<{
  monthlyDonationId: string;
  accountId: string;
  amount: number;
  at: string;
}> {}

/** The provider took the first month of a monthly donation: it runs (ADR 139). */
export class MonthlyDonationActivatedEvent extends DomainEvent<{
  monthlyDonationId: string;
  accountId: string;
  at: string;
}> {}

/** The donor stopped their monthly donation: no month is taken after it, and none before it is refunded (ADR 139). */
export class MonthlyDonationStoppedEvent extends DomainEvent<{
  monthlyDonationId: string;
  accountId: string;
  at: string;
}> {}

/** The donor changed the amount of their monthly donation: it is taken from the next month on (ADR 139). */
export class MonthlyDonationAmountChangedEvent extends DomainEvent<{
  monthlyDonationId: string;
  accountId: string;
  amount: number;
  at: string;
}> {}

/**
 * The provider gave up a pledge whose first month was never paid (its page expired): the monthly donation is abandoned. Its donor gave
 * nothing, and nobody is told (ADR 139).
 */
export class MonthlyDonationAbandonedEvent extends DomainEvent<{
  monthlyDonationId: string;
  accountId: string;
  at: string;
}> {}

/** The provider gave up a month it could not take: the monthly donation lapsed, and its donor is told (ADR 139). */
export class MonthlyDonationLapsedEvent extends DomainEvent<{
  monthlyDonationId: string;
  accountId: string;
  amount: number;
  at: string;
}> {}
