import { ListingTerms, IListingTerms, SearchPlace } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchFilters } from '@Contexts/Booking/Domain/Search/Search';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

/**
 * Answers Booking's ListingTerms port from Listings' read model (ADR 4). The order and the filters are Listings'
 * query's (ADR 15), and this adapter keeps them: it maps the filters across, maps each listing as it comes, and sorts nothing.
 */
export class ListingsTerms implements IListingTerms {
  constructor(private readonly listings: IListingQueries) {}

  async findPublished(place: SearchPlace, guests: number, filters: SearchFilters): Promise<ListingTerms[]> {
    const listings = await this.listings.findPublished(place, guests, {
      maxNightlyPrice: filters.maxPrice,
      amenities: filters.amenities,
      petsAllowed: filters.pets,
    });
    return listings.map(toTerms);
  }

  async findById(listingId: string): Promise<ListingTerms | null> {
    const listing = await this.listings.findView(listingId);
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
    houseRules: { ...listing.houseRules },
  };
}
