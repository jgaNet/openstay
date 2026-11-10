import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { ListingStatus } from '@Contexts/Listings/Domain/Listing/ListingStatus';
import { IListingHosts, ListingFacts } from '@Contexts/Messaging/Application/Ports/IListingHosts';

/**
 * Answers Messaging's IListingHosts from Listings' read model (whose listing it is, whether it is published, which organisation it
 * is in) and from Accounts' read model (what the account is to that organisation). Messaging owns the questions; both contexts
 * keep their own facts, and this is where they are read for Messaging.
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
    return {
      hostId: listing.hostId,
      published: listing.status === ListingStatus.PUBLISHED,
      managesOrganisation: permission === 'owner' || permission === 'manager',
      viewsOrganisation: permission === 'viewer',
    };
  }

  async findHosts(listingIds: string[]): Promise<Map<string, string>> {
    const hosts = new Map<string, string>();
    for (const id of listingIds) {
      const listing = await this.listings.findView(id);
      if (listing) hosts.set(id, listing.hostId);
    }
    return hosts;
  }

  async findListingsOf(accountId: string): Promise<string[]> {
    const owned = await this.organisations.findRecordsOwnedBy(accountId);
    const member = await this.organisations.findIdsWhereMember(accountId);
    const organisationIds = [...new Set([...owned.map(each => each.id), ...member])];
    const listings = await this.listings.findByHostOrOrganisations(accountId, organisationIds);
    return listings.map(each => each.id);
  }
}
