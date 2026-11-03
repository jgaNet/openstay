import { Database, inWriteTransaction } from '../database';
import { secondsFromEnvironment } from '../seconds';
import { recordBookingEvent } from './history';

/** How long a confirmed booking has to be paid, in seconds, when `PAYMENT_TTL_SECONDS` is not set. */
export const DEFAULT_PAYMENT_TTL_SECONDS = 3600;

/**
 * How long a confirmed booking has to be paid, from `PAYMENT_TTL_SECONDS`. Unset or empty is the default. Anything else
 * that is not a whole number of seconds, 1 or more, stops the application from starting.
 */
export function paymentTtlFromEnvironment(value: string | undefined): number {
  return secondsFromEnvironment('PAYMENT_TTL_SECONDS', value, DEFAULT_PAYMENT_TTL_SECONDS);
}

/** The time a booking confirmed at `confirmedAt` owes its payment by: the confirmation plus `ttlSeconds`, as an ISO time. */
export function paymentDueBy(confirmedAt: Date, ttlSeconds: number): string {
  return new Date(confirmedAt.getTime() + ttlSeconds * 1000).toISOString();
}

/**
 * The confirmed bookings past their time to pay at `at`, which no payment of them has paid and their host has not declared
 * paid. A booking declared paid is settled outside OpenStay, so it does not lapse.
 */
const LAPSING = `SELECT b.id, b.payment_due_by FROM bookings AS b
  WHERE b.status = 'confirmed' AND b.payment_due_by <= ?
    AND NOT EXISTS (SELECT 1 FROM payments AS p WHERE p.booking_id = b.id AND p.status = 'paid')
    AND NOT EXISTS (SELECT 1 FROM declared_payments AS d WHERE d.booking_id = b.id)
  ORDER BY b.payment_due_by, b.seq`;

/**
 * Lapses every confirmed booking still unpaid past its time to pay at `at`: its nights are free again, its history gains a
 * `lapsed` step made by nobody, dated when it lapsed, and it is no longer paid, cancelled or changed. Nothing has to ask for
 * it first. The sweep is one transaction, and a sweep that runs inside another transaction joins it. Most reads find nothing
 * lapsed, and then take no write lock.
 */
export async function releaseLapsedBookings(database: Database, at: Date = new Date()): Promise<void> {
  if (database.inTransaction()) {
    await sweep(database, at);
    return;
  }
  const anyLapsing = await database.get(`${LAPSING} LIMIT 1`, [at.toISOString()]);
  if (anyLapsing === undefined) {
    return;
  }
  await inWriteTransaction(database, () => sweep(database, at));
}

/** Lapses one confirmed booking, dated `at` (its time to pay, an ISO time). */
export async function lapseBooking(database: Database, bookingId: string, at: string): Promise<void> {
  await recordBookingEvent(database, bookingId, { status: 'lapsed', by: null, at });
  await database.run('DELETE FROM booked_nights WHERE booking_id = ?', [bookingId]);
  await database.run(`UPDATE bookings SET status = 'lapsed' WHERE id = ?`, [bookingId]);
}

async function sweep(database: Database, at: Date): Promise<void> {
  const lapsing = await database.all<{ id: string; payment_due_by: string }>(LAPSING, [at.toISOString()]);
  for (const { id, payment_due_by } of lapsing) {
    await lapseBooking(database, id, payment_due_by);
  }
}
