import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Payout, PayoutSnapshot } from '@Contexts/Payments/Domain/Payout/Payout';
import { PayoutStatus } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

/**
 * One row a payout. A booking has at most one payout that is not failed: the partial unique index refuses a second live payout for
 * it, whatever the sweep finds, and a failed payout leaves the index free for the one that gives way to it (ADR 37, ADR 38). The
 * provider's payout id is unique where there is one, and is looked up by a webhook.
 */
export const PAYOUTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payouts (
    seq INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    booking_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    provider_account_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    provider_payout_id TEXT UNIQUE,
    requested_at TEXT,
    paid_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS payouts_one_live_per_booking ON payouts (booking_id) WHERE status <> 'failed';
  CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, status, requested_at);
  CREATE INDEX IF NOT EXISTS payouts_by_status ON payouts (status, seq);
  CREATE INDEX IF NOT EXISTS payouts_by_booking ON payouts (booking_id, status);
`;

type PayoutRow = {
  id: string;
  booking_id: string;
  host_id: string;
  provider_account_id: string;
  amount: number;
  status: PayoutStatus;
  attempt: number;
  provider_payout_id: string | null;
  requested_at: string | null;
  paid_at: string | null;
  version: number;
};

/**
 * The payouts in the database. A new payout is written at version 0 and stored at 1; each change after that is stored at the version
 * it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class SqlitePayouts implements IPayoutRepository {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(PAYOUTS_SCHEMA);
  }

  async findByProviderPayoutId(providerPayoutId: string): Promise<Payout | null> {
    const row = this.database.connection
      .prepare('SELECT * FROM payouts WHERE provider_payout_id = ?')
      .get(providerPayoutId) as PayoutRow | undefined;
    return row ? Payout.fromSnapshot(toSnapshot(row)) : null;
  }

  async findOwed(limit: number): Promise<Payout[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT o.* FROM payouts o
           JOIN payments p ON p.booking_id = o.booking_id
          WHERE o.status = 'owed' AND p.disputed = 0 AND COALESCE(p.dispute_outcome, '') <> 'lost'
          ORDER BY o.seq ASC LIMIT ?`,
      )
      .all(limit) as PayoutRow[];
    return rows.map(row => Payout.fromSnapshot(toSnapshot(row)));
  }

  async countFailedByBooking(bookingId: string): Promise<number> {
    const row = this.database.connection
      .prepare("SELECT COUNT(*) AS failed FROM payouts WHERE booking_id = ? AND status = 'failed'")
      .get(bookingId) as { failed: number };
    return row.failed;
  }

  async save(payout: Payout): Promise<IResult<undefined>> {
    const s = payout.toSnapshot();
    try {
      if (payout.version === 0) {
        this.database.connection
          .prepare(
            `INSERT INTO payouts (id, booking_id, host_id, provider_account_id, amount, status, attempt, provider_payout_id, requested_at, paid_at, version)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          )
          .run(
            s.id,
            s.bookingId,
            s.hostId,
            s.providerAccountId,
            s.amount,
            s.status,
            s.attempt,
            s.providerPayoutId,
            s.requestedAt,
            s.paidAt,
          );
        return Result.ok();
      }

      const { changes } = this.database.connection
        .prepare(
          `UPDATE payouts
              SET status = ?, attempt = ?, provider_payout_id = ?, requested_at = ?, paid_at = ?, version = ?
            WHERE id = ? AND version = ?`,
        )
        .run(
          s.status,
          s.attempt,
          s.providerPayoutId,
          s.requestedAt,
          s.paidAt,
          payout.version + 1,
          s.id,
          payout.version,
        );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'A payout changed under this write', { id: s.id }),
        );
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: PayoutRow): PayoutSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    hostId: row.host_id,
    providerAccountId: row.provider_account_id,
    amount: row.amount,
    status: row.status,
    attempt: row.attempt,
    providerPayoutId: row.provider_payout_id,
    requestedAt: row.requested_at,
    paidAt: row.paid_at,
    version: row.version,
  };
}
