import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Distribution/Domain/Actor';

/**
 * Answers Distribution's EstablishmentActors from Accounts' read model (ADR 151), as Hotels' adapter does: the owner of an organisation
 * has every permission, a member the one it was given. This is the only place Distribution reads Accounts.
 */
export class AccountsEstablishmentActors implements IEstablishmentActors {
  constructor(private readonly organisations: IOrganisationQueries) {}

  async permissionIn(accountId: string, organisationId: string): Promise<Permission | null> {
    const organisation = await this.organisations.findRecord(organisationId);
    if (!organisation) return null;
    if (organisation.ownerId === accountId) return 'owner';
    return this.organisations.findPermission(organisationId, accountId);
  }
}
