import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IBeneficiaries } from '@Contexts/Activations/Application/Ports/IBeneficiaries';
import { Beneficiary } from '@Contexts/Activations/Domain/FeatureActivation/Beneficiary';

/**
 * Answers Activations' Beneficiaries from Accounts' read models (the feature-reservations storm): whether an organisation or an
 * account exists, and what an account benefits as — itself, the organisations it owns, and those it is a manager of.
 */
export class AccountsBeneficiaries implements IBeneficiaries {
  constructor(
    private readonly accounts: IAccountQueries,
    private readonly organisations: IOrganisationQueries,
  ) {}

  async exists(beneficiary: Beneficiary): Promise<boolean> {
    if (beneficiary.kind === 'organisation') return (await this.organisations.findRecord(beneficiary.id)) !== null;
    return (await this.accounts.findView(beneficiary.id)) !== null;
  }

  async of(accountId: string): Promise<Beneficiary[]> {
    const owned = (await this.organisations.findRecordsOwnedBy(accountId)).map(each => each.id);
    const managed: string[] = [];
    for (const organisationId of await this.organisations.findIdsWhereMember(accountId)) {
      if ((await this.organisations.findPermission(organisationId, accountId)) === 'manager')
        managed.push(organisationId);
    }
    const organisations = [...new Set([...owned, ...managed])];
    return [{ kind: 'account', id: accountId }, ...organisations.map(id => ({ kind: 'organisation' as const, id }))];
  }
}
