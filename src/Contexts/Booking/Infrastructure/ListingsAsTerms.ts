import { IListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { FoundListing } from '@Contexts/Booking/Application/ReadModel/FoundListing';
import { ListingTerms } from '@Contexts/Booking/Application/ReadModel/ListingTerms';
import { IPublishedListings } from '@Contexts/Listings/Domain/Ports/IPublishedListings';
import { ITermsOfListings } from '@Contexts/Listings/Domain/Ports/ITermsOfListings';

/**
 * ListingTerms answered from Listings' read ports: the listings come in the order Listings answers them, which is the
 * order the port states (ADR 4), and are translated into Booking's words here.
 */
export class ListingsAsTerms implements IListingTerms {
  constructor(
    private listings: IPublishedListings,
    private termsOf: ITermsOfListings,
  ) {}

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
      minNights: row.minNights,
      maxNights: row.maxNights,
    }));
  }

  async findListing(id: string): Promise<ListingTerms | null> {
    const row = await this.termsOf.findTerms(id);
    if (!row) return null;
    return {
      id: row.id,
      hostId: row.hostId,
      status: row.status,
      capacity: row.capacity,
      nightlyPrice: row.nightlyPrice,
      cleaningFee: row.cleaningFee,
      cancellationPolicy: row.cancellationPolicy,
      touristTax: row.touristTax,
      minNights: row.minNights,
      maxNights: row.maxNights,
      houseRules: { ...row.houseRules },
      bookingMode: row.bookingMode,
    };
  }
}
