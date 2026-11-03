import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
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
export async function expireHolds(db: Database): Promise<void> {
  const nowIso = new Date().toISOString();
  if ((await db.get('SELECT 1 FROM holds WHERE expires_at <= $1 LIMIT 1', [nowIso])) === undefined) {
    return;
  }
  await db.run('DELETE FROM holds WHERE expires_at <= $1', [nowIso]);
}

/**
 * The nights from `from` up to the night before `to` that running holds keep. Without a `viewerId`, every running hold
 * counts: that is what the calendar and the search show. With one, the holds of that traveller do not count, since a
 * hold does not take nights for the traveller who holds them: that is what quotes, bookings and new holds are checked
 * against.
 */
export async function heldNightsOf(
  db: Database,
  listingId: string,
  from: string,
  to: string,
  viewerId?: string,
): Promise<Set<string>> {
  await expireHolds(db);
  const rows = await db.all<{ check_in: string; check_out: string }>(
    `SELECT check_in, check_out FROM holds
     WHERE listing_id = $1 AND check_in < $2 AND check_out > $3 AND ($4::text IS NULL OR traveller_id <> $5)`,
    [listingId, to, from, viewerId ?? null, viewerId ?? null],
  );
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
export async function isNightHeld(db: Database, listingId: string, night: string): Promise<boolean> {
  await expireHolds(db);
  return (
    (await db.get('SELECT 1 FROM holds WHERE listing_id = $1 AND check_in <= $2 AND check_out > $3 LIMIT 1', [
      listingId,
      night,
      night,
    ])) !== undefined
  );
}

/** Reads and writes the holds in the database. A hold is written once, and then only ended: it is never changed. */
export class HoldStore {
  constructor(private readonly db: Database) {}

  /** Runs `work` in one write transaction, so that what it checks about the nights and the holds is still true when it writes. */
  async transaction<T>(work: () => Promise<T>): Promise<T> {
    return this.db.transaction(work);
  }

  /** Keeps a hold of `stay` for `travellerId`, running until `expiresAt`, and returns its id. */
  async create(travellerId: string, stay: HoldStay, expiresAt: string): Promise<string> {
    const id = randomUUID();
    await this.db.run(
      `INSERT INTO holds (id, listing_id, traveller_id, check_in, check_out, guests, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, stay.listingId, travellerId, stay.checkIn, stay.checkOut, stay.guests, new Date().toISOString(), expiresAt],
    );
    return id;
  }

  /** How many holds the traveller has running. */
  async countRunning(travellerId: string): Promise<number> {
    await expireHolds(this.db);
    const row = await this.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM holds WHERE traveller_id = $1', [
      travellerId,
    ]);
    return row?.count ?? 0;
  }

  /** The traveller's holds still running, the most recently made first. Other travellers' holds are not in it. */
  async listOf(travellerId: string): Promise<Hold[]> {
    await expireHolds(this.db);
    const rows = await this.db.all<HoldRow>(
      'SELECT * FROM holds WHERE traveller_id = $1 ORDER BY created_at DESC, seq DESC',
      [travellerId],
    );
    return rows.map(toHold);
  }

  /**
   * Ends a hold of the traveller's that is still running: its nights are free again. Answers whether one was ended. Another
   * traveller's hold, or one already ended, is not theirs to end, and is left as it is.
   */
  async release(travellerId: string, id: string): Promise<boolean> {
    await expireHolds(this.db);
    const changes = await this.db.run('DELETE FROM holds WHERE id = $1 AND traveller_id = $2', [id, travellerId]);
    return changes > 0;
  }

  /**
   * Ends the traveller's holds of the listing that share a night with the stay from `checkIn` up to `checkOut`: the
   * traveller has booked those nights, so the holds are used up. Holds of the same listing for other nights are kept.
   */
  async useUp(travellerId: string, listingId: string, checkIn: string, checkOut: string): Promise<void> {
    await this.db.run(
      'DELETE FROM holds WHERE traveller_id = $1 AND listing_id = $2 AND check_in < $3 AND check_out > $4',
      [travellerId, listingId, checkOut, checkIn],
    );
  }
}
