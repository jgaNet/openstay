import { IFavouriteQueries } from '@Contexts/Listings/Application/Ports/IFavouriteQueries';
import { FavouriteView } from '@Contexts/Listings/Application/ReadModel/FavouriteView';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

import type { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

type FavouriteRow = { id: string; title: string; city: string; nightly_price: number; status: string };

/**
 * The favourites list: each saved listing joined to its own row, so the title, price and state are the listing's
 * now. No status is filtered: a listing suspended or archived since it was saved stays in the list.
 */
export class SqliteFavouriteQueries implements IFavouriteQueries {
  constructor(private readonly db: SqliteDatabase) {}

  async listFor(travellerId: string): Promise<FavouriteView[]> {
    const rows = this.db.reader
      .prepare(
        `SELECT l.id, l.title, l.city, l.nightly_price, l.status
         FROM favourite_entries e
         JOIN favourites f ON f.id = e.favourites_id
         JOIN listings l ON l.id = e.listing_id
         WHERE f.traveller_id = ?
         ORDER BY e.saved_at DESC, e.rowid DESC`,
      )
      .all(travellerId) as FavouriteRow[];
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: Number(row.nightly_price),
      status: row.status as ListingStatus,
    }));
  }
}
