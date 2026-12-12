import { PayoutAccountView, PayoutScheduleView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';

/** The payout accounts as read models, for a host's screen. Never an aggregate. */
export interface IPayoutAccountQueries {
  /** The host's account, or null while the host has none. */
  findViewByHost(hostId: string): Promise<PayoutAccountView | null>;
  /** The provider's id of the host's account, which a new onboarding link is asked for, or null while the host has none. */
  findProviderAccountByHost(hostId: string): Promise<string | null>;
  /** The schedule of the host's account, or null while the host has none (the default then applies, ADR 49). */
  findScheduleByHost(hostId: string): Promise<PayoutScheduleView | null>;
}
