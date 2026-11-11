/**
 * Whether an account is an administrator: Accounts' business, asked in Backoffice's words (ADR 70). The answer comes from an adapter
 * over Accounts' read model.
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
