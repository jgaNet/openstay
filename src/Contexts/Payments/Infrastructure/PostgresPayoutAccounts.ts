import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IPayoutAccountQueries } from '@Contexts/Payments/Application/Ports/IPayoutAccountQueries';
import { IPayoutAccounts } from '@Contexts/Payments/Application/Ports/IPayoutAccounts';
import { PayoutAccountReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutAccountReadModel';
import { PayoutScheduleReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutScheduleReadModel';
import { PayoutAccount } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { PayoutAccountStatus } from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccountStatus';
import { PayoutSchedule, Weekday } from '@Contexts/Payments/Domain/PayoutAccount/PayoutSchedule';

type Row = {
  id: string;
  host_id: string;
  provider_account_id: string;
  onboarding_url: string;
  status: string;
  status_at: number;
  schedule: string;
  weekday: string | null;
  version: number;
};

/** The payout accounts in the application's database: one row per host, written at the version it was read at (ADR 8). */
export class PostgresPayoutAccounts implements IPayoutAccounts, IPayoutAccountQueries {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS payments',
      `CREATE TABLE IF NOT EXISTS payments.payout_accounts (
        id TEXT PRIMARY KEY,
        host_id TEXT NOT NULL UNIQUE,
        provider_account_id TEXT NOT NULL UNIQUE,
        onboarding_url TEXT NOT NULL,
        status TEXT NOT NULL,
        status_at BIGINT NOT NULL,
        version INTEGER NOT NULL
      )`,
      // When a host is paid (feature 47): per booking unless a weekly schedule names a weekday. Accounts made before it are daily.
      "ALTER TABLE payments.payout_accounts ADD COLUMN IF NOT EXISTS schedule TEXT NOT NULL DEFAULT 'daily'",
      'ALTER TABLE payments.payout_accounts ADD COLUMN IF NOT EXISTS weekday TEXT',
    );
  }

  async load(hostId: string): Promise<PayoutAccount | null> {
    return this.one('SELECT * FROM payments.payout_accounts WHERE host_id = $1', hostId);
  }

  async findByProvider({
    providerAccountId,
    reference,
  }: {
    providerAccountId?: string;
    reference?: string;
  }): Promise<PayoutAccount | null> {
    const byId = providerAccountId
      ? await this.one('SELECT * FROM payments.payout_accounts WHERE provider_account_id = $1', providerAccountId)
      : null;
    if (byId) return byId;
    return reference ? this.load(reference) : null;
  }

  async save(account: PayoutAccount): Promise<IResult<unknown>> {
    const snapshot = account.toSnapshot();
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Payments', 'The payout account changed since it was read'));

    if (snapshot.version === 0) {
      // Another writer opened the host's account since it was read: a lost race, re-decided from a fresh read.
      const inserted = await this.database.query(
        `INSERT INTO payments.payout_accounts (id, host_id, provider_account_id, onboarding_url, status, status_at, schedule, weekday, version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
        [
          snapshot.id,
          snapshot.hostId,
          snapshot.providerAccountId,
          snapshot.onboardingUrl,
          snapshot.status,
          snapshot.statusAt,
          snapshot.schedule,
          snapshot.weekday,
          snapshot.version + 1,
        ],
      );
      return inserted.rowCount === 0 ? conflict() : Result.ok();
    }

    const updated = await this.database.query(
      `UPDATE payments.payout_accounts SET status = $1, status_at = $2, schedule = $3, weekday = $4, version = $5
       WHERE id = $6 AND version = $7`,
      [
        snapshot.status,
        snapshot.statusAt,
        snapshot.schedule,
        snapshot.weekday,
        snapshot.version + 1,
        snapshot.id,
        snapshot.version,
      ],
    );
    return updated.rowCount === 0 ? conflict() : Result.ok();
  }

  async findByHost(hostId: string): Promise<PayoutAccountReadModel | null> {
    const { rows } = await this.database.query<Pick<Row, 'provider_account_id' | 'status' | 'onboarding_url'>>(
      'SELECT provider_account_id, status, onboarding_url FROM payments.payout_accounts WHERE host_id = $1',
      [hostId],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.provider_account_id,
      status: row.status as PayoutAccountStatus,
      onboardingUrl: row.onboarding_url,
    };
  }

  /** The schedule a host chose, or null when the host has no account yet: a host with none is paid per booking (feature 47). */
  async findScheduleByHost(hostId: string): Promise<PayoutScheduleReadModel | null> {
    const { rows } = await this.database.query<{ schedule: string; weekday: string | null }>(
      'SELECT schedule, weekday FROM payments.payout_accounts WHERE host_id = $1',
      [hostId],
    );
    const row = rows[0];
    if (!row) return null;
    return { schedule: row.schedule as PayoutSchedule, weekday: row.weekday as Weekday | null };
  }

  private async one(sql: string, value: string): Promise<PayoutAccount | null> {
    const row = (await this.database.query<Row>(sql, [value])).rows[0];
    if (!row) return null;
    return PayoutAccount.fromSnapshot({
      id: row.id,
      hostId: row.host_id,
      providerAccountId: row.provider_account_id,
      onboardingUrl: row.onboarding_url,
      status: row.status as PayoutAccountStatus,
      statusAt: row.status_at,
      schedule: row.schedule as PayoutSchedule,
      weekday: row.weekday as Weekday | null,
      version: row.version,
    });
  }
}
