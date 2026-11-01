import { OrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/OrganisationPermission';

/**
 * What a member may do on an organisation's listings, as other contexts ask it (ADR 28): the permission an account holds as a
 * member of an organisation, and the organisations an account is a member of. An owner holds no membership here; ownership is
 * IOrganisationOwners' fact. The asking context translates the answer through a port it owns (Collaborators).
 */
export interface IOrganisationMemberships {
  /** The permission the account holds as a member, or null: a stranger, the owner and an unknown organisation hold none. */
  permissionOf({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<OrganisationPermission | null>;

  /** The ids of the organisations the account is a member of, whatever its permission, in the order it was brought in. */
  organisationsOfMember(accountId: string): Promise<string[]>;
}
