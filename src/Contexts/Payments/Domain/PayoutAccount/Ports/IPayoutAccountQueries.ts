import { PayoutAccountView, PayoutScheduleView } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountReadModels';

/** The payout accounts as read models, for a host's screen. Never an aggregate. */
export interface IPayoutAccountQueries {
  /** The host's account, or null while the host has none. */
  findViewByHost(hostId: string): Promise<PayoutAccountView | null>;
  /** The schedule of the host's account, or null while the host has none (the default then applies, ADR 49). */
  findScheduleByHost(hostId: string): Promise<PayoutScheduleView | null>;
}
