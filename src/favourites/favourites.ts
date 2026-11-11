import { Currency, currencyOf } from '../listings/currencies';
import { clockIso } from '../clock';
import type { Database } from '../database';
import { Refusal } from '../errors';
import { ListingStatus, Listings } from '../listings/listings';
import { inTransaction } from '../transactions';

/** A listing an account saved, as its traveller reads it in the favourites: its status says whether it can be booked. */
export interface Favourite {
  id: string;
  title: string;
  city: string;
  nightlyPrice: number;
  /** The currency of the listing's prices (request 87). */
  currency: Currency;
  status: ListingStatus;
}

interface Row {
  id: string;
  title: string;
  city: string;
  nightly_price: number;
  currency: string;
  status: ListingStatus;
}

/** The favourites the accounts keep: the published listings each one saved, in the database it was given. */
export class Favourites {
  constructor(
    private readonly database: Database,
    private readonly listings: Listings,
  ) {}

  /**
   * Saves a published listing to the account's favourites. Saving one already saved changes nothing, and so
   * does keeping its first time. A listing that is not published, or that does not exist, is a 404 whoever asks.
   */
  async save(accountId: string, listingId: string): Promise<void> {
    await inTransaction(this.database, async () => {
      const listing = await this.listings.find(listingId);
      if (listing?.status !== 'published') {
        throw new Refusal(404, 'there is no such listing');
      }
      await this.database
        .prepare(
          'INSERT INTO favourites (account_id, listing_id, saved_at) VALUES (?, ?, ?) ON CONFLICT (account_id, listing_id) DO NOTHING',
        )
        .run(accountId, listingId, clockIso());
    });
  }

  /** Removes a listing from the account's favourites. Removing one not saved changes nothing. */
  async remove(accountId: string, listingId: string): Promise<void> {
    await this.database
      .prepare('DELETE FROM favourites WHERE account_id = ? AND listing_id = ?')
      .run(accountId, listingId);
  }

  /**
   * The account's favourites, the most recently saved first. A listing suspended or archived since it was saved
   * stays in the list, with its status.
   */
  async mine(accountId: string): Promise<Favourite[]> {
    const rows = await this.database
      .prepare(
        `SELECT listings.id, listings.title, listings.city, listings.nightly_price, listings.currency, listings.status
           FROM favourites JOIN listings ON listings.id = favourites.listing_id
          WHERE favourites.account_id = ?
          ORDER BY favourites.saved_at DESC, favourites.seq DESC`,
      )
      .all<Row>(accountId);
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      currency: currencyOf(row.currency),
      status: row.status,
    }));
  }
}
