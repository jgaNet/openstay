import type { DatabaseSync } from 'node:sqlite';
import { recordBookingEvent } from './history';

/**
 * Releases the nights of every waiting request whose time has passed at `at`: they are free again, the request
 * reads as expired, and its history gains an `expired` change, made by nobody, dated when it lapsed. Nothing has to
 * ask for it first. The sweep is one transaction, so a request is never expired without its history, and a sweep
 * that runs inside another transaction joins it. A night held by a request is in `booked_nights` until this sweep
 * frees it.
 */
export function releaseExpiredRequests(database: DatabaseSync, at: Date = new Date()): void {
  if (database.isTransaction) {
    sweep(database, at);
    return;
  }
  // Most reads find nothing lapsed, and then take no write lock.
  const anyLapsed = database
    .prepare(`SELECT 1 FROM bookings WHERE status = 'requested' AND expires_at <= ? LIMIT 1`)
    .get(at.toISOString());
  if (anyLapsed === undefined) {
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

function sweep(database: DatabaseSync, at: Date): void {
  const now = at.toISOString();
  const lapsed = database
    .prepare(
      `SELECT id, expires_at FROM bookings WHERE status = 'requested' AND expires_at <= ? ORDER BY expires_at, rowid`,
    )
    .all(now) as { id: string; expires_at: string }[];
  for (const { id, expires_at } of lapsed) {
    recordBookingEvent(database, id, { status: 'expired', by: null, at: expires_at });
  }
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
