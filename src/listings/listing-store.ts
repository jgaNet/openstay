import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { CancellationPolicy, Listing, ListingDescription, ListingStatus } from './listing';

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

  /**
   * The published listings in `city` (whatever its case) with room for `guests`, in the order a search gives them:
   * the lowest nightly price first, then the one published first, then by id.
   */
  searchPublished(city: string, guests: number): Listing[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM listings
         WHERE status = 'published' AND capacity >= ? AND fold_case(city) = fold_case(?)
         ORDER BY nightly_price ASC, COALESCE(published_at, created_at) ASC, id ASC`,
      )
      .all(guests, city) as unknown as ListingRow[];
    return rows.map(toListing);
  }

  /** The host's listings in every status, the most recently created first. */
  listByHost(hostId: string): Listing[] {
    const rows = this.db
      .prepare('SELECT * FROM listings WHERE host_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(hostId) as unknown as ListingRow[];
    return rows.map(toListing);
  }
}
