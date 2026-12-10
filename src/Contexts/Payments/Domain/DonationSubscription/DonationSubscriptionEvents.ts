import { DomainEvent } from '@Architecture/Domain';

/** The monthly donation's subscription is under way at the provider: its donor pays the first month at the page it named (ADR 139). */
export class DonationSubscriptionStartedEvent extends DomainEvent<{
  donationSubscriptionId: string;
  monthlyDonationId: string;
  providerId: string;
  amount: number;
}> {}

/** The provider took a month, under its charge id, with its fee: one donation, said to Sustainability (ADR 139). */
export class DonationSubscriptionChargedEvent extends DomainEvent<{
  donationSubscriptionId: string;
  monthlyDonationId: string;
  chargeId: string;
  amount: number;
  fee: number;
}> {}

/** The provider takes the new amount from the next month on (ADR 139). */
export class DonationSubscriptionAmountChangedEvent extends DomainEvent<{
  donationSubscriptionId: string;
  monthlyDonationId: string;
  amount: number;
}> {}

/** The subscription was ended at the provider at its donor's word: no month is taken after the one paid (ADR 139). */
export class DonationSubscriptionCancelledEvent extends DomainEvent<{
  donationSubscriptionId: string;
  monthlyDonationId: string;
}> {}

/** The provider gave up the subscription, nobody having stopped it: the monthly donation lapsed (ADR 139). */
export class DonationSubscriptionLapsedEvent extends DomainEvent<{
  donationSubscriptionId: string;
  monthlyDonationId: string;
  reason: string;
}> {}
