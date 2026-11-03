import { EarningsYear } from '@Contexts/Payments/Domain/Ledger/EarningsYear';
import { MonthEarningsReadModel } from '@Contexts/Payments/Application/ReadModel/EarningsReadModel';

/** The earnings a host reads: never an aggregate, and never a line of another host (feature 48). */
export interface IEarningsQueries {
  /**
   * The months of the year in which the host's bookings moved money through the provider, in order, oldest first, with only the months
   * that have a charge, a fee, a refund or a payout. A month is the month the provider said the movement happened in (UTC). Disputes are not
   * among the four amounts and are not counted here.
   */
  earningsFor(hostId: string, year: EarningsYear): Promise<MonthEarningsReadModel[]>;
}
