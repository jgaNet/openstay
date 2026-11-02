/**
 * Whether an account is an administrator of OpenStay: a fact Accounts decides, asked through a port Payments owns. The adapter
 * over Accounts' read model sits in Payments' Infrastructure (docs/adr/0039-reconciliation-and-its-administrators.md).
 */
export interface IAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
