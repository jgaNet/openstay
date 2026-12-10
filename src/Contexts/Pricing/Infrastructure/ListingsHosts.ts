import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { canBeSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { IListingHosts, ListingFacts } from '@Contexts/Pricing/Application/Ports/IListingHosts';

/**
 * Answers Pricing's IListingHosts from Listings' read model (whose listing it is, its nightly price and its state, and whether it
 * is seen) and from Accounts' read model (who owns or manages the organisation it is in). Pricing owns the questions; both contexts
 * keep their own facts, and this is where they are read for Pricing (ADR 45).
 */
export class ListingsHosts implements IListingHosts {
  constructor(
    private readonly listings: IListingQueries,
    private readonly organisations: IOrganisationQueries,
  ) {}

  async findListing(listingId: string, accountId: string | null): Promise<ListingFacts | null> {
    const listing = await this.listings.findView(listingId);
    if (!listing) return null;

    const permission = accountId === null ? null : await this.#permissionIn(listing.organisationId, accountId);
    const memberOfItsOrganisation = listing.status !== ListingStatus.PUBLISHED && permission !== null;
    return {
      hostId: listing.hostId,
      nightlyPrice: listing.nightlyPrice ?? 0,
      free: listing.free,
      currency: listing.currency,
      archived: listing.status === ListingStatus.ARCHIVED,
      managesOrganisation: permission === 'owner' || permission === 'manager',
      visibleToCaller: canBeSeenBy(listing, accountId ?? undefined, memberOfItsOrganisation),
    };
  }

  async #permissionIn(
    organisationId: string | null,
    accountId: string,
  ): Promise<'owner' | 'manager' | 'viewer' | null> {
    if (organisationId === null) return null;

    const organisation = await this.organisations.findRecord(organisationId);
    if (!organisation) return null;
    if (organisation.ownerId === accountId) return 'owner';
    return this.organisations.findPermission(organisationId, accountId);
  }
}
