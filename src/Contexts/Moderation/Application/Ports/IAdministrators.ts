/**
 * Whether an account is an administrator: Accounts' business, asked in Moderation's words. The answer comes from an adapter over
 * Accounts' read model.
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
