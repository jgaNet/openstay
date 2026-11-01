import { IOrganisationMemberships } from '@Contexts/Accounts/Domain/Ports/IOrganisationMemberships';
import { IOrganisationOwners } from '@Contexts/Accounts/Domain/Ports/IOrganisationOwners';
import { ICollaborators } from '@Contexts/Listings/Application/Ports/ICollaborators';

/**
 * Collaborators, answered from Accounts' ports: an account owns an organisation when Accounts says so (ADR 27), and holds the
 * permission Accounts gives it as a member (ADR 28).
 */
export class AccountsCollaborators implements ICollaborators {
  constructor(
    private owners: IOrganisationOwners,
    private memberships: IOrganisationMemberships,
  ) {}

  async ownsOrganisation({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<boolean> {
    return (await this.owners.ownerOf(organisationId)) === accountId;
  }

  async permissionIn({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<'manager' | 'viewer' | null> {
    return this.memberships.permissionOf({ accountId, organisationId });
  }

  async organisationsOfMember(accountId: string): Promise<string[]> {
    return this.memberships.organisationsOfMember(accountId);
  }
}
