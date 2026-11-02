import { IListingTermsQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingTermsQueries';
import { IListingActors, ListingStanding } from '@Contexts/Payments/Application/Ports/IListingActors';

/**
 * An account's organisations, with its permission in each: the read Accounts answers. It is declared here in the words this
 * adapter needs, so that the adapter imports nothing of Accounts; the wiring passes Accounts' own read model, which has this shape.
 */
export interface MembershipsOf {
  membershipsOf(accountId: string): Promise<{ organisationId: string; permission: string }[]>;
}

/**
 * Answers Payments' ListingActors port from Listings' read side: the listing's host, and the caller's standing in the organisation
 * the listing belongs to. A listing the caller does not see has no standing, as for an id never used. The memberships are read
 * when the question is asked, so a removed member loses the standing at once.
 */
export class ListingsActors implements IListingActors {
  constructor(
    private readonly listings: IListingTermsQueries,
    private readonly memberships: MembershipsOf,
  ) {}

  async standingOn(listingId: string, accountId: string): Promise<ListingStanding | undefined> {
    const memberships = await this.memberships.membershipsOf(accountId);
    const listing = await this.listings.visibleTerms(listingId, {
      id: accountId,
      memberOf: memberships.map(membership => membership.organisationId),
    });
    if (!listing) return undefined;
    if (listing.hostId === accountId) return 'host';

    const membership = memberships.find(each => each.organisationId === listing.organisationId);
    if (!membership) return undefined;
    return membership.permission === 'manager' ? 'manager' : 'viewer';
  }

  async cityOf(listingId: string, hostId: string): Promise<string | undefined> {
    const listing = await this.listings.visibleTerms(listingId, { id: hostId, memberOf: [] });
    return listing?.city;
  }
}
