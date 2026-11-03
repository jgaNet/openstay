import type { Database } from '../database';
import type { Account } from '../accounts/accounts';
import { HttpError } from '../http';
import type { Listing, ListingStatus, Listings } from '../listings/listings';

/** A saved listing as the favourites list answers it. `status` is the listing's state now, which may no longer be published. */
export interface Favourite {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: ListingStatus;
}

interface FavouriteRow {
  id: string;
  title: string;
  city: string;
  nightly_price: number;
  status: ListingStatus;
}

/** The favourites each account keeps: only a published listing can be saved, and each account sees its own list. */
export class Favourites {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /**
   * Saves a published listing to `actor`'s favourites. Saving one already saved changes nothing. A listing `actor` cannot
   * see is `404`, as if it did not exist; one they can see but that is not published (a draft, suspended or archived
   * listing, seen by its host) is `409`, saying its state.
   */
  async save(actor: Account, listingId: string): Promise<void> {
    const listing: Listing | undefined = await this.listings.findVisible(listingId, actor);
    if (listing === undefined) {
      throw new HttpError(404, 'no such listing');
    }
    if (listing.status !== 'published') {
      throw new HttpError(409, `cannot save: the listing is ${listing.status}`);
    }
    await this.database.run(
      'INSERT INTO favourites (account_id, listing_id, saved_at) VALUES (?, ?, ?) ON CONFLICT (account_id, listing_id) DO NOTHING',
      [actor.id, listingId, new Date().toISOString()],
    );
  }

  /**
   * Removes a listing from `actor`'s favourites. Removing one not saved changes nothing. Whatever state the listing is in,
   * it can be removed: a suspended or archived listing saved earlier does not stay in the list for good.
   */
  async remove(actor: Account, listingId: string): Promise<void> {
    await this.database.run('DELETE FROM favourites WHERE account_id = ? AND listing_id = ?', [actor.id, listingId]);
  }

  /** The listings `actor` has saved, the most recently saved first. Each keeps the state it is in now. */
  async listFor(actor: Account): Promise<Favourite[]> {
    const rows = await this.database.all<FavouriteRow>(
      `SELECT l.id, l.title, l.city, l.nightly_price, l.status
         FROM favourites f
         JOIN listings l ON l.id = f.listing_id
        WHERE f.account_id = ?
        ORDER BY f.saved_at DESC, f.seq DESC`,
      [actor.id],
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
