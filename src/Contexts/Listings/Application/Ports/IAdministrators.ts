/**
 * Whether an account is an administrator: the one fact reinstating a listing needs about the caller, and Accounts' business.
 * Listings owns the question; the answer comes from an adapter over Accounts' read model, which decides it from ADMIN_EMAILS.
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
