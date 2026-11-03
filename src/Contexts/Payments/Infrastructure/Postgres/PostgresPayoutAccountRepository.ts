import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';

import type { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import {
  PayoutAccount,
  PayoutAccountSnapshot,
  PayoutAccountStatus,
  PayoutSchedule,
  Weekday,
} from '@Contexts/Payments/Domain/PayoutAccount/PayoutAccount';
import { IPayoutAccountRepository } from '@Contexts/Payments/Domain/PayoutAccount/Ports/IPayoutAccountRepository';

type Row = {
  id: string;
  host_id: string;
  provider_account_id: string;
  onboarding_url: string;
  status: PayoutAccountStatus;
  status_at: number | null;
  schedule: PayoutSchedule;
  weekday: Weekday | null;
  version: number;
};

const COLUMNS = 'id, host_id, provider_account_id, onboarding_url, status, status_at, schedule, weekday, version';

/** Payout accounts in the application's database. Each write is `UPDATE ... WHERE version = ?`; an added account is unique per host. */
export class PostgresPayoutAccountRepository implements IPayoutAccountRepository {
  constructor(private readonly db: PostgresDatabase) {}

  async findById(id: Id): Promise<PayoutAccount | undefined> {
    return this.one('id', id.value);
  }

  async findByHost(hostId: string): Promise<PayoutAccount | undefined> {
    return this.one('host_id', hostId);
  }

  async findByProviderAccount(providerAccountId: string): Promise<PayoutAccount | undefined> {
    return this.one('provider_account_id', providerAccountId);
  }

  async save(account: PayoutAccount): Promise<IResult<unknown>> {
    const s = account.toSnapshot();
    try {
      if (s.version === 0) {
        await this.db.writer.run(
          `INSERT INTO payout_accounts (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          s.id,
          s.hostId,
          s.providerAccountId,
          s.onboardingUrl,
          s.status,
          s.statusAt,
          s.schedule,
          s.weekday,
          1,
        );
      } else {
        const { changes } = await this.db.writer.run(
          'UPDATE payout_accounts SET status = ?, status_at = ?, schedule = ?, weekday = ?, version = ? WHERE id = ? AND version = ?',
          s.status,
          s.statusAt,
          s.schedule,
          s.weekday,
          s.version + 1,
          s.id,
          s.version,
        );
        if (Number(changes) === 0) return conflict(s.id);
      }
      return Result.ok();
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict(s.id);
      return Result.fail(error);
    }
  }

  private async one(
    column: 'id' | 'host_id' | 'provider_account_id',
    value: string,
  ): Promise<PayoutAccount | undefined> {
    const row = (await this.db.writer.get(`SELECT ${COLUMNS} FROM payout_accounts WHERE ${column} = ?`, value)) as
      Row | undefined;
    return row ? PayoutAccount.fromSnapshot(toSnapshot(row)) : undefined;
  }
}

function toSnapshot(row: Row): PayoutAccountSnapshot {
  return {
    id: row.id,
    hostId: row.host_id,
    providerAccountId: row.provider_account_id,
    onboardingUrl: row.onboarding_url,
    status: row.status,
    statusAt: row.status_at === null ? null : Number(row.status_at),
    schedule: row.schedule,
    weekday: row.weekday,
    version: Number(row.version),
  };
}

function conflict(payoutAccountId: string): IResult<unknown> {
  return Result.fail(
    new ConcurrencyConflictException('Payments', 'The payout account changed since it was read', { payoutAccountId }),
  );
}
