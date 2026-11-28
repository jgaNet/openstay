import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IListingQueries } from '@Contexts/Listings/Domain/Listing/Ports/IListingQueries';
import { IListingActors } from '@Contexts/Payments/Application/Ports/IListingActors';

/**
 * Answers who acts on a listing from Listings' read model (its host, and the organisation it is in) and from Accounts' read
 * model (who owns or manages that organisation, who is a member of it). Payments owns the questions; both contexts own their
 * facts, and this is the only place they are read here (ADR 36).
 */
export class ListingsActors implements IListingActors {
  constructor(
    private readonly listings: IListingQueries,
    private readonly organisations: IOrganisationQueries,
  ) {}

  async managesListing(listingId: string, accountId: string): Promise<boolean> {
    const listing = await this.listings.findView(listingId);
    if (!listing) return false;
    if (listing.hostId === accountId) return true;

    const permission = await this.#permissionIn(listing.organisationId, accountId);
    return permission === 'owner' || permission === 'manager';
  }

  async seesListing(listingId: string, accountId: string): Promise<boolean> {
    const listing = await this.listings.findView(listingId);
    if (!listing) return false;
    if (listing.hostId === accountId) return true;

    return (await this.#permissionIn(listing.organisationId, accountId)) !== null;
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
