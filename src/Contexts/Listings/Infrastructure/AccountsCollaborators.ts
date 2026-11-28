import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { ICollaborators, OrganisationPermission } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * Answers what an account may do in an organisation from Accounts' read model: the owner of the organisation has every
 * permission, and a member has the permission it was given (ADR 26, ADR 27). Accounts owns the organisation; this is the
 * only place it is read here.
 */
export class AccountsCollaborators implements ICollaborators {
  constructor(private readonly organisations: IOrganisationQueries) {}

  async permissionIn(accountId: string, organisationId: string): Promise<OrganisationPermission | null> {
    const organisation = await this.organisations.findRecord(organisationId);
    if (!organisation) return null;
    if (organisation.ownerId === accountId) return 'owner';
    return this.organisations.findPermission(organisationId, accountId);
  }

  organisationIdsWhereMember(accountId: string): Promise<string[]> {
    return this.organisations.findIdsWhereMember(accountId);
  }
}
