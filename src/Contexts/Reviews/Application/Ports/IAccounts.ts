/**
 * Whether an account exists, as Reviews needs it to answer a host's rating for an id no account has (ADR 61). Reviews owns the
 * question; the answer comes from an adapter over Accounts' read model, as Reviews' other answers about accounts do (ADR 60).
 */
export interface IAccounts {
  /** Whether an account with this id exists, whatever its roles and whether it is closed. */
  exists(accountId: string): Promise<boolean>;
}
