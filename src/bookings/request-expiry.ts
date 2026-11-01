import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database';

/**
 * Expires every waiting request whose time has run out: its status becomes `expired`, and its nights are free again.
 * Nobody has to act first: this runs before anything reads or takes nights or a booking's status, so a request is
 * expired as soon as its time has passed. Inside a transaction already it joins that one.
 */
export function expireRequests(db: DatabaseSync): void {
  const nowIso = new Date().toISOString();
  const anyDue = db
    .prepare("SELECT 1 FROM bookings WHERE status = 'requested' AND expires_at <= ? LIMIT 1")
    .get(nowIso);
  if (anyDue === undefined) {
    return;
  }
  transaction(db, () => {
    // The nights go first: they are found by the request's status, which the update below changes.
    db.prepare(
      `DELETE FROM booked_nights WHERE booking_id IN
         (SELECT id FROM bookings WHERE status = 'requested' AND expires_at <= ?)`,
    ).run(nowIso);
    db.prepare("UPDATE bookings SET status = 'expired' WHERE status = 'requested' AND expires_at <= ?").run(nowIso);
  });
}
