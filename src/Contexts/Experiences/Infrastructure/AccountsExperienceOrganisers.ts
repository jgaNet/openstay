import { Clock } from '@SharedKernel/Application/Clock';

import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IOrganisationQueries } from '@Contexts/Accounts/Domain/Organisation/Ports/IOrganisationQueries';
import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { TermsStanding } from '@Contexts/Experiences/Domain/Experience/AcceptedTerms';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';

/**
 * Answers Experiences' ExperienceOrganisers from Accounts' read models (ADR 26, ADR 96, ADR 167): the owner of an organisation has
 * every permission, a member the one it was given; the terms in force now, on the one clock, and the version an account accepted, as
 * Accounts keeps them — a version to come accepted in advance stands for the one in force until then (terms, article 4.2), so it is
 * answered as that one, as Listings does; whether an account is an administrator, as Accounts decides it (ADR 155).
 * Accounts owns the organisations and the terms; this is the only place Experiences reads them.
 */
export class AccountsExperienceOrganisers implements IExperienceOrganisers {
  constructor(
    private readonly organisations: IOrganisationQueries,
    private readonly accounts: IAccountQueries,
    private readonly clock: Clock,
  ) {}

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

  async termsOf(accountId: string): Promise<TermsStanding> {
    const { current, accepted, coversCurrent } = await this.accounts.findTermsAcceptance(accountId, this.clock());
    return { current, accepted: coversCurrent ? current : accepted };
  }

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accounts.isAdministrator(accountId);
  }
}
