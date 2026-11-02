/** What an account may do in an organisation: it owns it, or it is a member of it as a manager or a viewer. */
export type OrganisationPermission = 'owner' | 'manager' | 'viewer';

/**
 * What an account may do in an organisation: the one fact Booking needs about one, and Accounts' business. Booking owns the
 * question, and the answer comes from an adapter over Accounts' read model (ADR 27), as `hosts` does (ADR 24). It is read
 * when the command or the query runs, never cached.
 */
export interface ICollaborators {
  /** What the account may do in the organisation, or null when it is in none. */
  permissionIn(accountId: string, organisationId: string): Promise<OrganisationPermission | null>;
}
