/**
 * Whether an account is an administrator: Accounts' business, asked in Sustainability's words (feature 82, ADR 83). The answer comes from an
 * adapter over Accounts' read model, which decides it from ADMIN_EMAILS (ADR 41).
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
