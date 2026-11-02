import { PayoutView } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';

/** The payouts as read models, for a host's list. Never an aggregate. */
export interface IPayoutQueries {
  /** The host's payouts that the provider accepted, pending or paid, the most recent first. */
  findViewsByHost(hostId: string): Promise<PayoutView[]>;
}
