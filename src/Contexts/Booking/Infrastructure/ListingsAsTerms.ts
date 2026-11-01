import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { IPublishedListings } from '@Contexts/Listings/Domain/Ports/IPublishedListings';

/**
 * ListingTerms answered from Listings' read port: the listings come in the order Listings answers them, which is the
 * order the port states (ADR 4), and are translated into Booking's words here.
 */
export class ListingsAsTerms implements IListingTerms {
  constructor(private listings: IPublishedListings) {}

  async findPublished({ city, guests }: { city: string; guests: number }): Promise<FoundListing[]> {
    const rows = await this.listings.findPublishedInCity(city, guests);
    return rows.map(row => ({
      id: row.id,
      hostId: row.hostId,
      title: row.title,
      city: row.city,
      capacity: row.capacity,
      nightlyPrice: row.nightlyPrice,
      cleaningFee: row.cleaningFee,
      cancellationPolicy: row.cancellationPolicy,
      status: row.status,
    }));
  }
}
