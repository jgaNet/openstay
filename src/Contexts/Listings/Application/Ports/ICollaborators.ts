/** What a member of an organisation may do on its listings, in Listings' own words (ADR 28): a manager does what a host does, a viewer reads. */
export type MemberPermission = 'manager' | 'viewer';

/**
 * What Listings asks about the organisations and their accounts: whether an account owns one, to decide a move into it, and what
 * an account may do on the listings of one, as a member, to decide what a command or a read may do. Accounts owns both facts;
 * Listings asks in its own words, through this port, and an adapter answers it from Accounts' ports (ADR 27, ADR 28). Every answer
 * is read when the command or query runs, and never cached.
 */
export interface ICollaborators {
  ownsOrganisation({ accountId, organisationId }: { accountId: string; organisationId: string }): Promise<boolean>;

  /** The permission the account holds as a member of the organisation, or null: a stranger and the owner hold none. */
  permissionIn({
    accountId,
    organisationId,
  }: {
    accountId: string;
    organisationId: string;
  }): Promise<MemberPermission | null>;

  /** The organisations the account is a member of, whatever its permission. */
  organisationsOfMember(accountId: string): Promise<string[]>;
}
