import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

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
 * The payouts in the application's database: one row per booking, the booking's key (ADR 37), so a second payout for it is a lost race,
 * and one row per payout the provider made, written at the version it was read at (ADR 8). The payments sweep reads the table through its
 * own query, in the same database, to find the bookings with no payout yet.
 */
export class SqlitePayouts implements IPayouts, IPayoutQueries {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS payouts (
        id TEXT PRIMARY KEY,
        booking_id TEXT NOT NULL UNIQUE,
        host_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL,
        provider_payout_id TEXT NOT NULL UNIQUE,
        at TEXT NOT NULL,
        version INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, at);
    `);
  }

  async loadForBooking(bookingId: string): Promise<Payout | null> {
    return this.one('SELECT * FROM payouts WHERE booking_id = ?', bookingId);
  }

  async findByProviderPayout(providerPayoutId: string): Promise<Payout | null> {
    return this.one('SELECT * FROM payouts WHERE provider_payout_id = ?', providerPayoutId);
  }

  async save(payout: Payout): Promise<IResult<unknown>> {
    const s = payout.toSnapshot();
    const connection = this.database.connection;
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Payments', 'The payout changed since it was read'));

    if (s.version === 0) {
      try {
        connection
          .prepare(
            `INSERT INTO payouts (id, booking_id, host_id, account_id, amount, status, provider_payout_id, at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(s.id, s.bookingId, s.hostId, s.accountId, s.amount, s.status, s.providerPayoutId, s.at, s.version + 1);
      } catch {
        // The booking was paid out since it was read: a lost race, re-decided from a fresh read.
        return conflict();
      }
      return Result.ok();
    }

    const updated = connection
      .prepare('UPDATE payouts SET status = ?, version = ? WHERE id = ? AND version = ?')
      .run(s.status, s.version + 1, s.id, s.version);
    return updated.changes === 0 ? conflict() : Result.ok();
  }

  async listForHost(hostId: string): Promise<PayoutReadModel[]> {
    const rows = this.database.connection
      .prepare('SELECT * FROM payouts WHERE host_id = ? ORDER BY at DESC, rowid DESC')
      .all(hostId) as Row[];
    return rows.map(row => ({
      id: row.id,
      bookingIds: [row.booking_id],
      amount: row.amount,
      status: row.status as PayoutStatus,
      at: row.at,
    }));
  }

  private async one(sql: string, value: string): Promise<Payout | null> {
    const row = this.database.connection.prepare(sql).get(value) as Row | undefined;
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
