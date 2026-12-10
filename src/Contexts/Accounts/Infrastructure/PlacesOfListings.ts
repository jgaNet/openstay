import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IListingPlaces, ListingPlace } from '@Contexts/Accounts/Application/Ports/IListingPlaces';

/**
 * Answers Accounts' ListingPlaces port from Listings' read model (ADR 145): where each listing is, for the stamps of a passport.
 * Accounts owns the question; this is the only place Listings' read model is read for it.
 */
export class PlacesOfListings implements IListingPlaces {
  constructor(private readonly listings: IListingQueries) {}

  async placesOf(listingIds: string[]): Promise<Map<string, ListingPlace>> {
    const places = new Map<string, ListingPlace>();
    for (const listingId of new Set(listingIds)) {
      const listing = await this.listings.findView(listingId);
      if (listing) places.set(listingId, { city: listing.city, country: listing.country });
    }
    return places;
  }
}
