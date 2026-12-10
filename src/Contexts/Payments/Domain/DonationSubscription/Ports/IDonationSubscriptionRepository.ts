import { IResult } from '@Architecture/Domain';

import { DonationSubscription } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscription';

/**
 * The monthly donations' subscriptions as aggregates, loaded and saved whole. `findByMonthlyDonation` answers the one fact the rule of
 * one subscription per monthly donation needs, and finds the subscription a provider's webhook names by its reference;
 * `findByProviderId` finds it by the provider's own id, when the webhook carries no reference.
 */
export interface IDonationSubscriptionRepository {
  findByMonthlyDonation(monthlyDonationId: string): Promise<DonationSubscription | null>;
  findByProviderId(providerId: string): Promise<DonationSubscription | null>;
  save(subscription: DonationSubscription): Promise<IResult<undefined>>;
}
