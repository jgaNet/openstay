import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Hold, HoldSnapshot, HoldStatus } from '@Contexts/Booking/Domain/Hold/Hold';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

/**
 * One row a hold. A hold still running is one `held` whose `expires_at` is later than now: ISO instants sort as text. `group_id` is
 * the group the hold was placed in, `NULL` for a hold on its own, and for every hold made before groups (the group-holds storm).
 */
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
  ALTER TABLE holds ADD COLUMN IF NOT EXISTS group_id TEXT;
  CREATE INDEX IF NOT EXISTS holds_by_group ON holds (group_id);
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
  group_id: string | null;
  version: number;
};

/**
 * The holds in the database. The version is the optimistic-concurrency check: a hold read at version n is stored at
 * n + 1 only if its row is still at n.
 */
export class PostgresHolds implements IHoldRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('booking', HOLDS_SCHEMA);
  }

  async findById(id: string): Promise<Hold | null> {
    const row = await this.database.get<HoldRow>('SELECT * FROM holds WHERE id = ?', id);
    return row ? Hold.fromSnapshot(toHoldSnapshot(row)) : null;
  }

  /** A stay is a group, or a hold on its own: the holds of a group share its id, and a hold on its own is counted by its own. */
  async countRunningStaysByTraveller(travellerId: string, at: Date): Promise<number> {
    // The count is a rule's (the stays a traveller may hold at once): within a transaction, a second hold of the same traveller
    // waits until the first one is saved, and counts it (ADR 216).
    await this.database.lock(`stays-of:${travellerId}`);
    const row = await this.database.get<{ count: number }>(
      "SELECT COUNT(DISTINCT COALESCE(group_id, 'hold:' || id)) AS count FROM holds WHERE traveller_id = ? AND status = 'held' AND expires_at > ?",
      travellerId,
      at.toISOString(),
    );
    return Number(row?.count ?? 0);
  }

  async findRunningByGroup(groupId: string, at: Date): Promise<Hold[]> {
    const rows = await this.database.all<HoldRow>(
      `SELECT * FROM holds WHERE group_id = ? AND status = 'held' AND expires_at > ? ORDER BY id COLLATE "C"`,
      groupId,
      at.toISOString(),
    );
    return rows.map(row => Hold.fromSnapshot(toHoldSnapshot(row)));
  }

  async findRunningByTravellerAndListing(travellerId: string, listingId: string, at: Date): Promise<Hold[]> {
    const rows = await this.database.all<HoldRow>(
      `SELECT * FROM holds WHERE traveller_id = ? AND listing_id = ? AND status = 'held' AND expires_at > ?
        ORDER BY expires_at COLLATE "C"`,
      travellerId,
      listingId,
      at.toISOString(),
    );
    return rows.map(row => Hold.fromSnapshot(toHoldSnapshot(row)));
  }

  async findRunningByTraveller(travellerId: string, at: Date): Promise<Hold[]> {
    const rows = await this.database.all<HoldRow>(
      `SELECT * FROM holds WHERE traveller_id = ? AND status = 'held' AND expires_at > ? ORDER BY id COLLATE "C"`,
      travellerId,
      at.toISOString(),
    );
    return rows.map(row => Hold.fromSnapshot(toHoldSnapshot(row)));
  }

  async save(hold: Hold): Promise<IResult<undefined>> {
    const s = hold.toSnapshot();

    if (hold.version === 0) {
      await this.database.run(
        'INSERT INTO holds (id, listing_id, traveller_id, check_in, check_out, guests, expires_at, status, group_id, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
        s.id,
        s.listingId,
        s.travellerId,
        s.checkIn,
        s.checkOut,
        s.guests,
        s.expiresAt,
        s.status,
        s.groupId,
      );
      return Result.ok();
    }

    const changes = await this.database.run(
      'UPDATE holds SET status = ?, version = ? WHERE id = ? AND version = ?',
      s.status,
      hold.version + 1,
      s.id,
      hold.version,
    );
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
    groupId: row.group_id ?? null,
    version: row.version,
  };
}
