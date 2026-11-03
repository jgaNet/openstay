import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IEarningsQueries } from '@Contexts/Payments/Application/Ports/IEarningsQueries';
import { EarningsMonthView } from '@Contexts/Payments/Application/ReadModel/EarningsView';

type Row = { month: string; charged: number; fees: number; refunded: number; paid_out: number };

/**
 * What Payments reads of a host's earnings, from the reader connection: the statement's committed lines only. The lines store money out
 * as negative amounts, so the fees, the refunds and the payouts are summed with their sign turned round. A dispute's line is not counted.
 */
export class PostgresEarningsQueries implements IEarningsQueries {
  constructor(private readonly db: PostgresDatabase) {}

  async monthsOf(hostId: string, { from, to }: { from: string; to: string }): Promise<EarningsMonthView[]> {
    const rows = (await this.db.reader.all(
      `SELECT substr(at, 1, 7) AS month,
              COALESCE(SUM(CASE WHEN type = 'charge' THEN amount END), 0) AS charged,
              COALESCE(-SUM(CASE WHEN type = 'fee' THEN amount END), 0) AS fees,
              COALESCE(-SUM(CASE WHEN type = 'refund' THEN amount END), 0) AS refunded,
              COALESCE(-SUM(CASE WHEN type = 'payout' THEN amount END), 0) AS paid_out
         FROM statement_lines
        WHERE host_id = ? AND type IN ('charge', 'fee', 'refund', 'payout')
          AND substr(at, 1, 10) >= ? AND substr(at, 1, 10) < ?
        GROUP BY substr(at, 1, 7)
        ORDER BY substr(at, 1, 7) ASC`,
      hostId,
      from,
      to,
    )) as Row[];

    return rows.map(row => ({
      month: row.month,
      charged: Number(row.charged),
      fees: Number(row.fees),
      refunded: Number(row.refunded),
      paidOut: Number(row.paid_out),
    }));
  }
}
