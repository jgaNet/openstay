import { DomainEvent } from '@Architecture/Domain';

/** An account pledged a donation: Payments is asked of the provider for it (its id is the one born here). */
export class DonationPledgedEvent extends DomainEvent<{
  donationId: string;
  accountId: string;
  bookingId: string | null;
  amount: number;
  at: string;
}> {}

/** The provider said the donation is paid, with its fee. Recorded once: a paid donation is final. */
export class DonationPaidEvent extends DomainEvent<{
  donationId: string;
  accountId: string;
  fee: number;
  at: string;
}> {}

/** The provider said the donation failed: its donor may give again, with a new donation. */
export class DonationFailedEvent extends DomainEvent<{
  donationId: string;
  accountId: string;
  at: string;
}> {}
