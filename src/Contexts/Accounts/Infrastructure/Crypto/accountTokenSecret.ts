import { randomBytes } from 'node:crypto';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

/** The key tokens are signed with: made once and kept in the database, so a restart keeps every token valid. */
export function accountTokenSecret(db: SqliteDatabase): string {
  return db.setting('token-secret', () => randomBytes(32).toString('hex'));
}
