import { IOrganisationMemberships } from '@Contexts/Accounts/Domain/Ports/IOrganisationMemberships';
import { ICollaborators } from '@Contexts/Booking/Application/Ports/ICollaborators';

/** Collaborators, answered from Accounts' membership port: an account holds the permission Accounts gives it as a member (ADR 28). */
export class AccountsCollaborators implements ICollaborators {
  constructor(private memberships: IOrganisationMemberships) {}

  async permissionIn({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<'manager' | 'viewer' | null> {
    return this.memberships.permissionOf({ accountId, organisationId });
  }
}
