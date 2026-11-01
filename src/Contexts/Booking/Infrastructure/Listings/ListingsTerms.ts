import { IListingTerms, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IPublishedListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IPublishedListingQueries';

/**
 * Answers Booking's ListingTerms port from Listings' read side, translating into Booking's words. It keeps
 * the order the read side gives: it does not sort, and it adds no listing and drops none. The order itself is
 * stated on the port and proved by ListingsTerms.spec.ts and by Listings' SqliteListingQueries.spec.ts.
 */
export class ListingsTerms implements IListingTerms {
  constructor(private readonly listings: IPublishedListingQueries) {}

  async publishedIn(city: string, guests: number): Promise<ListingTerms[]> {
    const listed = await this.listings.publishedIn(city, guests);
    return listed.map(listing => ({
      id: listing.id,
      hostId: listing.hostId,
      title: listing.title,
      city: listing.city,
      capacity: listing.capacity,
      nightlyPrice: listing.nightlyPrice,
      cleaningFee: listing.cleaningFee,
      cancellationPolicy: listing.cancellationPolicy,
      status: listing.status,
    }));
  }
}
