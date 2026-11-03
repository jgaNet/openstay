import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';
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
export class PostgresAccounts implements IAccounts, IAccountQueries, IAccountRoles, IAccountContacts {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS accounts',
      `CREATE TABLE IF NOT EXISTS accounts.accounts (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        roles TEXT NOT NULL,
        version INTEGER NOT NULL
      )`,
    );
  }

  async save(account: Account): Promise<void> {
    await this.database.query(
      'INSERT INTO accounts.accounts (id, email, password_hash, roles, version) VALUES ($1, $2, $3, $4, $5)',
      [
        account._id.value,
        account.email.value,
        account.passwordHash,
        JSON.stringify(account.roles.values),
        account.version + 1,
      ],
    );
  }

  async load(id: string): Promise<Account | null> {
    const { rows } = await this.database.query<AccountRow>('SELECT * FROM accounts.accounts WHERE id = $1', [id]);
    return rows[0] ? Account.fromSnapshot(toSnapshot(rows[0])) : null;
  }

  /**
   * A closed account leaves the table: its row, with its email and password hash, is deleted, so the email is free for a new account
   * and nothing signs in to it (ADR 54). Saved over the version it was read at, as the other writes are.
   */
  async remove(account: Account): Promise<IResult<unknown>> {
    const removed = await this.database.query('DELETE FROM accounts.accounts WHERE id = $1 AND version = $2', [
      account._id.value,
      account.version,
    ]);
    if (removed.rowCount === 0) {
      return Result.fail(new ConcurrencyConflictException('Accounts', 'The account changed since it was read'));
    }
    return Result.ok();
  }

  async findByEmail(email: Email): Promise<Account | null> {
    const { rows } = await this.database.query<AccountRow>('SELECT * FROM accounts.accounts WHERE email = $1', [
      email.value,
    ]);
    const row = rows[0];
    return row ? Account.fromSnapshot(toSnapshot(row)) : null;
  }

  async findById(id: string): Promise<AccountReadModel | null> {
    const { rows } = await this.database.query<AccountRow>('SELECT * FROM accounts.accounts WHERE id = $1', [id]);
    const row = rows[0];
    if (!row) return null;
    return { id: row.id, email: row.email, roles: JSON.parse(row.roles) };
  }

  async rolesOf(accountId: string): Promise<AccountRole[] | null> {
    const { rows } = await this.database.query<Pick<AccountRow, 'roles'>>(
      'SELECT roles FROM accounts.accounts WHERE id = $1',
      [accountId],
    );
    const row = rows[0];
    return row ? (JSON.parse(row.roles) as AccountRole[]) : null;
  }

  async emailOf(accountId: string): Promise<string | null> {
    const { rows } = await this.database.query<Pick<AccountRow, 'email'>>(
      'SELECT email FROM accounts.accounts WHERE id = $1',
      [accountId],
    );
    const row = rows[0];
    return row ? row.email : null;
  }

  async findCredentialsByEmail(email: string): Promise<AccountCredentials | null> {
    const { rows } = await this.database.query<Pick<AccountRow, 'id' | 'password_hash'>>(
      'SELECT id, password_hash FROM accounts.accounts WHERE email = $1',
      [email],
    );
    const row = rows[0];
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
