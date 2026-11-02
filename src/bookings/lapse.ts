import type { DatabaseSync } from 'node:sqlite';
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
  ORDER BY b.payment_due_by, b.rowid`;

/**
 * Lapses every confirmed booking still unpaid past its time to pay at `at`: its nights are free again, its history gains a
 * `lapsed` step made by nobody, dated when it lapsed, and it is no longer paid, cancelled or changed. Nothing has to ask for
 * it first. The sweep is one transaction, and a sweep that runs inside another transaction joins it. Most reads find nothing
 * lapsed, and then take no write lock.
 */
export function releaseLapsedBookings(database: DatabaseSync, at: Date = new Date()): void {
  if (database.isTransaction) {
    sweep(database, at);
    return;
  }
  const anyLapsing = database.prepare(`${LAPSING} LIMIT 1`).get(at.toISOString());
  if (anyLapsing === undefined) {
    return;
  }
  database.exec('BEGIN IMMEDIATE;');
  try {
    sweep(database, at);
    database.exec('COMMIT;');
  } catch (error) {
    database.exec('ROLLBACK;');
    throw error;
  }
}

/** Lapses one confirmed booking, dated `at` (its time to pay, an ISO time). */
export function lapseBooking(database: DatabaseSync, bookingId: string, at: string): void {
  recordBookingEvent(database, bookingId, { status: 'lapsed', by: null, at });
  database.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(bookingId);
  database.prepare(`UPDATE bookings SET status = 'lapsed' WHERE id = ?`).run(bookingId);
}

function sweep(database: DatabaseSync, at: Date): void {
  const lapsing = database.prepare(LAPSING).all(at.toISOString()) as { id: string; payment_due_by: string }[];
  for (const { id, payment_due_by } of lapsing) {
    lapseBooking(database, id, payment_due_by);
  }
}
