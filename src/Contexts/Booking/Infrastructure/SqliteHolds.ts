import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { Hold, HoldSnapshot, HoldStatus } from '@Contexts/Booking/Domain/Hold/Hold';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

/** One row a hold. A hold still running is one `held` whose `expires_at` is later than now: ISO instants sort as text. */
export const HOLDS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS holds (
    id TEXT NOT NULL PRIMARY KEY,
    listing_id TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL,
    guests INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    status TEXT NOT NULL,
    version INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS holds_by_traveller ON holds (traveller_id, status, expires_at);
`;

export type HoldRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  expires_at: string;
  status: string;
  version: number;
};

/**
 * The holds in the database. The version is the optimistic-concurrency check: a hold read at version n is stored at
 * n + 1 only if its row is still at n.
 */
export class SqliteHolds implements IHoldRepository {
  constructor(private readonly database: SqliteDatabase) {
    database.connection.exec(HOLDS_SCHEMA);
  }

  async findById(id: string): Promise<Hold | null> {
    const row = this.database.connection.prepare('SELECT * FROM holds WHERE id = ?').get(id) as HoldRow | undefined;
    return row ? Hold.fromSnapshot(toHoldSnapshot(row)) : null;
  }

  async countRunningByTraveller(travellerId: string, at: Date): Promise<number> {
    const { count } = this.database.connection
      .prepare("SELECT COUNT(*) AS count FROM holds WHERE traveller_id = ? AND status = 'held' AND expires_at > ?")
      .get(travellerId, at.toISOString()) as { count: number };
    return count;
  }

  async findRunningByTravellerAndListing(travellerId: string, listingId: string, at: Date): Promise<Hold[]> {
    const rows = this.database.connection
      .prepare(
        "SELECT * FROM holds WHERE traveller_id = ? AND listing_id = ? AND status = 'held' AND expires_at > ? ORDER BY expires_at",
      )
      .all(travellerId, listingId, at.toISOString()) as HoldRow[];
    return rows.map(row => Hold.fromSnapshot(toHoldSnapshot(row)));
  }

  async save(hold: Hold): Promise<IResult<undefined>> {
    const { connection } = this.database;
    const s = hold.toSnapshot();

    if (hold.version === 0) {
      connection
        .prepare(
          'INSERT INTO holds (id, listing_id, traveller_id, check_in, check_out, guests, expires_at, status, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)',
        )
        .run(s.id, s.listingId, s.travellerId, s.checkIn, s.checkOut, s.guests, s.expiresAt, s.status);
      return Result.ok();
    }

    const { changes } = connection
      .prepare('UPDATE holds SET status = ?, version = ? WHERE id = ? AND version = ?')
      .run(s.status, hold.version + 1, s.id, hold.version);
    if (changes === 0) {
      return Result.fail(
        new ConcurrencyConflictException('Booking', 'The hold changed since it was read', { id: s.id }),
      );
    }
    return Result.ok();
  }
}

export function toHoldSnapshot(row: HoldRow): HoldSnapshot {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    expiresAt: row.expires_at,
    status: row.status as HoldStatus,
    version: row.version,
  };
}
