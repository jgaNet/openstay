import { IListingTerms, ListingFilters, ListingTerms } from '@Contexts/Booking/Application/Ports/IListingTerms';
import { NightPrice } from '@Contexts/Booking/Domain/Quote/Quote';
import {
  IPublishedListingQueries,
  PublishedListing,
} from '@Contexts/Listings/Domain/Listing/Ports/IPublishedListingQueries';
import { IListingTermsQueries, ListingTermsRecord } from '@Contexts/Listings/Domain/Listing/Ports/IListingTermsQueries';

/**
 * Answers Booking's ListingTerms port from Listings' read side, translating into Booking's words. It keeps
 * the order the read side gives: it does not sort, and it adds no listing and drops none. The order itself is
 * stated on the port and proved by ListingsTerms.spec.ts and by Listings' SqliteListingQueries.spec.ts.
 */
export class ListingsTerms implements IListingTerms {
  constructor(
    private readonly published: IPublishedListingQueries,
    private readonly terms: IListingTermsQueries,
  ) {}

  async publishedIn(city: string | undefined, guests: number, filters: ListingFilters): Promise<ListingTerms[]> {
    const listed = await this.published.publishedIn(city, guests, {
      ...filters,
      amenities: [...filters.amenities],
      area: filters.area ? { ...filters.area } : undefined,
    });
    return listed.map(toTerms);
  }

  async visibleTo(listingId: string, callerId: string | undefined): Promise<ListingTerms | undefined> {
    const found = await this.terms.visibleTerms(listingId, callerId);
    return found ? toTerms(found) : undefined;
  }

  async hostedBy(hostId: string): Promise<ListingTerms[]> {
    return (await this.terms.hostedBy(hostId)).map(toTerms);
  }

  async visibleNightlyPrices(
    listingId: string,
    callerId: string | undefined,
    from: string,
    to: string,
  ): Promise<NightPrice[] | undefined> {
    const prices = await this.terms.visibleNightlyPrices(listingId, callerId, { from, to });
    return prices?.map(price => ({ night: price.date, nightlyPrice: price.nightlyPrice }));
  }
}

function toTerms(listing: PublishedListing | ListingTermsRecord): ListingTerms {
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
    houseRules: { ...listing.houseRules },
    bookingMode: listing.bookingMode,
    discounts: { ...listing.discounts },
    bookingWindow: { ...listing.bookingWindow },
    arrivalDays: {
      checkInDays: [...listing.arrivalDays.checkInDays],
      checkOutDays: [...listing.arrivalDays.checkOutDays],
    },
  };
}
