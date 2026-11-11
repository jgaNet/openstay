import type { Database } from '../database';
import { recordStatus } from './history';

/**
 * Ends the requests whose time has passed: each is marked `expired` and gives its nights back. Whether a request
 * holds its nights is also read straight from its expiry time (see `unavailable_nights` in the database), so a
 * request reads as expired the moment its time passes; this run only tidies the rows, so that a night can be
 * booked again in the same statement that frees it. Each request ended here gets an `expired` entry in its history,
 * by nobody, at the time it expired. Running it again changes nothing more. Call it inside a transaction.
 */
export async function expireRequests(database: Database, now: number): Promise<void> {
  const nowIso = new Date(now).toISOString();
  await database
    .prepare(
      `INSERT INTO booking_history (booking_id, status, by_account, at)
       SELECT id, 'expired', NULL, expires_at FROM bookings WHERE status = 'requested' AND expires_at <= ?`,
    )
    .run(nowIso);
  await database
    .prepare("UPDATE bookings SET status = 'expired' WHERE status = 'requested' AND expires_at <= ?")
    .run(nowIso);
  await database
    .prepare("DELETE FROM booked_nights WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'expired')")
    .run();
}

/**
 * Lapses the bookings whose payment is overdue: each confirmed booking whose payment deadline (`payment_due_at`) has passed,
 * and that no payment of it has succeeded for, nor been declared paid by its host. Each is marked `lapsed`, gives its nights
 * back, and gets a `lapsed` entry in its history, by nobody, at its deadline. A booking paid in time, or declared paid, is never
 * lapsed, and neither is one whose traveller's proof of transfer waits for its host (`proof-sent` or `unconfirmed`); once the
 * host contests it, a booking past its deadline lapses at the next run. Running it again changes nothing more. Call it inside a transaction.
 */
export async function lapseUnpaid(database: Database, now: number): Promise<void> {
  const overdue = await database
    .prepare(
      `SELECT id, payment_due_at AS due FROM bookings
        WHERE status = 'confirmed' AND payment_due_at <= ?
          AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = bookings.id AND p.status IN ('succeeded', 'declared'))
          AND NOT EXISTS (SELECT 1 FROM transfer_proofs t WHERE t.booking_id = bookings.id AND t.decision IS NULL)`,
    )
    .all<{ id: string; due: string }>(new Date(now).toISOString());
  for (const row of overdue) {
    await database.prepare("UPDATE bookings SET status = 'lapsed' WHERE id = ? AND status = 'confirmed'").run(row.id);
    await database.prepare('DELETE FROM booked_nights WHERE booking_id = ?').run(row.id);
    await recordStatus(database, row.id, 'lapsed', null, row.due);
  }
}
