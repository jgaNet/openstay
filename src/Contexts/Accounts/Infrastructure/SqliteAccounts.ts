import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account';
import { AccountRole } from '@Contexts/Accounts/Domain/AccountRoles';
import { IAccountContacts } from '@Contexts/Accounts/Domain/Ports/IAccountContacts';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Ports/IAccountRoles';
import { IAccounts } from '@Contexts/Accounts/Application/Ports/IAccounts';
import { IAccountQueries } from '@Contexts/Accounts/Application/Ports/IAccountQueries';
import { AccountCredentials } from '@Contexts/Accounts/Application/ReadModel/AccountCredentials';
import { AccountReadModel } from '@Contexts/Accounts/Application/ReadModel/AccountReadModel';

type AccountRow = { id: string; email: string; password_hash: string; roles: string; version: number };

/** The accounts in the application's database: the write side and the read side of one table. */
export class SqliteAccounts implements IAccounts, IAccountQueries, IAccountRoles, IAccountContacts {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        roles TEXT NOT NULL,
        version INTEGER NOT NULL
      )
    `);
  }

  async save(account: Account): Promise<void> {
    this.database.connection
      .prepare('INSERT INTO accounts (id, email, password_hash, roles, version) VALUES (?, ?, ?, ?, ?)')
      .run(
        account._id.value,
        account.email.value,
        account.passwordHash,
        JSON.stringify(account.roles.values),
        account.version + 1,
      );
  }

  async findByEmail(email: Email): Promise<Account | null> {
    const row = this.database.connection.prepare('SELECT * FROM accounts WHERE email = ?').get(email.value) as
      AccountRow | undefined;
    return row ? Account.fromSnapshot(toSnapshot(row)) : null;
  }

  async findById(id: string): Promise<AccountReadModel | null> {
    const row = this.database.connection.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as
      AccountRow | undefined;
    if (!row) return null;
    return { id: row.id, email: row.email, roles: JSON.parse(row.roles) };
  }

  async rolesOf(accountId: string): Promise<AccountRole[] | null> {
    const row = this.database.connection.prepare('SELECT roles FROM accounts WHERE id = ?').get(accountId) as
      Pick<AccountRow, 'roles'> | undefined;
    return row ? (JSON.parse(row.roles) as AccountRole[]) : null;
  }

  async emailOf(accountId: string): Promise<string | null> {
    const row = this.database.connection.prepare('SELECT email FROM accounts WHERE id = ?').get(accountId) as
      Pick<AccountRow, 'email'> | undefined;
    return row ? row.email : null;
  }

  async findCredentialsByEmail(email: string): Promise<AccountCredentials | null> {
    const row = this.database.connection
      .prepare('SELECT id, password_hash FROM accounts WHERE email = ?')
      .get(email) as Pick<AccountRow, 'id' | 'password_hash'> | undefined;
    if (!row) return null;
    return { id: row.id, passwordHash: row.password_hash };
  }
}

function toSnapshot(row: AccountRow) {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    roles: JSON.parse(row.roles) as string[],
    version: row.version,
  };
}
