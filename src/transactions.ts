import type { DatabaseSync } from 'node:sqlite';

/**
 * Runs `work` in one transaction: every write it makes is kept, or none is. `IMMEDIATE` takes the database's write
 * lock before `work` reads anything, so when several servers share one database, a check and the writes after it
 * cannot be interleaved with another server's.
 */
export function inTransaction<T>(database: DatabaseSync, work: () => T, mode: 'DEFERRED' | 'IMMEDIATE' = 'DEFERRED') {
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
