/**
 * Whether an account is an administrator: Accounts' business, asked in Regulations' words (ADR 81). The answer comes from an adapter over
 * Accounts' read model, which decides it from ADMIN_EMAILS (ADR 41).
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
