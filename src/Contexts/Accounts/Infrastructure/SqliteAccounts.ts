import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';
import { Email } from '@SharedKernel/Domain';

import { Account, AccountSnapshot } from '@Contexts/Accounts/Domain/Account/Account';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';

export const ACCOUNTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    roles TEXT NOT NULL,
    version INTEGER NOT NULL
  );
`;

type Row = { id: string; email: string; password_hash: string; roles: string; version: number };

/**
 * The accounts in the database. The version is the optimistic-concurrency check (ADR 8): an
 * account read at version n is stored at n + 1 only if the row is still at n, and otherwise the
 * save is a conflict the handler re-decides.
 */
export class SqliteAccounts implements IAccounts {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(ACCOUNTS_SCHEMA);
  }

  async findByEmail(email: Email): Promise<Account | null> {
    const row = this.database.connection
      .prepare('SELECT id, email, password_hash, roles, version FROM accounts WHERE email = ?')
      .get(email.value) as Row | undefined;
    return row ? Account.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(account: Account): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const snapshot = account.toSnapshot();

    if (account.version === 0) {
      connection
        .prepare('INSERT INTO accounts (id, email, password_hash, roles, version) VALUES (?, ?, ?, ?, ?)')
        .run(snapshot.id, snapshot.email, snapshot.passwordHash, JSON.stringify(snapshot.roles), 1);
      return Result.ok();
    }

    const { changes } = connection
      .prepare('UPDATE accounts SET email = ?, password_hash = ?, roles = ?, version = ? WHERE id = ? AND version = ?')
      .run(
        snapshot.email,
        snapshot.passwordHash,
        JSON.stringify(snapshot.roles),
        account.version + 1,
        snapshot.id,
        account.version,
      );

    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Accounts', 'The account changed since it was read', { id: snapshot.id }),
      );
    }
    return Result.ok();
  }
}

function toSnapshot(row: Row): AccountSnapshot {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    roles: JSON.parse(row.roles),
    version: row.version,
  };
}
