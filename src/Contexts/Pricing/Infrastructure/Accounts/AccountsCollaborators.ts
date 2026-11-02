import { IOrganisationMembers } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationMembers';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationOwners';
import { ICollaborators } from '@Contexts/Pricing/Application/Ports/ICollaborators';

/**
 * Answers Pricing's Collaborators port from Accounts' read model: an account manages an organisation when it is its owner,
 * or a member with the manager permission. The translation is here, in Pricing's words; no Accounts handler is reached.
 */
export class AccountsCollaborators implements ICollaborators {
  constructor(
    private readonly owners: IOrganisationOwners,
    private readonly members: IOrganisationMembers,
  ) {}

  async managesOrganisation(accountId: string, organisationId: string): Promise<boolean> {
    if ((await this.owners.ownerOf(organisationId)) === accountId) return true;
    return (await this.members.permissionOf(organisationId, accountId)) === 'manager';
  }
}
