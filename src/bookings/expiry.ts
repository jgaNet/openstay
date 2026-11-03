import { Database, inWriteTransaction } from '../database';
import { recordBookingEvent } from './history';

/**
 * Releases the nights of every waiting request whose time has passed at `at`: they are free again, the request
 * reads as expired, and its history gains an `expired` change, made by nobody, dated when it lapsed. Nothing has to
 * ask for it first. The sweep is one transaction, so a request is never expired without its history, and a sweep
 * that runs inside another transaction joins it. A night held by a request is in `booked_nights` until this sweep
 * frees it.
 */
export async function releaseExpiredRequests(database: Database, at: Date = new Date()): Promise<void> {
  if (database.inTransaction()) {
    await sweep(database, at);
    return;
  }
  // Most reads find nothing lapsed, and then take no write lock.
  const anyLapsed = await database.get(
    `SELECT 1 FROM bookings WHERE status = 'requested' AND expires_at <= ? LIMIT 1`,
    [at.toISOString()],
  );
  if (anyLapsed === undefined) {
    return;
  }
  await inWriteTransaction(database, () => sweep(database, at));
}

async function sweep(database: Database, at: Date): Promise<void> {
  const now = at.toISOString();
  const lapsed = await database.all<{ id: string; expires_at: string }>(
    `SELECT id, expires_at FROM bookings WHERE status = 'requested' AND expires_at <= ? ORDER BY expires_at, seq`,
    [now],
  );
  for (const { id, expires_at } of lapsed) {
    await recordBookingEvent(database, id, { status: 'expired', by: null, at: expires_at });
  }
  await database.run(
    `DELETE FROM booked_nights
      WHERE booking_id IN (SELECT id FROM bookings WHERE status = 'requested' AND expires_at <= ?)`,
    [now],
  );
  await database.run(
    `UPDATE bookings SET status = 'expired', expires_at = NULL WHERE status = 'requested' AND expires_at <= ?`,
    [now],
  );
}
