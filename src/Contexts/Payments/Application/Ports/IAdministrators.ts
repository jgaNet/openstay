/**
 * Whether an account is an administrator: the one fact about people Payments needs to reconcile the provider's money. Accounts decides it
 * from ADMIN_EMAILS; Payments asks in its own words, through this port, answered by an adapter over Accounts' read port (ADR 41).
 * Read when the query runs, and never cached.
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
