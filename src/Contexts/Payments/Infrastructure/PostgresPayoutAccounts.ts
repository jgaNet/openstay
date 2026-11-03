import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  PayoutAccountSnapshot,
  PayoutAccountStatus,
  PayoutSchedule,
  Weekday,
} from '@Contexts/Payments/Domain/PayoutAccount/DTOs';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

/**
 * One row a payout account. `host_id` is unique: a host has one account, whatever the rule above it says, so storage refuses a
 * second one as well. The provider's account id is unique for the same reason.
 */
export const PAYOUT_ACCOUNTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payout_accounts (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    host_id TEXT NOT NULL UNIQUE,
    provider_account_id TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL,
    onboarding_url TEXT NOT NULL,
    schedule TEXT NOT NULL DEFAULT 'daily',
    weekday TEXT,
    version INTEGER NOT NULL
  );
`;

type PayoutAccountRow = {
  id: string;
  host_id: string;
  provider_account_id: string;
  status: PayoutAccountStatus;
  onboarding_url: string;
  schedule: PayoutSchedule;
  weekday: Weekday | null;
  version: number;
};

/**
 * The payout accounts in the database. A new account is written at version 0 and stored at 1; its status and schedule are stored at the
 * version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresPayoutAccounts implements IPayoutAccountRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', PAYOUT_ACCOUNTS_SCHEMA);
  }

  async findByHost(hostId: string): Promise<PayoutAccount | null> {
    const row = await this.database.get<PayoutAccountRow>('SELECT * FROM payout_accounts WHERE host_id = ?', hostId);
    return row ? PayoutAccount.fromSnapshot(toSnapshot(row)) : null;
  }

  async findByProviderAccountId(providerAccountId: string): Promise<PayoutAccount | null> {
    const row = await this.database.get<PayoutAccountRow>(
      'SELECT * FROM payout_accounts WHERE provider_account_id = ?',
      providerAccountId,
    );
    return row ? PayoutAccount.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(account: PayoutAccount): Promise<IResult<undefined>> {
    const s = account.toSnapshot();
    try {
      if (account.version === 0) {
        await this.database.run(
          'INSERT INTO payout_accounts (id, host_id, provider_account_id, status, onboarding_url, schedule, weekday, version) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
          s.id,
          s.hostId,
          s.providerAccountId,
          s.status,
          s.onboardingUrl,
          s.schedule,
          s.weekday,
        );
        return Result.ok();
      }

      const changes = await this.database.run(
        'UPDATE payout_accounts SET status = ?, schedule = ?, weekday = ?, version = ? WHERE id = ? AND version = ?',
        s.status,
        s.schedule,
        s.weekday,
        account.version + 1,
        s.id,
        account.version,
      );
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
    schedule: row.schedule,
    weekday: row.weekday,
    version: row.version,
  };
}
