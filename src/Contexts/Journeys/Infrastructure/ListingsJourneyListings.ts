import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IJourneyListings } from '@Contexts/Journeys/Application/Ports/IJourneyListings';
import { JourneyListing } from '@Contexts/Journeys/Domain/Journey/ReadModels';

/**
 * Answers Journeys' `IJourneyListings` from Listings' read model: a published listing, its title in its own language, its city, its
 * capacity and whether it books at once. Journeys owns the question; this adapter is the one place it reads Listings (ADR 195).
 */
export class ListingsJourneyListings implements IJourneyListings {
  constructor(private readonly listings: IListingQueries) {}

  async findListing(listingId: string): Promise<JourneyListing | null> {
    const listing = await this.listings.findView(listingId);
    if (!listing || listing.status !== ListingStatus.PUBLISHED) return null;
    return {
      id: listing.id,
      title: listing.title,
      city: listing.city,
      capacity: listing.capacity,
      instantBooking: listing.bookingMode === 'instant',
    };
  }
}
