import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDataSource } from '@Architecture/Infrastructure/DataSources/SqliteDataSource';
import { SqliteUnitOfWork } from '@Architecture/Infrastructure/UnitOfWork/SqliteUnitOfWork';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';
import { AccountRow, accountsTable, toSnapshot } from '@Contexts/Accounts/Infrastructure/SqliteAccountStore';

/**
 * Accounts in SQLite. A save joins the unit of work's transaction, so the account is stored with
 * the facts it recorded (the outbox) or not at all; the version is checked when asked, and again
 * by the write itself at commit (UPDATE ... WHERE version = ?), which is the check that is atomic.
 */
export class SqliteAccountRepository implements IAccountRepository {
  constructor(private readonly source: SqliteDataSource) {
    accountsTable(source);
  }

  async findById(id: string): Promise<Account | null> {
    const row = this.source.database.prepare('SELECT * FROM accounts WHERE id = ?').get(id) as AccountRow | undefined;
    return row ? Account.fromSnapshot(toSnapshot(row)) : null;
  }

  async findByEmail(email: Email): Promise<Account | null> {
    const row = this.source.database.prepare('SELECT * FROM accounts WHERE email = ?').get(email.value) as
      AccountRow | undefined;
    return row ? Account.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(account: Account): Promise<IResult<void>> {
    const stored = this.source.database.prepare('SELECT version FROM accounts WHERE id = ?').get(account._id.value) as
      { version: number } | undefined;
    if ((stored?.version ?? 0) !== account.version) {
      return Result.fail(
        new ConcurrencyConflictException('Accounts', 'The account changed since it was read', {
          id: account._id.value,
        }),
      );
    }

    const { id, email, passwordHash, roles, registeredAt, version } = account.toSnapshot();
    SqliteUnitOfWork.write(this.source, database => {
      const changes = stored
        ? database
            .prepare(
              'UPDATE accounts SET email = ?, password_hash = ?, roles = ?, version = ? WHERE id = ? AND version = ?',
            )
            .run(email, passwordHash, JSON.stringify(roles), version + 1, id, version).changes
        : database
            .prepare(
              'INSERT INTO accounts (id, email, password_hash, roles, registered_at, version) VALUES (?, ?, ?, ?, ?, ?)',
            )
            .run(id, email, passwordHash, JSON.stringify(roles), registeredAt, version + 1).changes;
      if (changes !== 1) throw new Error(`Account ${id} changed since it was read`);
    });
    return Result.ok();
  }
}
