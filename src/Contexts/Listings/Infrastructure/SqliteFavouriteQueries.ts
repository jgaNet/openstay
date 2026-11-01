import { SqliteDatabase } from '@Architecture/Infrastructure/Sqlite/SqliteDatabase';

import { FavouriteView } from '@Contexts/Listings/Domain/Favourites/FavouriteReadModels';
import { IFavouriteQueries } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouriteQueries';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

type Row = { id: string; title: string; city: string; nightly_price: number; status: string };

/**
 * The favourites as read models: each saved listing joined to the listings table, as it is now. A listing suspended or
 * archived since it was saved is still read, with its state. Created by SqliteFavourites' schema and SqliteListings'.
 */
export class SqliteFavouriteQueries implements IFavouriteQueries {
  constructor(private readonly database: SqliteDatabase) {}

  async findByTraveller(travellerId: string): Promise<FavouriteView[]> {
    const rows = this.database.connection
      .prepare(
        `SELECT l.id, l.title, l.city, l.nightly_price, l.status
           FROM favourite_listings f
           JOIN listings l ON l.id = f.listing_id
          WHERE f.traveller_id = ?
          ORDER BY f.seq DESC`,
      )
      .all(travellerId) as Row[];
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      nightlyPrice: row.nightly_price,
      status: row.status as ListingStatus,
    }));
  }
}
