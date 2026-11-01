import type { DatabaseSync } from 'node:sqlite';

/**
 * Ends the requests whose time has passed: each is marked `expired` and gives its nights back. Whether a request
 * holds its nights is also read straight from its expiry time (see `unavailable_nights` in the database), so a
 * request reads as expired the moment its time passes; this run only tidies the rows, so that a night can be
 * booked again in the same statement that frees it. Running it again changes nothing more.
 */
export function expireRequests(database: DatabaseSync, now: number): void {
  database
    .prepare("UPDATE bookings SET status = 'expired' WHERE status = 'requested' AND expires_at <= ?")
    .run(new Date(now).toISOString());
  database
    .prepare("DELETE FROM booked_nights WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'expired')")
    .run();
}
