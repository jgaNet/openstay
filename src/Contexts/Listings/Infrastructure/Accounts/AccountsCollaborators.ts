import { IOrganisationMembers } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationMembers';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationOwners';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';
import { OrganisationAccess } from '@Contexts/Listings/Domain/Listing/ListingVisibility';

/**
 * Answers Listings' Collaborators port from Accounts' read model: an account owns an organisation when it is the owner;
 * it has access to one when it is a member with a permission. The translation is here, in Listings' own words, so no
 * Accounts handler is reached.
 */
export class AccountsCollaborators implements ICollaborators {
  constructor(
    private readonly owners: IOrganisationOwners,
    private readonly members: IOrganisationMembers,
  ) {}

  async ownsOrganisation(accountId: string, organisationId: string): Promise<boolean> {
    return (await this.owners.ownerOf(organisationId)) === accountId;
  }

  async accessIn(accountId: string, organisationId: string): Promise<OrganisationAccess | undefined> {
    return this.members.permissionOf(organisationId, accountId);
  }

  async organisationsOf(accountId: string): Promise<string[]> {
    return (await this.members.membershipsOf(accountId)).map(membership => membership.organisationId);
  }
}
