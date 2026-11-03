import type { EarningsMonthView } from '@Contexts/Payments/Application/ReadModel/EarningsView';

/** What Payments reads of a host's earnings, answered from committed lines of the statement. Read models only. */
export interface IEarningsQueries {
  /**
   * The host's earnings per month for the days (UTC) from `from` up to the day before `to` (both YYYY-MM-DD): only the months in which
   * a charge, a fee, a refund or a payout was written, in order, oldest first. A dispute's line is not one of them.
   */
  monthsOf(hostId: string, year: { from: string; to: string }): Promise<EarningsMonthView[]>;
}
