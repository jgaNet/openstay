import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IListingHosts, ListingFacts } from '@Contexts/Reviews/Application/Ports/IListingHosts';

/**
 * Answers Reviews' IListingHosts from Listings' read model (whose listing it is, which organisation it is in) and Accounts' read model
 * (what the account is to that organisation). Reviews owns the question; both contexts keep their own facts, and this is where they are
 * read for Reviews (ADR 60), as Messaging and Pricing read them.
 */
export class ListingsHosts implements IListingHosts {
  constructor(
    private readonly listings: IListingQueries,
    private readonly organisations: IOrganisationQueries,
  ) {}

  async findListing(listingId: string, accountId: string): Promise<ListingFacts | null> {
    const listing = await this.listings.findView(listingId);
    if (!listing) return null;

    let managesOrganisation = false;
    if (listing.organisationId !== null) {
      const organisation = await this.organisations.findRecord(listing.organisationId);
      if (organisation) {
        managesOrganisation =
          organisation.ownerId === accountId ||
          (await this.organisations.findPermission(listing.organisationId, accountId)) === 'manager';
      }
    }
    return { hostId: listing.hostId, managesOrganisation };
  }

  async listingIdsOf(hostId: string): Promise<string[]> {
    const listings = await this.listings.findByHost(hostId);
    return listings.map(listing => listing.id);
  }
}
