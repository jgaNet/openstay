import type { DatabaseSync } from 'node:sqlite';
import { Refusal } from '../errors';
import { ListingStatus, Listings } from '../listings/listings';
import { inTransaction } from '../transactions';

/** A listing an account saved, as its traveller reads it in the favourites: its status says whether it can be booked. */
export interface Favourite {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  status: ListingStatus;
}

interface Row {
  id: string;
  title: string;
  city: string;
  nightly_price: number;
  status: ListingStatus;
}

/** The favourites the accounts keep: the published listings each one saved, in the database it was given. */
export class Favourites {
  constructor(
    private readonly database: DatabaseSync,
    private readonly listings: Listings,
  ) {}

  /**
   * Saves a published listing to the account's favourites. Saving one already saved changes nothing, and so
   * does keeping its first time. A listing that is not published, or that does not exist, is a 404 whoever asks.
   */
  save(accountId: string, listingId: string): void {
    inTransaction(
      this.database,
      () => {
        const listing = this.listings.find(listingId);
        if (listing?.status !== 'published') {
          throw new Refusal(404, 'there is no such listing');
        }
        this.database
          .prepare('INSERT OR IGNORE INTO favourites (account_id, listing_id, saved_at) VALUES (?, ?, ?)')
          .run(accountId, listingId, new Date().toISOString());
      },
      'IMMEDIATE',
    );
  }

  /** Removes a listing from the account's favourites. Removing one not saved changes nothing. */
  remove(accountId: string, listingId: string): void {
    this.database.prepare('DELETE FROM favourites WHERE account_id = ? AND listing_id = ?').run(accountId, listingId);
  }

  /**
   * The account's favourites, the most recently saved first. A listing suspended or archived since it was saved
   * stays in the list, with its status.
   */
  mine(accountId: string): Favourite[] {
    const rows = this.database
      .prepare(
        `SELECT listings.id, listings.title, listings.city, listings.nightly_price, listings.status
           FROM favourites JOIN listings ON listings.id = favourites.listing_id
          WHERE favourites.account_id = ?
          ORDER BY favourites.saved_at DESC, favourites.rowid DESC`,
      )
      .all(accountId) as unknown as Row[];
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      status: row.status,
    }));
  }
}
