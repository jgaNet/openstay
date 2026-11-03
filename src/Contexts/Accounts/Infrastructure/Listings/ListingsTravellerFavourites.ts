import { ITravellerFavourites } from '@Contexts/Accounts/Application/Ports/ITravellerFavourites';
import { TravellerFavourite } from '@Contexts/Accounts/Application/ReadModel/TravellerExport';
import { ITravellerFavouriteQueries } from '@Contexts/Listings/Domain/Favourites/Ports/ITravellerFavouriteQueries';

/** Answers the export's TravellerFavourites port from Listings' read side, copying each saved listing into Accounts' words (docs/adr/0050-the-traveller-export.md). */
export class ListingsTravellerFavourites implements ITravellerFavourites {
  constructor(private readonly favourites: ITravellerFavouriteQueries) {}

  async listFor(accountId: string): Promise<TravellerFavourite[]> {
    return (await this.favourites.listFor(accountId)).map(listing => ({
      id: listing.id,
      title: listing.title,
      city: listing.city,
      nightlyPrice: listing.nightlyPrice,
      status: listing.status,
    }));
  }
}
