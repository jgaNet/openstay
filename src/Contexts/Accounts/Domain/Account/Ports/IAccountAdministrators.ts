/**
 * What another context reads of who administers OpenStay: a read-model port, answered from committed rows and the configuration
 * Accounts decides from (docs/adr/0039-reconciliation-and-its-administrators.md). An unknown account is not an administrator.
 */
export interface IAccountAdministrators {
  isAdministrator(accountId: string): Promise<boolean>;
}
