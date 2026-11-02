import type { DatabaseSync } from 'node:sqlite';
import { recordStatus } from './history';

/**
 * Ends the requests whose time has passed: each is marked `expired` and gives its nights back. Whether a request
 * holds its nights is also read straight from its expiry time (see `unavailable_nights` in the database), so a
 * request reads as expired the moment its time passes; this run only tidies the rows, so that a night can be
 * booked again in the same statement that frees it. Each request ended here gets an `expired` entry in its history,
 * by nobody, at the time it expired. Running it again changes nothing more. Call it inside a transaction.
 */
export function expireRequests(database: DatabaseSync, now: number): void {
  const nowIso = new Date(now).toISOString();
  database
    .prepare(
      `INSERT INTO booking_history (booking_id, status, by_account, at)
       SELECT id, 'expired', NULL, expires_at FROM bookings WHERE status = 'requested' AND expires_at <= ?`,
    )
    .run(nowIso);
  database.prepare("UPDATE bookings SET status = 'expired' WHERE status = 'requested' AND expires_at <= ?").run(nowIso);
  database
    .prepare("DELETE FROM booked_nights WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'expired')")
    .run();
}

/**
 * Lapses the bookings whose payment is overdue: each confirmed booking whose payment deadline (`payment_due_at`) has passed,
 * and that no payment of it has succeeded for, nor been declared paid by its host. Each is marked `lapsed`, gives its nights
 * back, and gets a `lapsed` entry in its history, by nobody, at its deadline. A booking paid in time, or declared paid, is never
 * lapsed. Running it again changes nothing more. Call it inside a transaction.
 */
export function lapseUnpaid(database: DatabaseSync, now: number): void {
  const overdue = database
    .prepare(
      `SELECT id, payment_due_at AS due FROM bookings
        WHERE status = 'confirmed' AND payment_due_at <= ?
          AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = bookings.id AND p.status IN ('succeeded', 'declared'))`,
    )
    .all(new Date(now).toISOString()) as unknown as { id: string; due: string }[];
  for (const row of overdue) {
    database.prepare("UPDATE bookings SET status = 'lapsed' WHERE id = ? AND status = 'confirmed'").run(row.id);
    database.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(row.id);
    recordStatus(database, row.id, 'lapsed', null, row.due);
  }
}
