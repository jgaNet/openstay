import { IOrganisationMembers } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationMembers';
import { ICollaborators, OrganisationAccess } from '@Contexts/Booking/Application/Ports/ICollaborators';

/**
 * Answers Booking's Collaborators port from Accounts' read model: an account has access to an organisation when it is a
 * member with a permission. The translation is here, in Booking's words, so no Accounts handler is reached.
 */
export class AccountsCollaborators implements ICollaborators {
  constructor(private readonly members: IOrganisationMembers) {}

  async accessIn(accountId: string, organisationId: string): Promise<OrganisationAccess | undefined> {
    return this.members.permissionOf(organisationId, accountId);
  }

  async organisationsOf(accountId: string): Promise<string[]> {
    return (await this.members.membershipsOf(accountId)).map(membership => membership.organisationId);
  }
}
