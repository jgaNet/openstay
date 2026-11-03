import type { Database } from '../database';
import { recordChange } from './booking-history';
import { expireRequests } from './request-expiry';

/**
 * The time a confirmed booking confirmed at `confirmedAt` owes its payment by: `ttlSeconds` seconds after it was confirmed.
 */
export function dueByOf(confirmedAt: string, ttlSeconds: number): string {
  return new Date(Date.parse(confirmedAt) + ttlSeconds * 1000).toISOString();
}

/**
 * The confirmed bookings whose deadline has passed by `cutoff` (`confirmed_at <= cutoff`), that no payment succeeded for and
 * that their host did not declare paid directly.
 */
const DUE_SQL = `SELECT id, confirmed_at FROM bookings
  WHERE status = 'confirmed' AND confirmed_at <= $1
    AND NOT EXISTS (SELECT 1 FROM payments WHERE payments.booking_id = bookings.id AND payments.status = 'succeeded')
    AND NOT EXISTS (SELECT 1 FROM declared_payments WHERE declared_payments.booking_id = bookings.id)`;

/**
 * Lapses every confirmed booking not paid by its deadline: its status becomes `lapsed`, its nights are free again, and the
 * lapse is recorded in its history, made by nobody and dated at the deadline. Nobody has to act first. A booking whose
 * payment succeeded is never lapsed, and a payment that succeeds later is refunded instead (see the refunds job). Nor is
 * one its host declared paid directly: that money was never OpenStay's to wait for. Inside a transaction already it joins
 * that one.
 */
export async function lapseUnpaid(db: Database, paymentTtlSeconds: number): Promise<void> {
  const cutoff = new Date(Date.now() - paymentTtlSeconds * 1000).toISOString();
  if ((await db.get(`${DUE_SQL} LIMIT 1`, [cutoff])) === undefined) {
    return;
  }
  await db.transaction(async () => {
    // Found again inside the transaction, so that a payment that succeeded meanwhile keeps its booking.
    const due = await db.all<{ id: string; confirmed_at: string }>(`${DUE_SQL} ORDER BY seq`, [cutoff]);
    for (const { id, confirmed_at } of due) {
      await recordChange(db, id, 'lapsed', null, dueByOf(confirmed_at, paymentTtlSeconds));
      await db.run('DELETE FROM booked_nights WHERE booking_id = $1', [id]);
      await db.run("UPDATE bookings SET status = 'lapsed' WHERE id = $1", [id]);
    }
  });
}

/**
 * Brings the bookings up to date with the time: waiting requests that expired are expired, and confirmed bookings past
 * their payment deadline are lapsed. Every read or write of bookings and of the nights they take runs this first, so
 * that no answer shows a stale status; the jobs run it too, so that nothing waits for a read.
 */
export async function settleBookings(db: Database, paymentTtlSeconds: number): Promise<void> {
  await expireRequests(db);
  await lapseUnpaid(db, paymentTtlSeconds);
}
