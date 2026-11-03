/**
 * Whether an account is an administrator: the one fact reconciliation needs about the people around it, and Accounts' business
 * (ADR 41). Payments owns the question; the answer comes from an adapter over Accounts' read model.
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
