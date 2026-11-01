import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/Permission';

/**
 * Who is a member of an organisation, and with which permission: a read-model port, answered from committed rows. Listings
 * and Booking ask it through their own Collaborators ports (docs/adr/0025-collaborators-and-permissions.md).
 */
export interface IOrganisationMembers {
  /** The permission the account holds in the organisation, or undefined when it is not a member (the owner is not one). */
  permissionOf(organisationId: string, accountId: string): Promise<OrganisationPermission | undefined>;
  /** The organisations the account is a member of, with its permission in each, by organisation id. */
  membershipsOf(accountId: string): Promise<{ organisationId: string; permission: OrganisationPermission }[]>;
}
