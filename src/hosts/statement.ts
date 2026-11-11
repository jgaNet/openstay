import type { Database } from '../database';
import { checkRange, NightRange } from '../listings/calendar';
import { MOVEMENTS, MovementType } from '../payments/movements';

/**
 * A movement of money: when the provider said it happened, what kind it is, the booking it is for, and its amount in cents.
 * Money coming to the host is positive, money leaving it negative.
 */
export interface StatementLine {
  at: string;
  type: MovementType;
  bookingId: string;
  amount: number;
}

/** A host's statement: the movements of its range, oldest first, and the balance up to the end of the range. */
export interface Statement {
  lines: StatementLine[];
  balance: number;
}

/**
 * The host's statement: where its money went over a range of dates. A line is a movement of money of a booking of the host's
 * listings, dated when the provider said it happened. The lines are those of the range (from `from` up to, not including,
 * `to`), oldest first; the balance is the sum of every line up to the end of the range, whatever came before it. The range is
 * checked (a 400 when it is not a valid query).
 */
export class HostStatement {
  constructor(private readonly database: Database) {}

  async statementOf(hostId: string, input: NightRange): Promise<Statement> {
    const { from, to } = checkRange(input, 400);
    const start = `${from}T00:00:00.000Z`;
    const end = `${to}T00:00:00.000Z`;
    const { balance } = (await this.database
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS balance FROM (${MOVEMENTS}) WHERE host_id = ? AND at < ? AND currency = 'EUR'`,
      )
      .get(hostId, end)) as unknown as { balance: number };
    const rows = (await this.database
      .prepare(
        `SELECT at, type, booking_id, amount FROM (${MOVEMENTS})
          WHERE host_id = ? AND at >= ? AND at < ? AND currency = 'EUR' ORDER BY at, ord, id`,
      )
      .all(hostId, start, end)) as unknown as { at: string; type: MovementType; booking_id: string; amount: number }[];
    return {
      lines: rows.map(row => ({ at: row.at, type: row.type, bookingId: row.booking_id, amount: row.amount })),
      balance,
    };
  }
}
