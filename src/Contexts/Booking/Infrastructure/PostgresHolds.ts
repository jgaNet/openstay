import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/PostgreSQL/PostgresDatabase';

import { IHoldQueries } from '@Contexts/Booking/Application/Ports/IHoldQueries';
import { IHolds } from '@Contexts/Booking/Application/Ports/IHolds';
import { HoldReadModel } from '@Contexts/Booking/Application/ReadModel/HoldReadModel';
import { Hold, HoldSnapshot, HoldStatus } from '@Contexts/Booking/Domain/Hold/Hold';

type HoldRow = {
  id: string;
  traveller_id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  expires_at: string;
  status: HoldStatus;
  version: number;
};

const COLUMNS = 'id, traveller_id, listing_id, check_in, check_out, guests, expires_at, status, version';

/**
 * The holds in the application's database: one row per hold, saved over the version it was read at (ADR 8, ADR 24). A traveller's
 * running holds are those whose status is running and whose time has not passed at the asked moment, which is the rule the aggregate
 * answers too. The most recently made first is the seq order of a write, which only one transaction at a time makes (PostgresDatabase).
 */
export class PostgresHolds implements IHolds, IHoldQueries {
  constructor(private database: PostgresDatabase) {
    database.declare(
      'CREATE SCHEMA IF NOT EXISTS booking',
      `CREATE TABLE IF NOT EXISTS booking.holds (
        seq BIGINT GENERATED ALWAYS AS IDENTITY,
        id TEXT PRIMARY KEY,
        traveller_id TEXT NOT NULL,
        listing_id TEXT NOT NULL,
        check_in TEXT NOT NULL,
        check_out TEXT NOT NULL,
        guests INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL,
        version INTEGER NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS holds_by_traveller ON booking.holds (traveller_id, status)',
    );
  }

  async load(id: string): Promise<Hold | null> {
    const { rows } = await this.database.query<HoldRow>(`SELECT ${COLUMNS} FROM booking.holds WHERE id = $1`, [id]);
    return rows[0] ? Hold.fromSnapshot(toSnapshot(rows[0])) : null;
  }

  async save(hold: Hold): Promise<IResult<unknown>> {
    const snapshot = hold.toSnapshot();

    if (snapshot.version === 0) {
      const inserted = await this.database.query(
        `INSERT INTO booking.holds (${COLUMNS}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING`,
        [
          snapshot.id,
          snapshot.travellerId,
          snapshot.listingId,
          snapshot.checkIn,
          snapshot.checkOut,
          snapshot.guests,
          snapshot.expiresAt,
          snapshot.status,
          snapshot.version + 1,
        ],
      );
      if (inserted.rowCount === 0) {
        return Result.fail(new ConcurrencyConflictException('Booking', 'The hold changed since it was read'));
      }
      return Result.ok();
    }

    const updated = await this.database.query(
      'UPDATE booking.holds SET status = $1, version = $2 WHERE id = $3 AND version = $4',
      [snapshot.status, snapshot.version + 1, snapshot.id, snapshot.version],
    );
    if (updated.rowCount === 0) {
      return Result.fail(new ConcurrencyConflictException('Booking', 'The hold changed since it was read'));
    }
    return Result.ok();
  }

  async findRunning(travellerId: string, at: string): Promise<Hold[]> {
    return (await this.runningRows(travellerId, at)).map(row => Hold.fromSnapshot(toSnapshot(row)));
  }

  async countRunningOf(travellerId: string, at: string): Promise<number> {
    const { rows } = await this.database.query<{ running: number }>(
      `SELECT COUNT(*) AS running FROM booking.holds
       WHERE traveller_id = $1 AND status = 'running' AND expires_at > $2`,
      [travellerId, at],
    );
    return rows[0].running;
  }

  async findRunningByTraveller(travellerId: string, at: string): Promise<HoldReadModel[]> {
    return (await this.runningRows(travellerId, at)).map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      expiresAt: row.expires_at,
    }));
  }

  private async runningRows(travellerId: string, at: string): Promise<HoldRow[]> {
    const { rows } = await this.database.query<HoldRow>(
      `SELECT ${COLUMNS} FROM booking.holds
       WHERE traveller_id = $1 AND status = 'running' AND expires_at > $2
       ORDER BY seq DESC`,
      [travellerId, at],
    );
    return rows;
  }
}

function toSnapshot(row: HoldRow): HoldSnapshot {
  return {
    id: row.id,
    travellerId: row.traveller_id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    expiresAt: row.expires_at,
    status: row.status,
    version: row.version,
  };
}
