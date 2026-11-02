import type { DatabaseSync } from 'node:sqlite';
import { checkRange, NightRange } from '../listings/calendar';

/** A movement of money on a statement: a payment (`charge`), the provider's fee for it (`fee`), a refund, or a payout. */
export type MovementType = 'charge' | 'fee' | 'refund' | 'payout';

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
 * Every movement of money of the host's bookings, as a union with the columns `at`, `ord` (the order of kinds at one time: a
 * charge before its fee), `id`, `type`, `booking_id` and `amount`. It takes the host's id four times, one for each kind. A
 * payment is listed once it succeeded, its fee only when the provider took one; a refund once it succeeded; a payout once it
 * was paid. Each is dated by the provider's webhook (`settled_at`), or by its creation for a row settled before that was kept.
 */
const MOVEMENTS = `
  SELECT COALESCE(p.settled_at, p.created_at) AS at, 0 AS ord, p.id AS id, 'charge' AS type,
         p.booking_id AS booking_id, p.amount AS amount
    FROM payments p JOIN bookings b ON b.id = p.booking_id
   WHERE b.host_id = ? AND p.status = 'succeeded'
  UNION ALL
  SELECT COALESCE(p.settled_at, p.created_at), 1, p.id, 'fee', p.booking_id, -p.fee
    FROM payments p JOIN bookings b ON b.id = p.booking_id
   WHERE b.host_id = ? AND p.status = 'succeeded' AND p.fee > 0
  UNION ALL
  SELECT COALESCE(r.settled_at, r.created_at), 2, r.id, 'refund', r.booking_id, -r.amount
    FROM refunds r JOIN bookings b ON b.id = r.booking_id
   WHERE b.host_id = ? AND r.status = 'succeeded'
  UNION ALL
  SELECT COALESCE(o.settled_at, o.created_at), 3, o.id, 'payout', o.booking_id, -o.amount
    FROM payouts o
   WHERE o.host_id = ? AND o.status = 'paid'
`;

/**
 * The host's statement: where its money went over a range of dates. A line is a movement of money of a booking of the host's
 * listings, dated when the provider said it happened. The lines are those of the range (from `from` up to, not including,
 * `to`), oldest first; the balance is the sum of every line up to the end of the range, whatever came before it. The range is
 * checked (a 400 when it is not a valid query).
 */
export class HostStatement {
  constructor(private readonly database: DatabaseSync) {}

  statementOf(hostId: string, input: NightRange): Statement {
    const { from, to } = checkRange(input, 400);
    const start = `${from}T00:00:00.000Z`;
    const end = `${to}T00:00:00.000Z`;
    const hosts = [hostId, hostId, hostId, hostId];
    const { balance } = this.database
      .prepare(`SELECT COALESCE(SUM(amount), 0) AS balance FROM (${MOVEMENTS}) WHERE at < ?`)
      .get(...hosts, end) as unknown as { balance: number };
    const rows = this.database
      .prepare(`SELECT at, type, booking_id, amount FROM (${MOVEMENTS}) WHERE at >= ? AND at < ? ORDER BY at, ord, id`)
      .all(...hosts, start, end) as unknown as { at: string; type: MovementType; booking_id: string; amount: number }[];
    return {
      lines: rows.map(row => ({ at: row.at, type: row.type, bookingId: row.booking_id, amount: row.amount })),
      balance,
    };
  }
}
