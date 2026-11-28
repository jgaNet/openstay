import { EarningsYear } from '@Contexts/Payments/Domain/Earnings/EarningsYear';
import { MonthlyEarnings } from '@Contexts/Payments/Domain/Earnings/EarningsReadModels';

/** A host's earnings by month, as a read model. Never an aggregate: the ledger has none (ADR 50). */
export interface IEarningsQueries {
  /**
   * The months of the year in which the host's ledger has a line in one currency, in order, each with its four amounts in it. A month
   * with no line in that currency is absent (ADR 88).
   */
  findEarningsByMonth(hostId: string, year: EarningsYear, currency: string): Promise<MonthlyEarnings[]>;
}
