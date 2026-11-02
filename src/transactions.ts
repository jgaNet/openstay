import type { Database } from './database';

/**
 * Runs `work` in one transaction: every write it makes is kept, or none is. See `Database.transaction`: the transaction takes
 * the database's write lock before `work` reads anything, so when several servers share one database, a check and the writes
 * after it cannot be interleaved with another server's. Called inside a transaction already open on `database`, `work` joins it.
 */
export function inTransaction<T>(database: Database, work: () => Promise<T>): Promise<T> {
  return database.transaction(work);
}
