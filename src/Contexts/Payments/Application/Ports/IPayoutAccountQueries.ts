import { PayoutAccountView, PayoutScheduleView } from '@Contexts/Payments/Application/ReadModel/PayoutAccountView';

/** What Payments reads of payout accounts, answered from committed rows. Read models only. */
export interface IPayoutAccountQueries {
  /** The account of this host, or undefined when they have none. */
  ofHost(hostId: string): Promise<PayoutAccountView | undefined>;
  /** How the host with this account is paid, or undefined when they have none. */
  scheduleOfHost(hostId: string): Promise<PayoutScheduleView | undefined>;
}
