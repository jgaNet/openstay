/**
 * Whether an account is an administrator of OpenStay: the one fact about people Payments needs to reconcile the provider's money.
 * Accounts decides it from ADMIN_EMAILS; another context asks in its own words, through a port it owns, answered by an adapter over
 * this read port (ADR 41). Accounts' wiring exports the adapter that implements it.
 */
export interface IAccountAdministrators {
  /** True when the account with this id has an email listed in ADMIN_EMAILS. An account that is not known is not an administrator. */
  isAdministrator(accountId: string): Promise<boolean>;
}
