import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/SQLite/SqliteDatabase';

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
 * answers too. The most recently made first is the rowid order of a write, which only one transaction at a time makes (SqliteDatabase).
 */
export class SqliteHolds implements IHolds, IHoldQueries {
  constructor(private database: SqliteDatabase) {
    database.connection.exec(`
      CREATE TABLE IF NOT EXISTS holds (
        id TEXT PRIMARY KEY,
        traveller_id TEXT NOT NULL,
        listing_id TEXT NOT NULL,
        check_in TEXT NOT NULL,
        check_out TEXT NOT NULL,
        guests INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        status TEXT NOT NULL,
        version INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS holds_by_traveller ON holds (traveller_id, status);
    `);
  }

  async load(id: string): Promise<Hold | null> {
    const row = this.database.connection.prepare(`SELECT ${COLUMNS} FROM holds WHERE id = ?`).get(id) as
      HoldRow | undefined;
    return row ? Hold.fromSnapshot(toSnapshot(row)) : null;
  }

  async save(hold: Hold): Promise<IResult<unknown>> {
    const snapshot = hold.toSnapshot();
    const connection = this.database.connection;

    if (snapshot.version === 0) {
      try {
        connection
          .prepare(`INSERT INTO holds (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(
            snapshot.id,
            snapshot.travellerId,
            snapshot.listingId,
            snapshot.checkIn,
            snapshot.checkOut,
            snapshot.guests,
            snapshot.expiresAt,
            snapshot.status,
            snapshot.version + 1,
          );
      } catch {
        return Result.fail(new ConcurrencyConflictException('Booking', 'The hold changed since it was read'));
      }
      return Result.ok();
    }

    const updated = connection
      .prepare('UPDATE holds SET status = ?, version = ? WHERE id = ? AND version = ?')
      .run(snapshot.status, snapshot.version + 1, snapshot.id, snapshot.version);
    if (updated.changes === 0) {
      return Result.fail(new ConcurrencyConflictException('Booking', 'The hold changed since it was read'));
    }
    return Result.ok();
  }

  async findRunning(travellerId: string, at: string): Promise<Hold[]> {
    return this.runningRows(travellerId, at).map(row => Hold.fromSnapshot(toSnapshot(row)));
  }

  async countRunningOf(travellerId: string, at: string): Promise<number> {
    const row = this.database.connection
      .prepare(
        `SELECT COUNT(*) AS running FROM holds
         WHERE traveller_id = ? AND status = 'running' AND expires_at > ?`,
      )
      .get(travellerId, at) as { running: number };
    return row.running;
  }

  async findRunningByTraveller(travellerId: string, at: string): Promise<HoldReadModel[]> {
    return this.runningRows(travellerId, at).map(row => ({
      id: row.id,
      listingId: row.listing_id,
      checkIn: row.check_in,
      checkOut: row.check_out,
      guests: row.guests,
      expiresAt: row.expires_at,
    }));
  }

  private runningRows(travellerId: string, at: string): HoldRow[] {
    return this.database.connection
      .prepare(
        `SELECT ${COLUMNS} FROM holds
         WHERE traveller_id = ? AND status = 'running' AND expires_at > ?
         ORDER BY rowid DESC`,
      )
      .all(travellerId, at) as HoldRow[];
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
