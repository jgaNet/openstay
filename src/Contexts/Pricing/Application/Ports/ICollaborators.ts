/**
 * What Accounts says about an account and an organisation: whether it manages it, as its owner or as a member with the
 * manager permission. Pricing asks it in its own words, through this port, answered by an adapter over Accounts' read
 * model; it is read when the command runs, never cached (docs/adr/0025-collaborators-and-permissions.md).
 */
export interface ICollaborators {
  managesOrganisation(accountId: string, organisationId: string): Promise<boolean>;
}
