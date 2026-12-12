import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Deposit, DepositSnapshot, HOLD_LASTS_DAYS, viewOf } from '@Contexts/Payments/Domain/Deposit/Deposit';
import { DepositStatus, DepositView } from '@Contexts/Payments/Domain/Deposit/DepositReadModels';
import { IDepositQueries } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositQueries';
import { IDepositRepository } from '@Contexts/Payments/Domain/Deposit/Ports/IDepositRepository';

/**
 * One row an event venue's deposit (the event-venues storm). `booking_id` is unique: a booking has one deposit, and storage refuses a
 * second one. `hold_on` and `release_on` are the days the sweeps look for, written from the deposit's own rule when it is saved, and
 * `held_until` the day the provider's hold ends.
 */
export const DEPOSITS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS deposits (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    booking_id TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    currency TEXT NOT NULL,
    starts_on TEXT NOT NULL,
    ends_on TEXT NOT NULL,
    hold_on TEXT NOT NULL,
    release_on TEXT NOT NULL,
    status TEXT NOT NULL,
    hold_id TEXT,
    attempts INTEGER NOT NULL,
    held_at TEXT,
    held_until TEXT,
    failure TEXT,
    claim_id TEXT,
    captured INTEGER,
    paid_out_at TEXT,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS deposits_by_status ON deposits (status, hold_on);
`;

type DepositRow = {
  id: string;
  booking_id: string;
  listing_id: string;
  traveller_id: string;
  host_id: string;
  amount: number;
  currency: string;
  starts_on: string;
  ends_on: string;
  status: DepositStatus;
  hold_id: string | null;
  attempts: number;
  held_at: string | null;
  failure: string | null;
  claim_id: string | null;
  captured: number | null;
  paid_out_at: string | null;
  version: number;
};

function snapshotOf(row: DepositRow): DepositSnapshot {
  return {
    id: row.id,
    bookingId: row.booking_id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    hostId: row.host_id,
    amount: row.amount,
    currency: row.currency,
    startsOn: row.starts_on,
    endsOn: row.ends_on,
    status: row.status,
    holdId: row.hold_id,
    attempts: row.attempts,
    heldAt: row.held_at,
    failure: row.failure,
    claimId: row.claim_id,
    captured: row.captured,
    paidOutAt: row.paid_out_at,
    version: row.version,
  };
}

/** The day `days` after the day of the instant `at`, YYYY-MM-DD; null with no instant. */
function dayAfter(at: string | null, days: number): string | null {
  if (at === null) return null;
  const date = new Date(`${at.slice(0, 10)}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/**
 * The deposits in the database. A new one is written at version 0 and stored at 1; each change after that is stored at the version it
 * was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresDeposits implements IDepositRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', DEPOSITS_SCHEMA);
  }

  async findByBooking(bookingId: string): Promise<Deposit | null> {
    const row = await this.database.get<DepositRow>('SELECT * FROM deposits WHERE booking_id = ?', bookingId);
    return row ? Deposit.fromSnapshot(snapshotOf(row)) : null;
  }

  async findDueToHold(today: string, limit: number): Promise<Deposit[]> {
    const rows = await this.database.all<DepositRow>(
      `SELECT * FROM deposits WHERE status = 'requested' AND hold_on <= ? ORDER BY hold_on, seq LIMIT ?`,
      today,
      limit,
    );
    return rows.map(row => Deposit.fromSnapshot(snapshotOf(row)));
  }

  async findDueToRelease(today: string, limit: number): Promise<Deposit[]> {
    const rows = await this.database.all<DepositRow>(
      `SELECT * FROM deposits
        WHERE status = 'held' AND ((claim_id IS NULL AND release_on <= ?) OR (claim_id IS NOT NULL AND held_until <= ?))
        ORDER BY release_on, seq LIMIT ?`,
      today,
      today,
      limit,
    );
    return rows.map(row => Deposit.fromSnapshot(snapshotOf(row)));
  }

  async findOwedToHost(limit: number): Promise<Deposit[]> {
    const rows = await this.database.all<DepositRow>(
      `SELECT * FROM deposits WHERE status = 'captured' AND paid_out_at IS NULL ORDER BY seq LIMIT ?`,
      limit,
    );
    return rows.map(row => Deposit.fromSnapshot(snapshotOf(row)));
  }

  async save(deposit: Deposit): Promise<IResult<undefined>> {
    const s = deposit.toSnapshot();
    const view = viewOf(s);
    const heldUntil = dayAfter(s.heldAt, HOLD_LASTS_DAYS);
    try {
      const changes =
        s.version === 0
          ? await this.database.run(
              `INSERT INTO deposits (id, booking_id, listing_id, traveller_id, host_id, amount, currency, starts_on, ends_on, hold_on,
                 release_on, status, hold_id, attempts, held_at, held_until, failure, claim_id, captured, paid_out_at, version)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
              s.id,
              s.bookingId,
              s.listingId,
              s.travellerId,
              s.hostId,
              s.amount,
              s.currency,
              s.startsOn,
              s.endsOn,
              view.holdOn,
              view.releaseOn,
              s.status,
              s.holdId,
              s.attempts,
              s.heldAt,
              heldUntil,
              s.failure,
              s.claimId,
              s.captured,
              s.paidOutAt,
            )
          : await this.database.run(
              `UPDATE deposits
               SET status = ?, hold_id = ?, attempts = ?, held_at = ?, held_until = ?, failure = ?, claim_id = ?, captured = ?,
                   paid_out_at = ?, version = ?
               WHERE id = ? AND version = ?`,
              s.status,
              s.holdId,
              s.attempts,
              s.heldAt,
              heldUntil,
              s.failure,
              s.claimId,
              s.captured,
              s.paidOutAt,
              s.version + 1,
              s.id,
              s.version,
            );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'The deposit changed since it was read', {
            bookingId: s.bookingId,
          }),
        );
      }
      return Result.ok(undefined);
    } catch (error) {
      return Result.fail(error);
    }
  }
}

/** The deposits as the read side answers them (the event-venues storm). */
export class PostgresDepositQueries implements IDepositQueries {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', DEPOSITS_SCHEMA);
  }

  async findByBooking(bookingId: string): Promise<(DepositView & { listingId: string; travellerId: string }) | null> {
    const row = await this.database.get<DepositRow>('SELECT * FROM deposits WHERE booking_id = ?', bookingId);
    if (!row) return null;
    return { ...viewOf(snapshotOf(row)), listingId: row.listing_id, travellerId: row.traveller_id };
  }
}
