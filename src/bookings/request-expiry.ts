import type { Database } from '../database';
import { recordChange } from './booking-history';

/**
 * Expires every waiting request whose time has run out: its status becomes `expired`, its nights are free again, and the
 * expiry is recorded in its history, made by nobody and dated at the expiry. Nobody has to act first: this runs before
 * anything reads or takes nights or a booking's status, so a request is expired as soon as its time has passed. Inside a
 * transaction already it joins that one.
 */
export async function expireRequests(db: Database): Promise<void> {
  const nowIso = new Date().toISOString();
  const anyDue = await db.get("SELECT 1 FROM bookings WHERE status = 'requested' AND expires_at <= $1 LIMIT 1", [
    nowIso,
  ]);
  if (anyDue === undefined) {
    return;
  }
  await db.transaction(async () => {
    // Found again inside the transaction, so that a request decided meanwhile is not expired.
    const due = await db.all<{ id: string; expires_at: string }>(
      "SELECT id, expires_at FROM bookings WHERE status = 'requested' AND expires_at <= $1 ORDER BY seq",
      [nowIso],
    );
    for (const { id, expires_at } of due) {
      await recordChange(db, id, 'expired', null, expires_at);
    }
    // The nights go first: they are found by the request's status, which the update below changes.
    await db.run(
      `DELETE FROM booked_nights WHERE booking_id IN
         (SELECT id FROM bookings WHERE status = 'requested' AND expires_at <= $1)`,
      [nowIso],
    );
    await db.run("UPDATE bookings SET status = 'expired' WHERE status = 'requested' AND expires_at <= $1", [nowIso]);
  });
}
