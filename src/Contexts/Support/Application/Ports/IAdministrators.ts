/**
 * Whether an account is an administrator: Accounts' business, asked in Support's words. The answer comes from an adapter over
 * Accounts' read model (ADR 74, ADR 58).
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
