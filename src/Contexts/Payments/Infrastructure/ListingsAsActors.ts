import { IListingActors, ListingRole } from '@Contexts/Payments/Application/Ports/IListingActors';
import { IActorsOfListings } from '@Contexts/Listings/Domain/Ports/IActorsOfListings';

/** IListingActors answered from Listings' read port, in Payments' words (ADR 36). A listing without an id is nobody's. */
export class ListingsAsActors implements IListingActors {
  constructor(private actors: IActorsOfListings) {}

  async roleOn({ listingId, accountId }: { listingId: string; accountId: string }): Promise<ListingRole | null> {
    if (listingId.trim() === '') return null;
    return this.actors.roleOn({ listingId, accountId });
  }
}
