import { ConcurrencyConflictException, Id, IResult, Result } from '@Architecture/Domain';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { NightRange } from '@Contexts/Booking/Domain/ListingCalendar/NightRange';
import { Hold, HoldSnapshot, HoldStatus } from '@Contexts/Booking/Domain/Hold/Hold';
import { IHoldRepository } from '@Contexts/Booking/Domain/Hold/Ports/IHoldRepository';

type HoldRow = {
  id: string;
  listing_id: string;
  traveller_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  expires_at: string;
  status: HoldStatus;
  version: number;
};

const COLUMNS = 'id, listing_id, traveller_id, check_in, check_out, guests, expires_at, status, version';

/**
 * Holds in the application's database. A hold is added once and then changed by its release or by a booking; each write
 * is `UPDATE ... WHERE version = ?`, so a second writer on the same version is a conflict, never a lost change.
 */
export class SqliteHoldRepository implements IHoldRepository {
  constructor(private readonly db: SqliteDatabase) {}

  async findById(id: Id): Promise<Hold | undefined> {
    const row = this.db.writer.prepare(`SELECT ${COLUMNS} FROM holds WHERE id = ?`).get(id.value) as
      HoldRow | undefined;
    return row ? Hold.fromSnapshot(toSnapshot(row)) : undefined;
  }

  async countRunningFor(travellerId: string, at: Date): Promise<number> {
    const row = this.db.writer
      .prepare('SELECT COUNT(*) AS running FROM holds WHERE traveller_id = ? AND status = ? AND expires_at > ?')
      .get(travellerId, HoldStatus.HELD, at.toISOString()) as { running: number };
    return Number(row.running);
  }

  async runningSharing(travellerId: string, listingId: string, stay: NightRange, at: Date): Promise<Hold[]> {
    // Two stays share a night when each starts before the other ends.
    const rows = this.db.writer
      .prepare(
        `SELECT ${COLUMNS} FROM holds
         WHERE traveller_id = ? AND listing_id = ? AND status = ? AND expires_at > ?
           AND check_in < ? AND check_out > ?
         ORDER BY expires_at ASC, id ASC`,
      )
      .all(travellerId, listingId, HoldStatus.HELD, at.toISOString(), stay.to, stay.from) as HoldRow[];
    return rows.map(row => Hold.fromSnapshot(toSnapshot(row)));
  }

  async save(hold: Hold): Promise<IResult<unknown>> {
    const s: HoldSnapshot = hold.toSnapshot();
    try {
      if (s.version === 0) {
        this.db.writer
          .prepare(`INSERT INTO holds (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(s.id, s.listingId, s.travellerId, s.checkIn, s.checkOut, s.guests, s.expiresAt, s.status, 1);
      } else {
        const { changes } = this.db.writer
          .prepare('UPDATE holds SET status = ?, version = ? WHERE id = ? AND version = ?')
          .run(s.status, s.version + 1, s.id, s.version);
        if (Number(changes) === 0) return conflict(s.id);
      }
      return Result.ok();
    } catch (error) {
      if (String(error).includes('UNIQUE')) return conflict(s.id);
      return Result.fail(error);
    }
  }
}

function toSnapshot(row: HoldRow): HoldSnapshot {
  return {
    id: row.id,
    listingId: row.listing_id,
    travellerId: row.traveller_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: Number(row.guests),
    expiresAt: row.expires_at,
    status: row.status,
    version: Number(row.version),
  };
}

function conflict(holdId: string): IResult<unknown> {
  return Result.fail(new ConcurrencyConflictException('Booking', 'The hold changed since it was read', { holdId }));
}
