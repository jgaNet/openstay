import type { DatabaseSync } from 'node:sqlite';
import type { Movement, MovementType } from './statement';

/** Reads the movements of money of a host's bookings, from the database. */
export class StatementStore {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * The movements of money of the bookings `hostId` hosts, on the days before `to` (`YYYY-MM-DD`), in no order. Only what the
   * provider has settled counts: a payment that succeeded (its charge and its fee), a refund that succeeded, a dispute closed
   * as lost, and a payout that was paid. Each is at the time the provider settled it. A pending or failed refund or payout,
   * and a dispute open or won, is not one.
   */
  movementsOf(hostId: string, to: string): Movement[] {
    const rows = this.db
      .prepare(
        `SELECT payments.paid_at AS at, 'charge' AS type, payments.booking_id AS booking_id, payments.amount AS amount
           FROM payments JOIN bookings ON bookings.id = payments.booking_id
           WHERE bookings.host_id = ? AND payments.status = 'succeeded' AND substr(payments.paid_at, 1, 10) < ?
         UNION ALL
         SELECT payments.paid_at, 'fee', payments.booking_id, -COALESCE(payments.fee, 0)
           FROM payments JOIN bookings ON bookings.id = payments.booking_id
           WHERE bookings.host_id = ? AND payments.status = 'succeeded' AND substr(payments.paid_at, 1, 10) < ?
         UNION ALL
         SELECT refunds.succeeded_at, 'refund', refunds.booking_id, -refunds.amount
           FROM refunds JOIN bookings ON bookings.id = refunds.booking_id
           WHERE bookings.host_id = ? AND refunds.status = 'succeeded' AND substr(refunds.succeeded_at, 1, 10) < ?
         UNION ALL
         SELECT disputes.closed_at, 'dispute', disputes.booking_id, -disputes.amount
           FROM disputes JOIN bookings ON bookings.id = disputes.booking_id
           WHERE bookings.host_id = ? AND disputes.status = 'lost' AND substr(disputes.closed_at, 1, 10) < ?
         UNION ALL
         SELECT payouts.paid_at, 'payout', payouts.booking_id, -payouts.amount
           FROM payouts
           WHERE payouts.host_id = ? AND payouts.status = 'paid' AND substr(payouts.paid_at, 1, 10) < ?`,
      )
      .all(hostId, to, hostId, to, hostId, to, hostId, to, hostId, to) as unknown as {
      at: string;
      type: MovementType;
      booking_id: string;
      amount: number;
    }[];
    return rows.map(row => ({ at: row.at, type: row.type, bookingId: row.booking_id, amount: row.amount }));
  }

  /**
   * The movements of money of every host's bookings settled on the UTC day `day` (`YYYY-MM-DD`), in no order. They are the
   * ones `movementsOf` counts: only what the provider has settled, each at the time it settled.
   */
  settledOn(day: string): Movement[] {
    const rows = this.db
      .prepare(
        `SELECT payments.paid_at AS at, 'charge' AS type, payments.booking_id AS booking_id, payments.amount AS amount
           FROM payments WHERE payments.status = 'succeeded' AND substr(payments.paid_at, 1, 10) = ?
         UNION ALL
         SELECT payments.paid_at, 'fee', payments.booking_id, -COALESCE(payments.fee, 0)
           FROM payments WHERE payments.status = 'succeeded' AND substr(payments.paid_at, 1, 10) = ?
         UNION ALL
         SELECT refunds.succeeded_at, 'refund', refunds.booking_id, -refunds.amount
           FROM refunds WHERE refunds.status = 'succeeded' AND substr(refunds.succeeded_at, 1, 10) = ?
         UNION ALL
         SELECT disputes.closed_at, 'dispute', disputes.booking_id, -disputes.amount
           FROM disputes WHERE disputes.status = 'lost' AND substr(disputes.closed_at, 1, 10) = ?
         UNION ALL
         SELECT payouts.paid_at, 'payout', payouts.booking_id, -payouts.amount
           FROM payouts WHERE payouts.status = 'paid' AND substr(payouts.paid_at, 1, 10) = ?`,
      )
      .all(day, day, day, day, day) as unknown as {
      at: string;
      type: MovementType;
      booking_id: string;
      amount: number;
    }[];
    return rows.map(row => ({ at: row.at, type: row.type, bookingId: row.booking_id, amount: row.amount }));
  }
}
