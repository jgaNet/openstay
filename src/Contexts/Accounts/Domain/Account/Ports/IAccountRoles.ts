/**
 * What another context reads of an account's roles: a read-model port, answered from committed rows.
 * The asking context owns its own port and adapts this one (docs/adr/0002-one-database-for-the-application.md).
 */
export interface IAccountRoles {
  /** The roles of the account with this id, or undefined when there is none. */
  rolesOf(accountId: string): Promise<string[] | undefined>;
}
