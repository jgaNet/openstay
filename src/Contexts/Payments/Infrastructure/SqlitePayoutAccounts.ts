import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { PayoutAccountSnapshot, PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/**
 * One row a payout account. `host_id` is unique: a host has one account, whatever the rule above it says, so storage refuses a
 * second one as well. The provider's account id is unique for the same reason.
 */
export const PAYOUT_ACCOUNTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payout_accounts (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL UNIQUE,
    provider_account_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL,
    onboarding_url TEXT NOT NULL,
    version INTEGER NOT NULL
  );
`;

type PayoutAccountRow = {
  id: string;
  host_id: string;
  provider_account_id: string;
  status: PayoutAccountStatus;
  onboarding_url: string;
  version: number;
};

/**
 * The payout accounts in the database. A new account is written at version 0 and stored at 1; its status is stored at the
 * version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class SqlitePayoutAccounts implements IPayoutAccountRepository {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(PAYOUT_ACCOUNTS_SCHEMA);
  }

  async findByHost(hostId: string): Promise<PayoutAccount | null> {
    const row = this.database.connection.prepare('SELECT * FROM payout_accounts WHERE host_id = ?').get(hostId) as
      PayoutAccountRow | undefined;
    return row ? PayoutAccount.fromSnapshot(toSnapshot(row)) : null;
  }

  async findByProviderAccountId(providerAccountId: string): Promise<PayoutAccount | null> {
    const row = this.database.connection
      .prepare('SELECT * FROM payout_accounts WHERE provider_account_id = ?')
      .get(providerAccountId) as PayoutAccountRow | undefined;
    return row ? PayoutAccount.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(account: PayoutAccount): Promise<IResult<undefined>> {
    const s = account.toSnapshot();
    try {
      if (account.version === 0) {
        this.database.connection
          .prepare(
            'INSERT INTO payout_accounts (id, host_id, provider_account_id, status, onboarding_url, version) VALUES (?, ?, ?, ?, ?, 1)',
          )
          .run(s.id, s.hostId, s.providerAccountId, s.status, s.onboardingUrl);
        return Result.ok();
      }

      const { changes } = this.database.connection
        .prepare('UPDATE payout_accounts SET status = ?, version = ? WHERE id = ? AND version = ?')
        .run(s.status, account.version + 1, s.id, account.version);
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'A payout account changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: PayoutAccountRow): PayoutAccountSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    providerAccountId: row.provider_account_id,
    status: row.status,
    onboardingUrl: row.onboarding_url,
    version: row.version,
  };
}
