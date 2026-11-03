import type { Database } from '../database';
import type { Account } from '../accounts/accounts';
import { queryValue } from '../fields';
import { HttpError } from '../http';
import { MOVEMENTS } from './statement';

/**
 * A host's money in one month, in cents, every amount positive: what was charged for its bookings, the provider's fees on
 * them, what was refunded, and what was paid out. A category with nothing in the month is `0`. See `HostEarnings.byMonth`.
 */
export interface EarningsMonth {
  /** The month, as `YYYY-MM`. */
  month: string;
  charged: number;
  fees: number;
  refunded: number;
  paidOut: number;
}

const YEAR_SHAPE = /^\d{4}$/;

/** The year a request names, as `YYYY`. Missing is `400`, and so is a year that is not one. */
function parseYear(query: Record<string, unknown>): string {
  const year = queryValue(query, 'year');
  if (year === undefined) {
    throw new HttpError(400, 'year is required');
  }
  if (!YEAR_SHAPE.test(year)) {
    throw new HttpError(400, 'year must be YYYY');
  }
  return year;
}

/**
 * The earnings of a host by month: the movements of money of its bookings (see `MOVEMENTS` in the statement, which lists them
 * the same way), grouped by the month the provider said each happened in. A declared payment is not a movement, so it counts
 * nothing; a disputed amount is not among the four categories and counts nothing either.
 */
export class HostEarnings {
  constructor(private readonly database: Database) {}

  /**
   * The months of the year the query names (`year=YYYY`) in which something happened, the oldest first. Only a host may read
   * them: anyone else is `403`, and a year that is missing or not `YYYY` is `400`.
   */
  async byMonth(actor: Account, query: Record<string, unknown>): Promise<EarningsMonth[]> {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host has earnings to see');
    }
    const year = parseYear(query);
    const rows = await this.database.all<{
      month: string;
      charged: number;
      fees: number;
      refunded: number;
      paid_out: number;
    }>(
      `${MOVEMENTS}
       SELECT substr(at, 1, 7) AS month,
              COALESCE(SUM(CASE WHEN type = 'charge' THEN amount ELSE 0 END), 0) AS charged,
              -COALESCE(SUM(CASE WHEN type = 'fee' THEN amount ELSE 0 END), 0) AS fees,
              -COALESCE(SUM(CASE WHEN type = 'refund' THEN amount ELSE 0 END), 0) AS refunded,
              -COALESCE(SUM(CASE WHEN type = 'payout' THEN amount ELSE 0 END), 0) AS paid_out
         FROM movements
        WHERE type IN ('charge', 'fee', 'refund', 'payout') AND amount <> 0 AND substr(at, 1, 4) = ?
        GROUP BY substr(at, 1, 7)
        ORDER BY month`,
      [actor.id, actor.id, actor.id, actor.id, actor.id, year],
    );
    return rows.map(row => ({
      month: row.month,
      charged: row.charged,
      fees: row.fees,
      refunded: row.refunded,
      paidOut: row.paid_out,
    }));
  }
}
