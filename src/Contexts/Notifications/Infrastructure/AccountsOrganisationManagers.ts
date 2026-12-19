import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IOrganisationManagers } from '@Contexts/Notifications/Domain/Notice/Ports/IOrganisationManagers';

/** Answers Notifications' IOrganisationManagers from Accounts' read model: the organisation's owner, then its managers (ADR 183). */
export class AccountsOrganisationManagers implements IOrganisationManagers {
  constructor(private readonly organisations: IOrganisationQueries) {}

  async idsOf(organisationId: string): Promise<string[]> {
    const organisation = await this.organisations.findRecord(organisationId);
    if (!organisation) return [];
    const managers = (await this.organisations.findMembers(organisationId))
      .filter(member => member.role === 'manager' && member.accountId !== organisation.ownerId)
      .map(member => member.accountId);
    return [organisation.ownerId, ...managers];
  }
}
