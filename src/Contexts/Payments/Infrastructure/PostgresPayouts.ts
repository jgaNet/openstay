import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IPayoutQueries } from '@Contexts/Payments/Application/Ports/IPayoutQueries';
import { IPayouts } from '@Contexts/Payments/Application/Ports/IPayouts';
import { PayoutReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutReadModel';
import { Payout, PayoutStatus } from '@Contexts/Payments/Domain/Payout/Payout';

type Row = {
  id: string;
  booking_id: string;
  host_id: string;
  account_id: string;
  amount: number;
  status: string;
  provider_payout_id: string;
  at: string;
  version: number;
};

/**
 * The payouts in the application's database: one row per payout the provider was asked for, written at the version it was read at (ADR 8).
 * A booking has at most one live payout (pending or paid) at a time, enforced by the table; a failed payout is kept as history and gives way
 * to a new one (ADR 38). The payments sweep reads the table through its own query, in the same database, to find the bookings owed a payout.
 */
export class PostgresPayouts implements IPayouts, IPayoutQueries {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS payments',
      `CREATE TABLE IF NOT EXISTS payments.payouts (
        id TEXT PRIMARY KEY,
        seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
        booking_id TEXT NOT NULL,
        host_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL,
        provider_payout_id TEXT NOT NULL UNIQUE,
        at TEXT NOT NULL,
        version INTEGER NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS payouts_by_host ON payments.payouts (host_id, at)',
      'CREATE INDEX IF NOT EXISTS payouts_by_booking ON payments.payouts (booking_id)',
      // At most one live payout per booking: a failed one does not count, so its replacement may be requested (ADR 38).
      "CREATE UNIQUE INDEX IF NOT EXISTS payouts_one_live_per_booking ON payments.payouts (booking_id) WHERE status <> 'failed'",
    );
  }

  /** The live payout of the booking: pending or paid. A failed one is history, and is not the booking's live payout. */
  async loadLiveForBooking(bookingId: string): Promise<Payout | null> {
    return this.one("SELECT * FROM payments.payouts WHERE booking_id = $1 AND status <> 'failed'", bookingId);
  }

  async attemptsForBooking(bookingId: string): Promise<number> {
    const { rows } = await this.database.query<{ attempts: number }>(
      'SELECT COUNT(*) AS attempts FROM payments.payouts WHERE booking_id = $1',
      [bookingId],
    );
    return rows[0].attempts;
  }

  async findByProviderPayout(providerPayoutId: string): Promise<Payout | null> {
    return this.one('SELECT * FROM payments.payouts WHERE provider_payout_id = $1', providerPayoutId);
  }

  async save(payout: Payout): Promise<IResult<unknown>> {
    const s = payout.toSnapshot();
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Payments', 'The payout changed since it was read'));

    if (s.version === 0) {
      // The booking was paid out, or its payout asked again, since it was read: a lost race, re-decided from a fresh read.
      const inserted = await this.database.query(
        `INSERT INTO payments.payouts (id, booking_id, host_id, account_id, amount, status, provider_payout_id, at, version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
        [s.id, s.bookingId, s.hostId, s.accountId, s.amount, s.status, s.providerPayoutId, s.at, s.version + 1],
      );
      return inserted.rowCount === 0 ? conflict() : Result.ok();
    }

    const updated = await this.database.query(
      'UPDATE payments.payouts SET status = $1, version = $2 WHERE id = $3 AND version = $4',
      [s.status, s.version + 1, s.id, s.version],
    );
    return updated.rowCount === 0 ? conflict() : Result.ok();
  }

  async listForHost(hostId: string): Promise<PayoutReadModel[]> {
    const { rows } = await this.database.query<Row>(
      'SELECT * FROM payments.payouts WHERE host_id = $1 ORDER BY at COLLATE "C" DESC, seq DESC',
      [hostId],
    );
    return rows.map(row => ({
      id: row.id,
      bookingIds: [row.booking_id],
      amount: row.amount,
      status: row.status as PayoutStatus,
      at: row.at,
    }));
  }

  private async one(sql: string, value: string): Promise<Payout | null> {
    const row = (await this.database.query<Row>(sql, [value])).rows[0];
    if (!row) return null;
    return Payout.fromSnapshot({
      id: row.id,
      bookingId: row.booking_id,
      hostId: row.host_id,
      accountId: row.account_id,
      amount: row.amount,
      status: row.status as PayoutStatus,
      providerPayoutId: row.provider_payout_id,
      at: row.at,
      version: row.version,
    });
  }
}
