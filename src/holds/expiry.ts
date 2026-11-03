import type { Database } from '../database';
import { inWriteTransaction } from '../database';

/**
 * Ends every hold whose time has passed at `at`: its nights are free again at once, and nothing has to ask for it first.
 * The sweep is one transaction, so a hold is never ended half way, and a sweep that runs inside another transaction
 * joins it. Most reads find nothing lapsed, and then take no write lock.
 */
export async function releaseExpiredHolds(database: Database, at: Date = new Date()): Promise<void> {
  if (database.inTransaction()) {
    await sweep(database, at);
    return;
  }
  const anyLapsed = await database.get('SELECT 1 FROM holds WHERE expires_at <= ? LIMIT 1', [at.toISOString()]);
  if (anyLapsed === undefined) {
    return;
  }
  await inWriteTransaction(database, () => sweep(database, at));
}

async function sweep(database: Database, at: Date): Promise<void> {
  const now = at.toISOString();
  // The nights go first: they refer to their hold.
  await database.run('DELETE FROM held_nights WHERE hold_id IN (SELECT id FROM holds WHERE expires_at <= ?)', [now]);
  await database.run('DELETE FROM holds WHERE expires_at <= ?', [now]);
}
