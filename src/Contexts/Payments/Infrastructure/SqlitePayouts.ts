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

/** The table as ADR 37 first made it: one payout per booking, which a failed payout could not give way to (ADR 38). */
const LEGACY_TABLE = /booking_id TEXT NOT NULL UNIQUE/;

const TABLE = `
  CREATE TABLE payouts (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    provider_payout_id TEXT NOT NULL UNIQUE,
    at TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX payouts_by_host ON payouts (host_id, at);
  CREATE INDEX payouts_by_booking ON payouts (booking_id);
  -- At most one live payout per booking: a failed one does not count, so its replacement may be requested (ADR 38).
  CREATE UNIQUE INDEX payouts_one_live_per_booking ON payouts (booking_id) WHERE status <> 'failed';
`;

/**
 * The payouts in the application's database: one row per payout the provider was asked for, written at the version it was read at (ADR 8).
 * A booking has at most one live payout (pending or paid) at a time, enforced by the table; a failed payout is kept as history and gives way
 * to a new one (ADR 38). The payments sweep reads the table through its own query, in the same database, to find the bookings owed a payout.
 */
export class SqlitePayouts implements IPayouts, IPayoutQueries {
  constructor(private database: SqliteDatabase) {
    const connection = database.connection;
    const schema = connection
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'payouts'")
      .get() as { sql: string } | undefined;
    if (!schema) {
      connection.exec(TABLE);
    } else if (LEGACY_TABLE.test(schema.sql)) {
      // An ADR 37 database: its payouts are kept, in the table that lets a booking have more than one.
      connection.exec(`
        ALTER TABLE payouts RENAME TO payouts_legacy;
        ${TABLE}
        INSERT INTO payouts SELECT id, booking_id, host_id, account_id, amount, status, provider_payout_id, at, version FROM payouts_legacy;
        DROP TABLE payouts_legacy;
      `);
    }
  }

  /** The live payout of the booking: pending or paid. A failed one is history, and is not the booking's live payout. */
  async loadLiveForBooking(bookingId: string): Promise<Payout | null> {
    return this.one("SELECT * FROM payouts WHERE booking_id = ? AND status <> 'failed'", bookingId);
  }

  async attemptsForBooking(bookingId: string): Promise<number> {
    const row = this.database.connection
      .prepare('SELECT COUNT(*) AS attempts FROM payouts WHERE booking_id = ?')
      .get(bookingId) as { attempts: number };
    return row.attempts;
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
        // The booking was paid out, or its payout asked again, since it was read: a lost race, re-decided from a fresh read.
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
