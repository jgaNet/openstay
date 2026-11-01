import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database';
import { nightsBetween } from '../listings/dates';

/** A hold as its traveller sees it while it runs. */
export interface Hold {
  readonly id: string;
  readonly listingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
  readonly expiresAt: string;
}

/** What a hold is made of: the listing, the nights of the stay, and the number of guests. */
export interface HoldStay {
  readonly listingId: string;
  readonly checkIn: string;
  readonly checkOut: string;
  readonly guests: number;
}

interface HoldRow {
  id: string;
  listing_id: string;
  check_in: string;
  check_out: string;
  guests: number;
  expires_at: string;
}

function toHold(row: HoldRow): Hold {
  return {
    id: row.id,
    listingId: row.listing_id,
    checkIn: row.check_in,
    checkOut: row.check_out,
    guests: row.guests,
    expiresAt: row.expires_at,
  };
}

/**
 * Ends the holds whose time has run out: their rows are removed, so their nights are free again. Nobody has to act first:
 * this runs before anything reads or takes nights, so a hold is ended as soon as its time has passed.
 */
export function expireHolds(db: DatabaseSync): void {
  const nowIso = new Date().toISOString();
  if (db.prepare('SELECT 1 FROM holds WHERE expires_at <= ? LIMIT 1').get(nowIso) === undefined) {
    return;
  }
  db.prepare('DELETE FROM holds WHERE expires_at <= ?').run(nowIso);
}

/**
 * The nights from `from` up to the night before `to` that running holds keep. Without a `viewerId`, every running hold
 * counts: that is what the calendar and the search show. With one, the holds of that traveller do not count, since a
 * hold does not take nights for the traveller who holds them: that is what quotes, bookings and new holds are checked
 * against.
 */
export function heldNightsOf(
  db: DatabaseSync,
  listingId: string,
  from: string,
  to: string,
  viewerId?: string,
): Set<string> {
  expireHolds(db);
  const rows = db
    .prepare(
      `SELECT check_in, check_out FROM holds
       WHERE listing_id = ? AND check_in < ? AND check_out > ? AND (? IS NULL OR traveller_id <> ?)`,
    )
    .all(listingId, to, from, viewerId ?? null, viewerId ?? null) as unknown as {
    check_in: string;
    check_out: string;
  }[];
  const nights = new Set<string>();
  for (const row of rows) {
    const start = row.check_in > from ? row.check_in : from;
    const end = row.check_out < to ? row.check_out : to;
    for (const night of nightsBetween(start, end)) {
      nights.add(night);
    }
  }
  return nights;
}

/** Whether a running hold keeps `night` (written `YYYY-MM-DD`) of the listing, for anyone. */
export function isNightHeld(db: DatabaseSync, listingId: string, night: string): boolean {
  expireHolds(db);
  return (
    db
      .prepare('SELECT 1 FROM holds WHERE listing_id = ? AND check_in <= ? AND check_out > ? LIMIT 1')
      .get(listingId, night, night) !== undefined
  );
}

/** Reads and writes the holds in the database. A hold is written once, and then only ended: it is never changed. */
export class HoldStore {
  constructor(private readonly db: DatabaseSync) {}

  /** Runs `work` in one write transaction, so that what it checks about the nights and the holds is still true when it writes. */
  transaction<T>(work: () => T): T {
    return transaction(this.db, work);
  }

  /** Keeps a hold of `stay` for `travellerId`, running until `expiresAt`, and returns its id. */
  create(travellerId: string, stay: HoldStay, expiresAt: string): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO holds (id, listing_id, traveller_id, check_in, check_out, guests, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        stay.listingId,
        travellerId,
        stay.checkIn,
        stay.checkOut,
        stay.guests,
        new Date().toISOString(),
        expiresAt,
      );
    return id;
  }

  /** How many holds the traveller has running. */
  countRunning(travellerId: string): number {
    expireHolds(this.db);
    const row = this.db.prepare('SELECT COUNT(*) AS count FROM holds WHERE traveller_id = ?').get(travellerId) as {
      count: number;
    };
    return row.count;
  }

  /** The traveller's holds still running, the most recently made first. Other travellers' holds are not in it. */
  listOf(travellerId: string): Hold[] {
    expireHolds(this.db);
    const rows = this.db
      .prepare('SELECT * FROM holds WHERE traveller_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(travellerId) as unknown as HoldRow[];
    return rows.map(toHold);
  }

  /**
   * Ends a hold of the traveller's that is still running: its nights are free again. Answers whether one was ended. Another
   * traveller's hold, or one already ended, is not theirs to end, and is left as it is.
   */
  release(travellerId: string, id: string): boolean {
    expireHolds(this.db);
    const { changes } = this.db.prepare('DELETE FROM holds WHERE id = ? AND traveller_id = ?').run(id, travellerId);
    return changes > 0;
  }

  /**
   * Ends the traveller's holds of the listing that share a night with the stay from `checkIn` up to `checkOut`: the
   * traveller has booked those nights, so the holds are used up. Holds of the same listing for other nights are kept.
   */
  useUp(travellerId: string, listingId: string, checkIn: string, checkOut: string): void {
    this.db
      .prepare('DELETE FROM holds WHERE traveller_id = ? AND listing_id = ? AND check_in < ? AND check_out > ?')
      .run(travellerId, listingId, checkOut, checkIn);
  }
}
