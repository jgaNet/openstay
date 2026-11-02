import { PayoutAccountReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutAccountReadModel';

/** The payout account as a host's screen shows it: never an aggregate. */
export interface IPayoutAccountQueries {
  findByHost(hostId: string): Promise<PayoutAccountReadModel | null>;
}
