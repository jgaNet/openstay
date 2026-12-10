import { DonationSubscriptionView } from '@Contexts/Payments/Domain/DonationSubscription/DonationSubscriptionReadModels';

/** The monthly donations' subscriptions the read side answers with; `null` when none was opened for the pledge (ADR 139). */
export interface IDonationSubscriptionQueries {
  findByMonthlyDonation(monthlyDonationId: string): Promise<DonationSubscriptionView | null>;
}
