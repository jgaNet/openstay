import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

import { IPayoutAccountQueries } from '@Contexts/Payments/Application/Ports/IPayoutAccountQueries';
import { IPayoutAccounts } from '@Contexts/Payments/Application/Ports/IPayoutAccounts';
import { PayoutAccountReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutAccountReadModel';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountStatus';

type Row = {
  id: string;
  host_id: string;
  provider_account_id: string;
  onboarding_url: string;
  status: string;
  status_at: number;
  version: number;
};

/** The payout accounts in the application's database: one row per host, written at the version it was read at (ADR 8). */
export class SqlitePayoutAccounts implements IPayoutAccounts, IPayoutAccountQueries {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS payout_accounts (
        id TEXT PRIMARY KEY,
        host_id TEXT NOT NULL UNIQUE,
        provider_account_id TEXT NOT NULL UNIQUE,
        onboarding_url TEXT NOT NULL,
        status TEXT NOT NULL,
        status_at INTEGER NOT NULL,
        version INTEGER NOT NULL
      );
    `);
  }

  async load(hostId: string): Promise<PayoutAccount | null> {
    return this.one('SELECT * FROM payout_accounts WHERE host_id = ?', hostId);
  }

  async findByProvider({
    providerAccountId,
    reference,
  }: {
    providerAccountId?: string;
    reference?: string;
  }): Promise<PayoutAccount | null> {
    const byId = providerAccountId
      ? await this.one('SELECT * FROM payout_accounts WHERE provider_account_id = ?', providerAccountId)
      : null;
    if (byId) return byId;
    return reference ? this.load(reference) : null;
  }

  async save(account: PayoutAccount): Promise<IResult<unknown>> {
    const snapshot = account.toSnapshot();
    const connection = this.database.connection;
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Payments', 'The payout account changed since it was read'));

    if (snapshot.version === 0) {
      try {
        connection
          .prepare(
            `INSERT INTO payout_accounts (id, host_id, provider_account_id, onboarding_url, status, status_at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            snapshot.id,
            snapshot.hostId,
            snapshot.providerAccountId,
            snapshot.onboardingUrl,
            snapshot.status,
            snapshot.statusAt,
            snapshot.version + 1,
          );
      } catch {
        // Another writer opened the host's account since it was read: a lost race, re-decided from a fresh read.
        return conflict();
      }
      return Result.ok();
    }

    const updated = connection
      .prepare('UPDATE payout_accounts SET status = ?, status_at = ?, version = ? WHERE id = ? AND version = ?')
      .run(snapshot.status, snapshot.statusAt, snapshot.version + 1, snapshot.id, snapshot.version);
    return updated.changes === 0 ? conflict() : Result.ok();
  }

  async findByHost(hostId: string): Promise<PayoutAccountReadModel | null> {
    const row = this.database.connection
      .prepare('SELECT provider_account_id, status, onboarding_url FROM payout_accounts WHERE host_id = ?')
      .get(hostId) as Pick<Row, 'provider_account_id' | 'status' | 'onboarding_url'> | undefined;
    if (!row) return null;
    return {
      id: row.provider_account_id,
      status: row.status as PayoutAccountStatus,
      onboardingUrl: row.onboarding_url,
    };
  }

  private one(sql: string, value: string): PayoutAccount | null {
    const row = this.database.connection.prepare(sql).get(value) as Row | undefined;
    if (!row) return null;
    return PayoutAccount.fromSnapshot({
      id: row.id,
      hostId: row.host_id,
      providerAccountId: row.provider_account_id,
      onboardingUrl: row.onboarding_url,
      status: row.status as PayoutAccountStatus,
      statusAt: row.status_at,
      version: row.version,
    });
  }
}
