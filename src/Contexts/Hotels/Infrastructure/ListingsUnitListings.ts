import { COUNTRY_CODES } from '@Contexts/Listings/Domain/Listing/Country';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IUnitListings, UnitListing } from '@Contexts/Hotels/Application/Ports/IUnitListings';

/**
 * Answers Hotels' UnitListings from Listings' read model (ADR 109): a unit's listing, its organisation, its status and its cover, the
 * first of its photos; and from Listings' Domain, the countries a listing may be in (its COUNTRY_CODES, the room-type-description
 * storm). Listings keeps every one of these facts, and Hotels keeps no copy of them.
 */
export class ListingsUnitListings implements IUnitListings {
  constructor(private readonly listings: IListingQueries) {}

  async find(listingId: string): Promise<UnitListing | null> {
    const listing = await this.listings.findView(listingId);
    if (!listing) return null;
    return {
      id: listing.id,
      organisationId: listing.organisationId,
      hostId: listing.hostId,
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

  async countries(): Promise<string[]> {
    return [...COUNTRY_CODES];
  }
}
