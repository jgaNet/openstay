import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { IActorsOfListings, ListingActor } from '@Contexts/Listings/Domain/Ports/IActorsOfListings';
import { ITermsOfListings } from '@Contexts/Listings/Domain/Ports/ITermsOfListings';

/**
 * The actors of a listing, answered from its terms (its host and its organisation) and from the membership of that organisation
 * (ADR 28, ADR 36): the host is the host, a member is what Accounts says it is, and anyone else holds nothing.
 */
export class ActorsOfListings implements IActorsOfListings {
  constructor(
    private terms: ITermsOfListings,
    private collaborators: ICollaborators,
  ) {}

  async roleOn({ listingId, accountId }: { listingId: string; accountId: string }): Promise<ListingActor | null> {
    const listing = await this.terms.findTerms(listingId);
    if (!listing) return null;
    if (listing.hostId === accountId) return 'host';
    if (listing.organisationId === null) return null;
    return this.collaborators.permissionIn({ accountId, organisationId: listing.organisationId });
  }
}
