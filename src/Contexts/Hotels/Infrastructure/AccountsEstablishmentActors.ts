import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { OrganisationStanding } from '@Contexts/Hotels/Domain/Establishment/Establishment';

/**
 * Answers Hotels' EstablishmentActors from Accounts' read models (ADR 26, ADR 80): the owner of an organisation has every permission,
 * a member the one it was given; an organisation may have an establishment when its owner declared its trader information. Accounts
 * owns the organisations and the information; this is the only place Hotels reads them.
 */
export class AccountsEstablishmentActors implements IEstablishmentActors {
  constructor(
    private readonly organisations: IOrganisationQueries,
    private readonly accounts: IAccountQueries,
  ) {}

  async organisation(organisationId: string): Promise<OrganisationStanding | null> {
    const organisation = await this.organisations.findRecord(organisationId);
    if (!organisation) return null;
    const trader = await this.accounts.findTraderInformation(organisation.ownerId);
    return { id: organisation.id, ownerId: organisation.ownerId, traderDeclared: trader !== null };
  }

  async permissionIn(accountId: string, organisationId: string): Promise<Permission | null> {
    const organisation = await this.organisations.findRecord(organisationId);
    if (!organisation) return null;
    if (organisation.ownerId === accountId) return 'owner';
    return this.organisations.findPermission(organisationId, accountId);
  }

  async organisationIdsOf(accountId: string): Promise<string[]> {
    const owned = (await this.organisations.findRecordsOwnedBy(accountId)).map(organisation => organisation.id);
    const member = await this.organisations.findIdsWhereMember(accountId);
    return [...new Set([...owned, ...member])];
  }
}
