import { IListingHosts, ListingHost } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { IListingHostQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingHostQueries';

/** Answers Pricing's ListingHosts port from Listings' read side, in Pricing's own words. */
export class ListingsHosts implements IListingHosts {
  constructor(private readonly hosts: IListingHostQueries) {}

  async hostOf(listingId: string): Promise<ListingHost | undefined> {
    const found = await this.hosts.hostOf(listingId);
    if (!found) return undefined;
    return { hostId: found.hostId, organisationId: found.organisationId ?? undefined, archived: found.archived };
  }
}
