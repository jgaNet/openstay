import { PayoutView } from '@Contexts/Payments/Application/ReadModel/PayoutView';

/** What Payments reads of payouts, answered from committed rows. Read models only. */
export interface IPayoutQueries {
  /** The payouts of this host, the most recent first. */
  ofHost(hostId: string): Promise<PayoutView[]>;
}
