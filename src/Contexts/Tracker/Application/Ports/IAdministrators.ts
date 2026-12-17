/**
 * Whether an account is an administrator: Accounts' business, asked in the Tracker's words (ADR 155). An administrator follows any
 * operation and lists them all; the answer comes from an adapter over Accounts' read model, which decides it (ADR 41, ADR 155).
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
