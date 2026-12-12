/** What an account may do in an organisation: it owns it, or it is a member of it as a manager or a viewer. */
export type OrganisationPermission = 'owner' | 'manager' | 'viewer';

/**
 * What an account may do in an organisation: the facts Listings needs about one, and Accounts' business. Listings owns the
 * questions, and the answers come from an adapter over Accounts' read model (ADR 26, ADR 27), as `IHosts` does (ADR 3).
 * Each one is read when the command or the query runs, never cached.
 */
export interface ICollaborators {
  /** What the account may do in the organisation, or null when it is in none. */
  permissionIn(accountId: string, organisationId: string): Promise<OrganisationPermission | null>;
  /** The organisations the account is a member of, as a manager or a viewer; its listings are read through them. */
  organisationIdsWhereMember(accountId: string): Promise<string[]>;
  /** The organisations the account owns or manages, the ones it owns first: the pages it may change are theirs (the direct-channel storm). */
  organisationIdsManagedBy(accountId: string): Promise<string[]>;
  /** The organisation's name, which its page shows as its owner's (the direct-channel storm), or null when there is no such organisation. */
  organisationName(organisationId: string): Promise<string | null>;
}
