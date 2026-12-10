import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { FavouriteView } from '@Contexts/Listings/Domain/Favourites/FavouriteReadModels';
import { IFavouriteQueries } from '@Contexts/Listings/Domain/Favourites/Ports/IFavouriteQueries';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';

type Row = { id: string; title: string; city: string; nightly_price: number | null; currency: string; status: string };

/**
 * The favourites as read models: each saved listing joined to the listings table, as it is now. A listing suspended or
 * archived since it was saved is still read, with its state; one its host unlisted is left out while it stays unlisted, and shows again
 * once it is listed (the unlisted-listing storm). Created by PostgresFavourites' schema and PostgresListings'.
 */
export class PostgresFavouriteQueries implements IFavouriteQueries {
  constructor(private readonly database: PostgresDatabase) {}

  async findByTraveller(travellerId: string): Promise<FavouriteView[]> {
    const rows = await this.database.all<Row>(
      `SELECT l.id, l.title, l.city, l.nightly_price, l.currency, l.status
         FROM favourite_listings f
         JOIN listings l ON l.id = f.listing_id
        WHERE f.traveller_id = ? AND l.visibility IS DISTINCT FROM 'unlisted'
        ORDER BY f.seq DESC`,
      travellerId,
    );
    return rows.map(row => ({
      id: row.id,
      title: row.title,
      city: row.city,
      // A listing hosted for free asks no price: its nights read 0 (the free-hosting storm).
      nightlyPrice: row.nightly_price ?? 0,
      currency: row.currency,
      status: row.status as ListingStatus,
    }));
  }
}
