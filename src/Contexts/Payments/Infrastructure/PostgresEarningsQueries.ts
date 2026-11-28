import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { MonthlyEarnings } from '@Contexts/Payments/Domain/Earnings/EarningsReadModels';
import { EarningsYear } from '@Contexts/Payments/Domain/Earnings/EarningsYear';
import { IEarningsQueries } from '@Contexts/Payments/Domain/Earnings/Ports/IEarningsQueries';

import { STATEMENT_LINES_SCHEMA } from './PostgresStatementLedger';

type MonthRow = { month: string; currency: string; charged: number; fees: number; refunded: number; paidOut: number };

/**
 * The host's earnings by month, summed from the ledger (ADR 39, ADR 50). A month is the UTC month of the instant the provider said a line
 * happened. The ledger keeps fees, refunds, disputes and payouts as negative amounts, so each is negated to a magnitude; a lost dispute
 * is counted with the refunds.
 */
export class PostgresEarningsQueries implements IEarningsQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', STATEMENT_LINES_SCHEMA);
  }

  async findEarningsByMonth(hostId: string, year: EarningsYear, currency: string): Promise<MonthlyEarnings[]> {
    const rows = await this.database.all<MonthRow>(
      `SELECT substr(at, 1, 7) AS month,
              currency,
              COALESCE(SUM(CASE WHEN type = 'charge' THEN amount ELSE 0 END), 0) AS charged,
              -COALESCE(SUM(CASE WHEN type = 'fee' THEN amount ELSE 0 END), 0) AS fees,
              -COALESCE(SUM(CASE WHEN type IN ('refund', 'dispute') THEN amount ELSE 0 END), 0) AS refunded,
              -COALESCE(SUM(CASE WHEN type = 'payout' THEN amount ELSE 0 END), 0) AS "paidOut"
         FROM statement_lines
        WHERE host_id = ? AND currency = ? AND at >= ? AND at < ?
        GROUP BY substr(at, 1, 7), currency
        ORDER BY month ASC`,
      hostId,
      currency,
      year.fromInstant,
      year.toInstant,
    );

    return rows.map(row => ({
      month: row.month,
      currency: row.currency,
      charged: row.charged,
      fees: row.fees,
      refunded: row.refunded,
      paidOut: row.paidOut,
    }));
  }
}
