import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { EmailAlreadyUsed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';

import type { SqliteDatabase } from '@Contexts/Accounts/Infrastructure/Sqlite/SqliteDatabase';

type AccountRow = { id: string; email: string; password_hash: string; roles: string; version: number };

/** Accounts in the database. The version check is the write itself (UPDATE ... WHERE version = ?), so two writers cannot both win. */
export class SqliteAccountRepository implements IAccountRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findById(id: Id): Promise<Account | undefined> {
    const row = this.db.writer.prepare('SELECT * FROM accounts WHERE id = ?').get(id.value) as AccountRow | undefined;
    return row ? this.toAccount(row) : undefined;
  }

  async findByEmail(email: Email): Promise<Account | undefined> {
    const row = this.db.writer.prepare('SELECT * FROM accounts WHERE email = ?').get(email.value) as
      AccountRow | undefined;
    return row ? this.toAccount(row) : undefined;
  }

  async save(account: Account): Promise<IResult<unknown>> {
    const { id, email, passwordHash, roles, version } = account.toSnapshot();
    try {
      if (version === 0) {
        this.db.writer
          .prepare('INSERT INTO accounts (id, email, password_hash, roles, version) VALUES (?, ?, ?, ?, ?)')
          .run(id, email, passwordHash, JSON.stringify(roles), 1);
        return Result.ok();
      }

      const { changes } = this.db.writer
        .prepare(
          'UPDATE accounts SET email = ?, password_hash = ?, roles = ?, version = ? WHERE id = ? AND version = ?',
        )
        .run(email, passwordHash, JSON.stringify(roles), version + 1, id, version);
      if (Number(changes) === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Accounts', 'The account changed since it was read', { id }),
        );
      }
      return Result.ok();
    } catch (error) {
      // The database's own refusal, by its message: an error from the driver is not an Error of this realm.
      const message = (error as { message?: unknown } | null)?.message;
      if (typeof message === 'string' && /UNIQUE constraint failed: accounts\.email/.test(message)) {
        return Result.fail(new EmailAlreadyUsed({ email }));
      }
      return Result.fail(error);
    }
  }

  private toAccount(row: AccountRow): Account {
    return Account.fromSnapshot({
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      roles: JSON.parse(row.roles),
      version: Number(row.version),
    });
  }
}
