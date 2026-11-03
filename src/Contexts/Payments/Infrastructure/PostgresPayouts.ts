import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IPayoutQueries } from '@Contexts/Payments/Application/Ports/IPayoutQueries';
import { IPayouts } from '@Contexts/Payments/Application/Ports/IPayouts';
import { PayoutReadModel } from '@Contexts/Payments/Application/ReadModel/PayoutReadModel';
import { Payout, PayoutLine, PayoutStatus } from '@Contexts/Payments/Domain/Payout/Payout';

type Row = {
  id: string;
  reference: string;
  host_id: string;
  account_id: string;
  amount: number;
  status: string;
  provider_payout_id: string;
  at: string;
  version: number;
};

type LineRow = { booking_id: string; amount: number };

/**
 * The payouts in the application's database: one row per payout the provider was asked for, written at the version it was read at (ADR 8).
 * A payout pays one or more bookings (feature 47): each booking is a line in `payout_bookings`, with its share of the amount. A booking has at
 * most one live payout (pending or paid) at a time, enforced by the table; a failed payout is kept as history and gives way to a new one
 * (ADR 38). The payments sweep reads the lines through its own query, in the same database, to find the bookings owed a payout.
 */
export class PostgresPayouts implements IPayouts, IPayoutQueries {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS payments',
      `CREATE TABLE IF NOT EXISTS payments.payouts (
        id TEXT PRIMARY KEY,
        seq BIGINT GENERATED ALWAYS AS IDENTITY UNIQUE,
        reference TEXT NOT NULL,
        host_id TEXT NOT NULL,
        account_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL,
        provider_payout_id TEXT NOT NULL UNIQUE,
        at TEXT NOT NULL,
        version INTEGER NOT NULL
      )`,
      // A database made before payouts paid several bookings kept the booking on the payout: its reference is the booking, and its line is
      // the whole amount. The statement below moves it to the lines and drops the column, once.
      'ALTER TABLE payments.payouts ADD COLUMN IF NOT EXISTS reference TEXT',
      `CREATE TABLE IF NOT EXISTS payments.payout_bookings (
        payout_id TEXT NOT NULL REFERENCES payments.payouts (id),
        booking_id TEXT NOT NULL,
        amount INTEGER NOT NULL,
        status TEXT NOT NULL,
        PRIMARY KEY (payout_id, booking_id)
      )`,
      `DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'payments' AND table_name = 'payouts' AND column_name = 'booking_id') THEN
          UPDATE payments.payouts SET reference = booking_id WHERE reference IS NULL;
          INSERT INTO payments.payout_bookings (payout_id, booking_id, amount, status)
            SELECT id, booking_id, amount, status FROM payments.payouts ON CONFLICT DO NOTHING;
          ALTER TABLE payments.payouts DROP COLUMN booking_id;
        END IF;
      END $$`,
      'CREATE INDEX IF NOT EXISTS payouts_by_host ON payments.payouts (host_id, at)',
      'CREATE INDEX IF NOT EXISTS payout_bookings_by_booking ON payments.payout_bookings (booking_id)',
      // At most one live payout per booking: a failed one does not count, so its replacement may be requested (ADR 38).
      "CREATE UNIQUE INDEX IF NOT EXISTS payout_bookings_one_live ON payments.payout_bookings (booking_id) WHERE status <> 'failed'",
    );
  }

  /** The live payout of the booking: pending or paid. A failed one is history, and is not the booking's live payout. */
  async loadLiveForBooking(bookingId: string): Promise<Payout | null> {
    const row = (
      await this.database.query<Row>(
        `SELECT p.* FROM payments.payouts p
         JOIN payments.payout_bookings b ON b.payout_id = p.id
         WHERE b.booking_id = $1 AND b.status <> 'failed'`,
        [bookingId],
      )
    ).rows[0];
    return row ? this.hydrate(row) : null;
  }

  /** How many payout lines were made for the booking, failed ones included: the attempt the next payout for it is. */
  async attemptsForBooking(bookingId: string): Promise<number> {
    const { rows } = await this.database.query<{ attempts: number }>(
      'SELECT COUNT(*)::int AS attempts FROM payments.payout_bookings WHERE booking_id = $1',
      [bookingId],
    );
    return rows[0].attempts;
  }

  async findByProviderPayout(providerPayoutId: string): Promise<Payout | null> {
    const row = (
      await this.database.query<Row>('SELECT * FROM payments.payouts WHERE provider_payout_id = $1', [providerPayoutId])
    ).rows[0];
    return row ? this.hydrate(row) : null;
  }

  async save(payout: Payout): Promise<IResult<unknown>> {
    const s = payout.toSnapshot();
    const conflict = () =>
      Result.fail(new ConcurrencyConflictException('Payments', 'The payout changed since it was read'));

    if (s.version === 0) {
      // A booking was paid out, or its payout asked again, since it was read: a lost race, re-decided from a fresh read. The lines are
      // stored in the same transaction, so a line that conflicts takes the payout with it.
      const inserted = await this.database.query(
        `INSERT INTO payments.payouts (id, reference, host_id, account_id, amount, status, provider_payout_id, at, version)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
        [s.id, s.reference, s.hostId, s.accountId, payout.amount, s.status, s.providerPayoutId, s.at, s.version + 1],
      );
      if (inserted.rowCount === 0) return conflict();
      for (const line of s.lines) {
        const stored = await this.database.query(
          `INSERT INTO payments.payout_bookings (payout_id, booking_id, amount, status) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
          [s.id, line.bookingId, line.amount, s.status],
        );
        if (stored.rowCount === 0) return conflict();
      }
      return Result.ok();
    }

    const updated = await this.database.query(
      'UPDATE payments.payouts SET status = $1, version = $2 WHERE id = $3 AND version = $4',
      [s.status, s.version + 1, s.id, s.version],
    );
    if (updated.rowCount === 0) return conflict();
    await this.database.query('UPDATE payments.payout_bookings SET status = $1 WHERE payout_id = $2', [s.status, s.id]);
    return Result.ok();
  }

  async listForHost(hostId: string): Promise<PayoutReadModel[]> {
    const { rows } = await this.database.query<{
      id: string;
      amount: number;
      status: string;
      at: string;
      booking_ids: string[];
    }>(
      `SELECT p.id, p.amount, p.status, p.at, ARRAY_AGG(b.booking_id ORDER BY b.booking_id) AS booking_ids
       FROM payments.payouts p JOIN payments.payout_bookings b ON b.payout_id = p.id
       WHERE p.host_id = $1
       GROUP BY p.seq, p.id, p.amount, p.status, p.at
       ORDER BY p.at COLLATE "C" DESC, p.seq DESC`,
      [hostId],
    );
    return rows.map(row => ({
      id: row.id,
      bookingIds: row.booking_ids,
      amount: row.amount,
      status: row.status as PayoutStatus,
      at: row.at,
    }));
  }

  private async hydrate(row: Row): Promise<Payout> {
    const { rows } = await this.database.query<LineRow>(
      'SELECT booking_id, amount FROM payments.payout_bookings WHERE payout_id = $1 ORDER BY booking_id',
      [row.id],
    );
    const lines: PayoutLine[] = rows.map(line => ({ bookingId: line.booking_id, amount: line.amount }));
    return Payout.fromSnapshot({
      id: row.id,
      reference: row.reference,
      hostId: row.host_id,
      accountId: row.account_id,
      lines,
      status: row.status as PayoutStatus,
      providerPayoutId: row.provider_payout_id,
      at: row.at,
      version: row.version,
    });
  }
}
