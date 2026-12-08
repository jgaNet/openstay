/**
 * What Messaging asks Accounts about the accounts a team conversation is with (ADR 132), in its own words: who is an administrator,
 * which accounts are open, everyone an administrator writes to, and the email the administrators read an account by.
 */
export interface IAccountDirectory {
  isAdministrator(accountId: string): Promise<boolean>;
  /** Every open account that is no demonstration account. */
  everyone(): Promise<string[]>;
  /** Of the ids given, those of open accounts. */
  openAmong(accountIds: string[]): Promise<string[]>;
  /** The email of each open account among the ids given, by id. */
  emailsOf(accountIds: string[]): Promise<Map<string, string>>;
}
