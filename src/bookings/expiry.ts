import type { DatabaseSync } from 'node:sqlite';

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
