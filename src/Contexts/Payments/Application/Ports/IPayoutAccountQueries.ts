import { PayoutAccountView } from '@Contexts/Payments/Application/ReadModel/PayoutAccountView';

/** What Payments reads of payout accounts, answered from committed rows. Read models only. */
export interface IPayoutAccountQueries {
  /** The account of this host, or undefined when they have none. */
  ofHost(hostId: string): Promise<PayoutAccountView | undefined>;
}
