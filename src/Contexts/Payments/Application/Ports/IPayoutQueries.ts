import { PayoutReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutReadModel';

/** The payouts a host's screen shows: never an aggregate. */
export interface IPayoutQueries {
  /** The payouts of a host, the most recent first. */
  listForHost(hostId: string): Promise<PayoutReadModel[]>;
}
