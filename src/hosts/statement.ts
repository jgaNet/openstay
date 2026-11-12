import type { Database } from '../database';
import { checkRange, NightRange } from '../listings/calendar';
import { Currency, currencyOfQuery, DEFAULT_CURRENCY } from '../listings/currencies';
import { MOVEMENTS, MovementType } from '../payments/movements';

/**
 * A movement of money: when the provider said it happened, what kind it is, the booking it is for, and its amount in the
 * currency's minor unit. Money coming to the host is positive, money leaving it negative.
 */
export interface StatementLine {
  at: string;
  type: MovementType;
  bookingId: string;
  amount: number;
}

/**
 * A host's statement in one currency: the movements of its range in that currency, oldest first, and the balance up to the end
 * of the range, what OpenStay holds for the host in it.
 */
export interface Statement {
  currency: Currency;
  lines: StatementLine[];
  balance: number;
}

/** The range of a statement, and the currency it is in when the query names one. */
export interface StatementQuery extends NightRange {
  currency?: string;
}

/**
 * The host's statement: where its money went over a range of dates, in one currency (request 89). A line is a movement of money in
 * that currency of a booking of the host's listings, dated when the provider said it happened. The lines are those of the range
 * (from `from` up to, not including, `to`), oldest first; the balance is the sum of every line of the currency up to the end of
 * the range, whatever came before it. The currency is EUR when the query names none, and a currency that is not one of the four
 * is refused (400), as is a range that is not a valid query (400).
 */
export class HostStatement {
  constructor(private readonly database: Database) {}

  async statementOf(hostId: string, input: StatementQuery): Promise<Statement> {
    const { from, to } = checkRange(input, 400);
    const currency = currencyOfQuery(input.currency) ?? DEFAULT_CURRENCY;
    const start = `${from}T00:00:00.000Z`;
    const end = `${to}T00:00:00.000Z`;
    const { balance } = (await this.database
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS balance FROM (${MOVEMENTS}) WHERE host_id = ? AND at < ? AND currency = ?`,
      )
      .get(hostId, end, currency)) as unknown as { balance: number };
    const rows = (await this.database
      .prepare(
        `SELECT at, type, booking_id, amount FROM (${MOVEMENTS})
          WHERE host_id = ? AND at >= ? AND at < ? AND currency = ? ORDER BY at, ord, id`,
      )
      .all(hostId, start, end, currency)) as unknown as {
      at: string;
      type: MovementType;
      booking_id: string;
      amount: number;
    }[];
    return {
      currency,
      lines: rows.map(row => ({ at: row.at, type: row.type, bookingId: row.booking_id, amount: row.amount })),
      balance,
    };
  }
}
