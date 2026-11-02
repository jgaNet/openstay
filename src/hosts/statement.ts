import type { DatabaseSync } from 'node:sqlite';
import type { Account } from '../accounts/accounts';
import { HttpError } from '../http';
import { parseCalendarRange } from '../listings/calendar';

/**
 * A movement of money as a statement lists it: a payment's `charge` and the provider's `fee` for it, a `refund`, a `dispute` (one
 * lost: the disputed amount taken back), and a `payout`.
 */
export type StatementType = 'charge' | 'fee' | 'refund' | 'dispute' | 'payout';

/** A line of a statement: when the provider said the movement happened, what it was, the booking it is for, and its amount. */
export interface StatementLine {
  at: string;
  type: StatementType;
  bookingId: string;
  /** Cents: money coming to the host is positive, money leaving it negative. */
  amount: number;
}

/** A host's statement over a range: its lines, the oldest first, and the balance up to the end of the range. */
export interface Statement {
  lines: StatementLine[];
  balance: number;
}

/**
 * Every movement of money of the host's bookings, one row each, with the time the provider said it happened. A payment's charge
 * is its paid time, its fee the same time; a refund or payout is its settled time, and only one that succeeded or was paid is
 * here. A refund or payout that is pending or failed is not. A dispute is here once lost, dated when the provider closed it, for the
 * disputed amount. Positions are `?` for the host, given once for each of the five.
 */
const MOVEMENTS = `WITH movements (at, type, booking_id, amount) AS (
  SELECT p.paid_at, 'charge', p.booking_id, p.amount
    FROM payments AS p JOIN bookings AS b ON b.id = p.booking_id
   WHERE p.status = 'paid' AND b.host_id = ?
  UNION ALL
  SELECT p.paid_at, 'fee', p.booking_id, -p.fee
    FROM payments AS p JOIN bookings AS b ON b.id = p.booking_id
   WHERE p.status = 'paid' AND b.host_id = ?
  UNION ALL
  SELECT r.settled_at, 'refund', r.booking_id, -r.amount
    FROM refunds AS r JOIN bookings AS b ON b.id = r.booking_id
   WHERE r.status = 'succeeded' AND b.host_id = ?
  UNION ALL
  SELECT d.closed_at, 'dispute', d.booking_id, -d.amount
    FROM disputes AS d JOIN bookings AS b ON b.id = d.booking_id
   WHERE d.outcome = 'lost' AND b.host_id = ?
  UNION ALL
  SELECT po.settled_at, 'payout', po.booking_id, -po.amount
    FROM payouts AS po JOIN bookings AS b ON b.id = po.booking_id
   WHERE po.status = 'paid' AND b.host_id = ?
)`;

/** The order of movements at the same time: a payment's charge before its fee, then refunds, then disputes, then payouts. */
const TYPE_ORDER = `CASE type WHEN 'charge' THEN 0 WHEN 'fee' THEN 1 WHEN 'refund' THEN 2 WHEN 'dispute' THEN 3 ELSE 4 END`;

/**
 * The statement of a host: every movement of money of the bookings of the listings it hosts, as `Statement` describes. A range is
 * a `from` up to the day before `to`, as the calendar's ranges are, and the days of a movement are the UTC days the provider
 * gave it. The balance is the sum of every movement up to the end of the range, so it counts what came before `from` too.
 */
export class HostStatement {
  constructor(private readonly database: DatabaseSync) {}

  /** Only a host may read a statement: anyone else is `403`. A range that is not one is `400`. */
  read(actor: Account, query: Record<string, unknown>): Statement {
    if (!actor.roles.includes('host')) {
      throw new HttpError(403, 'only a host has a statement');
    }
    const range = parseCalendarRange(query);
    const host = [actor.id, actor.id, actor.id, actor.id, actor.id];
    const rows = this.database
      .prepare(
        `${MOVEMENTS}
         SELECT at, type, booking_id, amount FROM movements
          WHERE amount <> 0 AND substr(at, 1, 10) >= ? AND substr(at, 1, 10) < ?
          ORDER BY at, ${TYPE_ORDER}, booking_id`,
      )
      .all(...host, range.from, range.to) as unknown as {
      at: string;
      type: StatementType;
      booking_id: string;
      amount: number;
    }[];
    const { balance } = this.database
      .prepare(`${MOVEMENTS} SELECT COALESCE(SUM(amount), 0) AS balance FROM movements WHERE substr(at, 1, 10) < ?`)
      .get(...host, range.to) as { balance: number };
    return {
      lines: rows.map(row => ({ at: row.at, type: row.type, bookingId: row.booking_id, amount: row.amount })),
      balance,
    };
  }
}
