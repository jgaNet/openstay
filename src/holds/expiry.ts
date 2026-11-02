import type { Database } from '../database';

/**
 * Removes the holds whose time has passed, and the nights they held. Whether a hold holds its nights is also read
 * straight from its expiry time (see `held_nights_now` in the database), so a hold reads as ended the moment its time
 * passes; this run only tidies the rows, so that a night can be held again in the same statement that frees it.
 * Running it again changes nothing more. Call it inside a transaction.
 */
export async function expireHolds(database: Database, now: number): Promise<void> {
  const nowIso = new Date(now).toISOString();
  await database
    .prepare('DELETE FROM held_nights WHERE hold_id IN (SELECT id FROM holds WHERE expires_at <= ?)')
    .run(nowIso);
  await database.prepare('DELETE FROM holds WHERE expires_at <= ?').run(nowIso);
}
