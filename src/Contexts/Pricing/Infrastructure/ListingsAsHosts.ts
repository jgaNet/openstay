import { IListingHosts, ListingRole } from '@Contexts/Pricing/Application/Ports/IListingHosts';
import { IActorsOfListings } from '@Contexts/Listings/Domain/Ports/IActorsOfListings';

/** IListingHosts answered from Listings' read port, in Pricing's words. A listing without an id is nobody's. */
export class ListingsAsHosts implements IListingHosts {
  constructor(private actors: IActorsOfListings) {}

  async roleOn({ listingId, accountId }: { listingId: string; accountId: string }): Promise<ListingRole | null> {
    if (listingId.trim() === '') return null;
    return this.actors.roleOn({ listingId, accountId });
  }
}
