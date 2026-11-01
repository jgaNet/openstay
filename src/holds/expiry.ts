import type { DatabaseSync } from 'node:sqlite';

/**
 * Ends every hold whose time has passed at `at`: its nights are free again at once, and nothing has to ask for it first.
 * The sweep is one transaction, so a hold is never ended half way, and a sweep that runs inside another transaction
 * joins it. Most reads find nothing lapsed, and then take no write lock.
 */
export function releaseExpiredHolds(database: DatabaseSync, at: Date = new Date()): void {
  if (database.isTransaction) {
    sweep(database, at);
    return;
  }
  const anyLapsed = database.prepare('SELECT 1 FROM holds WHERE expires_at <= ? LIMIT 1').get(at.toISOString());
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
  // The nights go first: they refer to their hold.
  database.prepare('DELETE FROM held_nights WHERE hold_id IN (SELECT id FROM holds WHERE expires_at <= ?)').run(now);
  database.prepare('DELETE FROM holds WHERE expires_at <= ?').run(now);
}
