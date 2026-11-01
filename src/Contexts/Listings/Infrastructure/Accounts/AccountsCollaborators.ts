import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationOwners';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * Answers Listings' Collaborators port from Accounts' read model: an account owns an organisation when it is the
 * organisation's owner. The translation is here, in Listings' own words, so no Accounts handler is reached.
 */
export class AccountsCollaborators implements ICollaborators {
  constructor(private readonly owners: IOrganisationOwners) {}

  async ownsOrganisation(accountId: string, organisationId: string): Promise<boolean> {
    return (await this.owners.ownerOf(organisationId)) === accountId;
  }
}
