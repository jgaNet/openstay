import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Ports/IOrganisationOwners';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/** Collaborators, answered from Accounts' owner port: an account owns an organisation when Accounts says it does (ADR 27). */
export class AccountsCollaborators implements ICollaborators {
  constructor(private owners: IOrganisationOwners) {}

  async ownsOrganisation({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<boolean> {
    return (await this.owners.ownerOf(organisationId)) === accountId;
  }
}
