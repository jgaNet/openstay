/**
 * The contact details of an account, as another context asks them: the email its owner signed up with. It is a read port of
 * Accounts' own, like IAccountRoles: Accounts answers from its store, and the asking context translates the answer through a port
 * it owns (ADR 10). Accounts' wiring exports the adapter that implements it.
 */
export interface IAccountContacts {
  /** The email of the account with this id, or null when no account has it. */
  emailOf(accountId: string): Promise<string | null>;
}
