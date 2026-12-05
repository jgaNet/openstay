import { ListingTerms, IListingTerms, SearchPlace } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { SearchFilters } from '@Contexts/Booking/Domain/Search/Search';
import { ListingView } from '@Contexts/Listings/Domain/Listing/ListingReadModels';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';

/**
 * Answers Booking's ListingTerms port from Listings' read model (ADR 4). The order and the filters are Listings' query's (ADR 15),
 * and this adapter keeps them: it maps the filters across, maps each listing as it comes, and sorts nothing. Each point is the one
 * Listings answers anyone (ADR 115); this adapter moves nothing itself.
 */
export class ListingsTerms implements IListingTerms {
  constructor(private readonly listings: IListingQueries) {}

  async findPublished(
    place: SearchPlace,
    guests: number,
    filters: SearchFilters,
    acceptLanguage: string | null = null,
  ): Promise<ListingTerms[]> {
    const listings = await this.listings.findPublished(
      place,
      guests,
      {
        currency: filters.currency,
        maxNightlyPrice: filters.maxPrice,
        amenities: filters.amenities,
        petsAllowed: filters.pets,
      },
      acceptLanguage,
    );
    return listings.map(toTerms);
  }

  /** Listings' host query answers the most recently created first; this adapter keeps the port's order, by id. */
  async findByHost(hostId: string): Promise<ListingTerms[]> {
    const listings = await this.listings.findByHost(hostId);
    return listings.map(toTerms).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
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
    organisationId: listing.organisationId,
    title: listing.title,
    description: listing.description,
    language: listing.language,
    defaultLanguage: listing.defaultLanguage,
    city: listing.city,
    country: listing.country,
    capacity: listing.capacity,
    nightlyPrice: listing.nightlyPrice,
    cleaningFee: listing.cleaningFee,
    currency: listing.currency,
    cancellationPolicy: listing.cancellationPolicy,
    status: listing.status,
    minNights: listing.minNights,
    maxNights: listing.maxNights,
    touristTax: listing.touristTax,
    bookingMode: listing.bookingMode,
    houseRules: { ...listing.houseRules },
    bookingWindow: {
      minNoticeDays: listing.bookingWindow.minNoticeDays,
      maxAdvanceDays: listing.bookingWindow.maxAdvanceDays,
    },
    arrivalDays: {
      checkInDays: [...listing.arrivalDays.checkInDays],
      checkOutDays: [...listing.arrivalDays.checkOutDays],
    },
    verified: listing.verified,
    verifiedAt: listing.verifiedAt,
    photos: listing.photos.map(({ id, url, type, size, addedAt }) => ({ id, url, type, size, addedAt })),
    location: listing.location
      ? {
          latitude: listing.location.latitude,
          longitude: listing.location.longitude,
          withinMetres: listing.location.withinMetres,
        }
      : null,
  };
}
