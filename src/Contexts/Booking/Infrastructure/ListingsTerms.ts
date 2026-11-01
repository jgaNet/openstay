import { ListingTerms, IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

/**
 * Answers Booking's ListingTerms port from Listings' read model (ADR 4). The order is Listings' query's, and
 * this adapter keeps it: it maps each listing as it comes and sorts nothing.
 */
export class ListingsTerms implements IListingTerms {
  constructor(private readonly listings: IListingQueries) {}

  async findPublishedInCity(city: string, guests: number): Promise<ListingTerms[]> {
    const listings = await this.listings.findPublishedInCity(city, guests);
    return listings.map(listing => ({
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
