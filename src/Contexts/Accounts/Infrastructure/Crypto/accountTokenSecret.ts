import { randomBytes } from 'node:crypto';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

/** The key tokens are signed with: made once and kept in the database, so a restart keeps every token valid. */
export function accountTokenSecret(db: PostgresDatabase): Promise<string> {
  return db.setting('token-secret', () => randomBytes(32).toString('hex'));
}
