import { canBeSeenBy } from '@Contexts/Listings/Domain/Listing/ListingVisibility';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IListingHosts, ListingFacts } from '@Contexts/Moderation/Application/Ports/IListingHosts';

/**
 * Answers Moderation's IListingHosts from Listings' read model (whose listing it is, whether it is published, which organisation it is
 * in) and from Accounts' read model (whether the account is a member of that organisation). Moderation owns the questions; both
 * contexts keep their own facts, and this is where they are read for Moderation (ADR 65).
 */
export class ListingsHosts implements IListingHosts {
  constructor(
    private readonly listings: IListingQueries,
    private readonly organisations: IOrganisationQueries,
  ) {}

  async findListing(listingId: string, accountId: string): Promise<ListingFacts | null> {
    const listing = await this.listings.findView(listingId);
    if (!listing) return null;

    let permission: 'owner' | 'manager' | 'viewer' | null = null;
    if (listing.organisationId !== null) {
      const organisation = await this.organisations.findRecord(listing.organisationId);
      if (organisation) {
        permission =
          organisation.ownerId === accountId
            ? 'owner'
            : await this.organisations.findPermission(listing.organisationId, accountId);
      }
    }
    const memberOfItsOrganisation = permission !== null;
    return {
      hostId: listing.hostId,
      visibleToCaller: canBeSeenBy(listing, accountId, memberOfItsOrganisation),
      memberOfItsOrganisation,
    };
  }
}
