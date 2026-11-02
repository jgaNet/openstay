import {
  ListingTerms,
  IListingTerms,
  NightPrice,
  NightSpan,
  SearchPlace,
} from '@Contexts/Booking/Application/Ports/IListingTerms';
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
    return listings.map(listing => toTerms(listing, []));
  }

  /** Listings' host query answers the most recently created first; this adapter keeps the port's order, by id. */
  async findByHost(hostId: string): Promise<ListingTerms[]> {
    const listings = await this.listings.findByHost(hostId);
    return listings.map(listing => toTerms(listing, [])).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async findById(listingId: string, span?: NightSpan): Promise<ListingTerms | null> {
    const listing = await this.listings.findView(listingId);
    if (!listing) return null;
    const prices = span ? await this.listings.findNightlyPrices(listingId, span.from, span.to) : [];
    return toTerms(listing, prices ?? []);
  }
}

function toTerms(listing: ListingView, nightlyPrices: NightPrice[]): ListingTerms {
  return {
    id: listing.id,
    hostId: listing.hostId,
    organisationId: listing.organisationId,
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
    discounts: { weeklyPercent: listing.discounts.weeklyPercent, monthlyPercent: listing.discounts.monthlyPercent },
    bookingWindow: {
      minNoticeDays: listing.bookingWindow.minNoticeDays,
      maxAdvanceDays: listing.bookingWindow.maxAdvanceDays,
    },
    arrivalDays: {
      checkInDays: [...listing.arrivalDays.checkInDays],
      checkOutDays: [...listing.arrivalDays.checkOutDays],
    },
    nightlyPrices: nightlyPrices.map(each => ({ date: each.date, nightlyPrice: each.nightlyPrice })),
  };
}
