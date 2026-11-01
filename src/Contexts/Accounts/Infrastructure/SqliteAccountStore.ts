import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';

import { AccountSnapshot } from '@Contexts/Accounts/Domain/Account/DTOs';

export type AccountRow = {
  id: string;
  email: string;
  password_hash: string;
  roles: string;
  registered_at: string;
  version: number;
};

/** The `accounts` table, which the repository writes and the queries read. */
export function accountsTable(source: SqliteDataSource): SqliteDataSource {
  source.database.exec(`CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    roles TEXT NOT NULL,
    registered_at TEXT NOT NULL,
    version INTEGER NOT NULL
  )`);
  return source;
}

export function toSnapshot(row: AccountRow): AccountSnapshot {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    roles: JSON.parse(row.roles),
    registeredAt: row.registered_at,
    version: row.version,
  };
}
