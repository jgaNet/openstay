import type { DatabaseSync } from 'node:sqlite';
import { transaction } from '../database';
import type { ListingStatus } from '../listings/listing';

/** A saved listing as the favourites list shows it. Its status is the listing's now: a listing saved may since be suspended or archived. */
export interface FavouriteEntry {
  readonly id: string;
  readonly title: string;
  readonly city: string;
  readonly nightlyPrice: number;
  readonly status: ListingStatus;
}

interface FavouriteRow {
  id: string;
  title: string;
  city: string;
  nightly_price: number;
  status: ListingStatus;
}

/** Reads and writes the listings each account saved. */
export class FavouriteStore {
  constructor(private readonly db: DatabaseSync) {}

  /**
   * Saves a listing to the favourites of an account. Only a published listing can be saved: when the listing is not
   * published, nothing is saved and this answers false. A listing already saved stays where it is, with the time it was
   * first saved, and this answers true.
   */
  save(accountId: string, listingId: string): boolean {
    const published = this.db.prepare("SELECT 1 FROM listings WHERE id = ? AND status = 'published'");
    const insert = this.db.prepare(
      'INSERT OR IGNORE INTO favourites (account_id, listing_id, saved_at) VALUES (?, ?, ?)',
    );
    return transaction(this.db, () => {
      if (published.get(listingId) === undefined) {
        return false;
      }
      insert.run(accountId, listingId, new Date().toISOString());
      return true;
    });
  }

  /** Removes a listing from the favourites of an account. A listing not saved is left as it is. */
  remove(accountId: string, listingId: string): void {
    this.db.prepare('DELETE FROM favourites WHERE account_id = ? AND listing_id = ?').run(accountId, listingId);
  }

  /** The listings an account saved, the most recently saved first. Other accounts' favourites are not in it. */
  listOf(accountId: string): FavouriteEntry[] {
    const rows = this.db
      .prepare(
        `SELECT listings.id, listings.title, listings.city, listings.nightly_price, listings.status
         FROM favourites
         JOIN listings ON listings.id = favourites.listing_id
         WHERE favourites.account_id = ?
         ORDER BY favourites.saved_at DESC, favourites.rowid DESC`,
      )
      .all(accountId) as unknown as FavouriteRow[];
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      status: row.status,
    }));
  }
}
