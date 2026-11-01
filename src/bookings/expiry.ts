import type { DatabaseSync } from 'node:sqlite';

/**
 * Releases the nights of every waiting request whose time has passed at `at`: they are free again, and the request
 * reads as expired. Nothing has to ask for it first. Each statement is idempotent, so a sweep cut short is finished by
 * the next one. A night held by a request is in `booked_nights` until this sweep frees it.
 */
export function releaseExpiredRequests(database: DatabaseSync, at: Date = new Date()): void {
  const now = at.toISOString();
  database
    .prepare(
      `DELETE FROM booked_nights
        WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'requested' AND expires_at <= ?)`,
    )
    .run(now);
  database
    .prepare(`UPDATE bookings SET status = 'expired', expires_at = NULL WHERE status = 'requested' AND expires_at <= ?`)
    .run(now);
}
