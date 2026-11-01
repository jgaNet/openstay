/** What an account may do on an organisation's listings as a member: manager or viewer. */
export type OrganisationAccess = 'manager' | 'viewer';

/**
 * What Accounts says about an organisation's members, in Booking's words: the access an account holds in an organisation,
 * and the organisations it belongs to. Booking asks it through this port, answered by an adapter over Accounts' read model;
 * the rules are read when a command or a query runs, never cached (docs/adr/0025-collaborators-and-permissions.md).
 */
export interface ICollaborators {
  /** The access the account holds in the organisation, or undefined when it is not a member (the owner is not one). */
  accessIn(accountId: string, organisationId: string): Promise<OrganisationAccess | undefined>;
  /** The organisations the account is a member of, whatever its access, by organisation id. */
  organisationsOf(accountId: string): Promise<string[]>;
}
