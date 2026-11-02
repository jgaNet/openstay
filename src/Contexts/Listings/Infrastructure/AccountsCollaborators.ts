import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * Answers whether an account owns an organisation from Accounts' read model: the organisation's owner is that account
 * (ADR 26). Accounts owns the organisation; this is the only place it is read here.
 */
export class AccountsCollaborators implements ICollaborators {
  constructor(private readonly organisations: IOrganisationQueries) {}

  async ownsOrganisation(accountId: string, organisationId: string): Promise<boolean> {
    const organisation = await this.organisations.findRecord(organisationId);
    return organisation?.ownerId === accountId;
  }
}
