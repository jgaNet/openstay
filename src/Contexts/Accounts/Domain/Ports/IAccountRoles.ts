import { AccountRole } from '@Contexts/Accounts/Domain/AccountRoles';

/**
 * The roles an account has, as another context asks them. It is a read port of Accounts' own: Accounts answers
 * from its store, and the asking context translates the answer into its own words through a port it owns
 * (ADR 3). Accounts' wiring exports the adapter that implements it.
 */
export interface IAccountRoles {
  /** The roles of the account with this id, or null when no account has it. */
  rolesOf(accountId: string): Promise<AccountRole[] | null>;
}
