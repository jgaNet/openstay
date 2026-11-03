import { PayoutAccountReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutAccountReadModel';
import { PayoutScheduleReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutScheduleReadModel';

/** The payout account as a host's screen shows it: never an aggregate. */
export interface IPayoutAccountQueries {
  findByHost(hostId: string): Promise<PayoutAccountReadModel | null>;
  /** When the host is paid, or null when the host has no payout account yet. */
  findScheduleByHost(hostId: string): Promise<PayoutScheduleReadModel | null>;
}
