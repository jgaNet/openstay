import type { Database } from '../database';
import { Refusal } from '../errors';
import { MOVEMENTS } from '../payments/movements';

/**
 * What a host earned in one month, as positive amounts in cents: what was charged for its bookings, the provider's fees, what
 * was refunded, and what was paid out to it. `month` is `YYYY-MM`.
 */
export interface MonthlyEarnings {
  month: string;
  charged: number;
  fees: number;
  refunded: number;
  paidOut: number;
}

const YEAR = /^\d{4}$/;

/**
 * The earnings of a host by month, for a year. A movement counts by when the provider said it happened, in UTC, as on the
 * statement: a payment that succeeded (a payment the host declared paid counts nothing), the provider's fee for it, a refund
 * that succeeded, and a payout that was paid. A dispute is not one of the four, so it does not appear here. Only the months
 * with a movement of one of the four appear, in order; each amount is the sum for the month, positive, and 0 for a kind that
 * had none in it. The year must be `YYYY` (a 400 otherwise).
 */
export class HostEarnings {
  constructor(private readonly database: Database) {}

  async earningsOf(hostId: string, year: string): Promise<MonthlyEarnings[]> {
    if (!YEAR.test(year)) {
      throw new Refusal(400, 'the year is YYYY');
    }
    const rows = (await this.database
      .prepare(
        `SELECT substr(m.at, 1, 7) AS month,
                SUM(CASE WHEN m.type = 'charge' THEN m.amount ELSE 0 END) AS charged,
                SUM(CASE WHEN m.type = 'fee' THEN -m.amount ELSE 0 END) AS fees,
                SUM(CASE WHEN m.type = 'refund' THEN -m.amount ELSE 0 END) AS refunded,
                SUM(CASE WHEN m.type = 'payout' THEN -m.amount ELSE 0 END) AS paid_out
           FROM (${MOVEMENTS}) m
          WHERE m.host_id = ? AND substr(m.at, 1, 4) = ? AND m.type IN ('charge', 'fee', 'refund', 'payout')
            AND m.currency = 'EUR'
          GROUP BY substr(m.at, 1, 7)
          ORDER BY month`,
      )
      .all(hostId, year)) as unknown as {
      month: string;
      charged: number;
      fees: number;
      refunded: number;
      paid_out: number;
    }[];
    return rows.map(row => ({
      month: row.month,
      charged: row.charged,
      fees: row.fees,
      refunded: row.refunded,
      paidOut: row.paid_out,
    }));
  }
}
