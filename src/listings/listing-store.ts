import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { StayLimits } from './calendar';
import { CancellationPolicy, Listing, ListingDescription, ListingStatus } from './listing';
import type { StaySearch } from './listing-search';

interface ListingRow {
  id: string;
  host_id: string;
  title: string;
  city: string;
  capacity: number;
  nightly_price: number;
  cleaning_fee: number;
  cancellation_policy: CancellationPolicy;
  status: ListingStatus;
  min_nights: number;
  max_nights: number;
  tourist_tax: number;
}

function toListing(row: ListingRow): Listing {
  return {
    id: row.id,
    hostId: row.host_id,
    title: row.title,
    city: row.city,
    capacity: row.capacity,
    nightlyPrice: row.nightly_price,
    cleaningFee: row.cleaning_fee,
    cancellationPolicy: row.cancellation_policy,
    status: row.status,
    minNights: row.min_nights,
    maxNights: row.max_nights,
    touristTax: row.tourist_tax,
  };
}

/** Reads and writes listings in the database. A new listing is a draft. */
export class ListingStore {
  constructor(private readonly db: DatabaseSync) {}

  create(hostId: string, description: ListingDescription): string {
    const id = randomUUID();
    this.db
      .prepare(
        `INSERT INTO listings (id, host_id, title, city, capacity, nightly_price, cleaning_fee, cancellation_policy, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
      )
      .run(
        id,
        hostId,
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        new Date().toISOString(),
      );
    return id;
  }

  find(id: string): Listing | undefined {
    const row = this.db.prepare('SELECT * FROM listings WHERE id = ?').get(id) as ListingRow | undefined;
    return row && toListing(row);
  }

  replaceDescription(id: string, description: ListingDescription): void {
    this.db
      .prepare(
        'UPDATE listings SET title = ?, city = ?, capacity = ?, nightly_price = ?, cleaning_fee = ?, cancellation_policy = ? WHERE id = ?',
      )
      .run(
        description.title,
        description.city,
        description.capacity,
        description.nightlyPrice,
        description.cleaningFee,
        description.cancellationPolicy,
        id,
      );
  }

  /** Sets the status. The first publication is kept: a listing suspended and published again keeps its place in the search. */
  setStatus(id: string, status: ListingStatus): void {
    this.db
      .prepare('UPDATE listings SET status = ?, published_at = COALESCE(published_at, ?) WHERE id = ?')
      .run(status, status === 'published' ? new Date().toISOString() : null, id);
  }

  /** Records the stay limits of a listing. */
  setStayLimits(id: string, limits: StayLimits): void {
    this.db
      .prepare('UPDATE listings SET min_nights = ?, max_nights = ? WHERE id = ?')
      .run(limits.minNights, limits.maxNights, id);
  }

  /** Records the tourist tax per guest and per night, in cents. */
  setTouristTax(id: string, perGuestPerNight: number): void {
    this.db.prepare('UPDATE listings SET tourist_tax = ? WHERE id = ?').run(perGuestPerNight, id);
  }

  /** Blocks each of `nights` (dates written `YYYY-MM-DD`). A night already blocked stays blocked. */
  blockNights(id: string, nights: readonly string[]): void {
    const insert = this.db.prepare('INSERT OR IGNORE INTO blocked_nights (listing_id, night) VALUES (?, ?)');
    this.inTransaction(() => {
      for (const night of nights) {
        insert.run(id, night);
      }
    });
  }

  /** Frees the blocked nights from `from` up to the night before `to`. A night not blocked is left as it is. */
  unblockNights(id: string, from: string, to: string): void {
    this.db.prepare('DELETE FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?').run(id, from, to);
  }

  /** The nights from `from` up to the night before `to` that are blocked. */
  blockedNights(id: string, from: string, to: string): Set<string> {
    const rows = this.db
      .prepare('SELECT night FROM blocked_nights WHERE listing_id = ? AND night >= ? AND night < ?')
      .all(id, from, to) as unknown as { night: string }[];
    return new Set(rows.map(row => row.night));
  }

  /**
   * The published listings in `city` (whatever its case) with room for `guests`, in the order a search gives them:
   * the lowest nightly price first, then the one published first, then by id. With a `stay`, a listing is left out
   * when one of the stay's nights is blocked, or when the stay is shorter or longer than the listing's stay limits.
   */
  searchPublished(city: string, guests: number, stay?: StaySearch): Listing[] {
    const conditions = ["status = 'published'", 'capacity >= ?', 'fold_case(city) = fold_case(?)'];
    const values: (string | number)[] = [guests, city];
    if (stay !== undefined) {
      conditions.push(
        'min_nights <= ?',
        'max_nights >= ?',
        `NOT EXISTS (SELECT 1 FROM blocked_nights
           WHERE blocked_nights.listing_id = listings.id AND blocked_nights.night >= ? AND blocked_nights.night < ?)`,
      );
      values.push(stay.nights, stay.nights, stay.checkIn, stay.checkOut);
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM listings
         WHERE ${conditions.join(' AND ')}
         ORDER BY nightly_price ASC, COALESCE(published_at, created_at) ASC, id ASC`,
      )
      .all(...values) as unknown as ListingRow[];
    return rows.map(toListing);
  }

  /** Runs `work` in one transaction: all its writes are kept, or none if it throws. */
  private inTransaction(work: () => void): void {
    this.db.exec('BEGIN');
    try {
      work();
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  /** The host's listings in every status, the most recently created first. */
  listByHost(hostId: string): Listing[] {
    const rows = this.db
      .prepare('SELECT * FROM listings WHERE host_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(hostId) as unknown as ListingRow[];
    return rows.map(toListing);
  }
}
