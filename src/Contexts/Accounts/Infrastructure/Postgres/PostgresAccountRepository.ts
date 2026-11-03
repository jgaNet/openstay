import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';
import { Email } from '@SharedKernel/Domain';

import { Account } from '@Contexts/Accounts/Domain/Account/Account';
import { EmailAlreadyUsed } from '@Contexts/Accounts/Domain/Account/AccountExceptions';
import { IAccountRepository } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRepository';

import { isUniqueViolation, type PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

type AccountRow = {
  id: string;
  email: string | null;
  password_hash: string | null;
  roles: string;
  closed_at: string | null;
  version: number;
};

/** Accounts in the database. The version check is the write itself (UPDATE ... WHERE version = ?), so two writers cannot both win. */
export class PostgresAccountRepository implements IAccountRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findById(id: Id): Promise<Account | undefined> {
    const row = (await this.db.writer.get('SELECT * FROM accounts WHERE id = ?', id.value)) as AccountRow | undefined;
    return row ? this.toAccount(row) : undefined;
  }

  async findByEmail(email: Email): Promise<Account | undefined> {
    const row = (await this.db.writer.get('SELECT * FROM accounts WHERE email = ?', email.value)) as
      AccountRow | undefined;
    return row ? this.toAccount(row) : undefined;
  }

  async save(account: Account): Promise<IResult<unknown>> {
    const { id, email, passwordHash, roles, closedAt, version } = account.toSnapshot();
    try {
      if (version === 0) {
        await this.db.writer.run(
          'INSERT INTO accounts (id, email, password_hash, roles, closed_at, version) VALUES (?, ?, ?, ?, ?, ?)',
          id,
          email,
          passwordHash,
          JSON.stringify(roles),
          closedAt,
          1,
        );
        return Result.ok();
      }

      const { changes } = await this.db.writer.run(
        'UPDATE accounts SET email = ?, password_hash = ?, roles = ?, closed_at = ?, version = ? WHERE id = ? AND version = ?',
        email,
        passwordHash,
        JSON.stringify(roles),
        closedAt,
        version + 1,
        id,
        version,
      );
      if (Number(changes) === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Accounts', 'The account changed since it was read', { id }),
        );
      }
      return Result.ok();
    } catch (error) {
      // The database's own refusal, by the constraint it broke: an error from the driver is not an Error of this realm.
      if (isUniqueViolation(error) && (error as { constraint?: unknown }).constraint === 'accounts_email_key') {
        // Only a real email can break the unique constraint: a closed account's null email never does.
        return Result.fail(new EmailAlreadyUsed({ email: email ?? '' }));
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
      closedAt: row.closed_at,
      version: Number(row.version),
    });
  }
}
