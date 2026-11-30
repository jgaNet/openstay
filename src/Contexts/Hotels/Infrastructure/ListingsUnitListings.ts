import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IUnitListings, UnitListing } from '@Contexts/Hotels/Application/Ports/IUnitListings';

/**
 * Answers Hotels' UnitListings from Listings' read model (ADR 109): a unit's listing, its organisation, its status and its cover, the
 * first of its photos. Listings keeps every one of these facts, and Hotels keeps no copy of them.
 */
export class ListingsUnitListings implements IUnitListings {
  constructor(private readonly listings: IListingQueries) {}

  async find(listingId: string): Promise<UnitListing | null> {
    const listing = await this.listings.findView(listingId);
    if (!listing) return null;
    return {
      id: listing.id,
      organisationId: listing.organisationId,
      status: listing.status,
      coverPhotoUrl: listing.photos[0]?.url ?? null,
    };
  }

  async findMany(listingIds: string[]): Promise<UnitListing[]> {
    const found: UnitListing[] = [];
    for (const listingId of listingIds) {
      const listing = await this.find(listingId);
      if (listing) found.push(listing);
    }
    return found;
  }
}
