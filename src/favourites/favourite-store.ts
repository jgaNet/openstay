import type { Database } from '../database';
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
  constructor(private readonly db: Database) {}

  /**
   * Saves a listing to the favourites of an account. Only a published listing can be saved: when the listing is not
   * published, nothing is saved and this answers false. A listing already saved stays where it is, with the time it was
   * first saved, and this answers true.
   */
  async save(accountId: string, listingId: string): Promise<boolean> {
    return this.db.transaction(async () => {
      const published = await this.db.get("SELECT 1 FROM listings WHERE id = $1 AND status = 'published'", [listingId]);
      if (published === undefined) {
        return false;
      }
      await this.db.run(
        'INSERT INTO favourites (account_id, listing_id, saved_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [accountId, listingId, new Date().toISOString()],
      );
      return true;
    });
  }

  /** Removes a listing from the favourites of an account. A listing not saved is left as it is. */
  async remove(accountId: string, listingId: string): Promise<void> {
    await this.db.run('DELETE FROM favourites WHERE account_id = $1 AND listing_id = $2', [accountId, listingId]);
  }

  /** The listings an account saved, the most recently saved first. Other accounts' favourites are not in it. */
  async listOf(accountId: string): Promise<FavouriteEntry[]> {
    const rows = await this.db.all<FavouriteRow>(
      `SELECT listings.id, listings.title, listings.city, listings.nightly_price, listings.status
       FROM favourites
       JOIN listings ON listings.id = favourites.listing_id
       WHERE favourites.account_id = $1
       ORDER BY favourites.saved_at DESC, favourites.seq DESC`,
      [accountId],
    );
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      status: row.status,
    }));
  }
}
