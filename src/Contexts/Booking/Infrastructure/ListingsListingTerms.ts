import { IListingQueries, ListingView } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

import { IListingTerms, ListingTerms } from '@Contexts/Booking/Domain/Search/Ports/IListingTerms';

/**
 * Booking's ListingTerms port, answered from Listings' read model (ADR 4). The order is the one the
 * read model states, which is the port's; the translation from Listings' words to Booking's is here
 * and nowhere else.
 */
export class ListingsListingTerms implements IListingTerms {
  constructor(private readonly listings: IListingQueries) {}

  async publishedIn(city: string, guests: number): Promise<ListingTerms[]> {
    return (await this.listings.findPublishedIn(city, guests)).map(toTerms);
  }

  async of(listingId: string): Promise<ListingTerms | null> {
    const listing = await this.listings.findListing(listingId);
    return listing ? toTerms(listing) : null;
  }
}

function toTerms(listing: ListingView): ListingTerms {
  return {
    id: listing.id,
    hostId: listing.hostId,
    title: listing.title,
    city: listing.city,
    capacity: listing.capacity,
    nightlyPrice: listing.nightlyPrice,
    cleaningFee: listing.cleaningFee,
    cancellationPolicy: listing.cancellationPolicy,
    status: listing.status,
    minNights: listing.minNights,
    maxNights: listing.maxNights,
    touristTax: listing.touristTax,
    bookingMode: listing.bookingMode,
  };
}
