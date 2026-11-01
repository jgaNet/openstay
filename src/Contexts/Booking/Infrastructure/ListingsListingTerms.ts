import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

import { IListingTerms, ListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';

/**
 * Booking's ListingTerms port, answered from Listings' read model (ADR 4). The order is the one the
 * read model states, which is the port's; the translation from Listings' words to Booking's is here
 * and nowhere else.
 */
export class ListingsListingTerms implements IListingTerms {
  constructor(private readonly listings: IListingQueries) {}

  async publishedIn(city: string, guests: number): Promise<ListingTerms[]> {
    const found = await this.listings.findPublishedIn(city, guests);
    return found.map(listing => ({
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
