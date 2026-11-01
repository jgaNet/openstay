/** What a member of an organisation may do on its listings, in Booking's own words (ADR 28): a manager decides as a host does, a viewer reads. */
export type MemberPermission = 'manager' | 'viewer';

/**
 * What Booking asks about the members of an organisation: the permission an account holds as a member of the organisation a
 * listing is in, to decide what a booking's decision, its cancellation, its calendar or its read may do. Accounts owns the
 * membership; Booking asks in its own words, through this port, and an adapter answers it from Accounts' membership port
 * (ADR 28). The answer is read when the command or query runs, and never cached.
 */
export interface ICollaborators {
  /** The permission the account holds as a member of the organisation, or null: a stranger, and the owner, hold none. */
  permissionIn({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<MemberPermission | null>;
}
