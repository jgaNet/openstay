import { EarningsYear } from '@Contexts/Payments/Domain/Earnings/EarningsYear';
import { MonthlyEarnings } from '@Contexts/Payments/Domain/Earnings/EarningsReadModels';

/** A host's earnings by month, as a read model. Never an aggregate: the ledger has none (ADR 50). */
export interface IEarningsQueries {
  /** The months of the year in which the host's ledger has a line, in order, each with its four amounts. A month with no line is absent. */
  findEarningsByMonth(hostId: string, year: EarningsYear): Promise<MonthlyEarnings[]>;
}
