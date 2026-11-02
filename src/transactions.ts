import type { DatabaseSync } from 'node:sqlite';

/**
 * Runs `work` in one transaction: every write it makes is kept, or none is. `IMMEDIATE` takes the database's write
 * lock before `work` reads anything, so when several servers share one database, a check and the writes after it
 * cannot be interleaved with another server's.
 *
 * Called while a transaction is already open, `work` joins it: it runs inside the open one, and what it writes is kept or
 * rolled back with that one. SQLite cannot begin a transaction within another.
 */
export function inTransaction<T>(database: DatabaseSync, work: () => T, mode: 'DEFERRED' | 'IMMEDIATE' = 'DEFERRED') {
  if (database.isTransaction) {
    return work();
  }
  database.exec(`BEGIN ${mode}`);
  try {
    const result = work();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}
