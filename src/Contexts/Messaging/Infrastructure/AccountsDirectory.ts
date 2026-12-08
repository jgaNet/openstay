import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IAccountDirectory } from '@Contexts/Messaging/Application/Ports/IAccountDirectory';

/**
 * Answers Messaging's IAccountDirectory from Accounts' read model (ADR 133): who is an administrator (decided from ADMIN_EMAILS),
 * which accounts are open, everyone that is no demonstration account, and their emails. Messaging owns the questions.
 */
export class AccountsDirectory implements IAccountDirectory {
  constructor(private readonly accounts: IAccountQueries) {}

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accounts.isAdministrator(accountId);
  }

  everyone(): Promise<string[]> {
    return this.accounts.findOpenAccountIds();
  }

  openAmong(accountIds: string[]): Promise<string[]> {
    return this.accounts.findOpenAmong(accountIds);
  }

  emailsOf(accountIds: string[]): Promise<Map<string, string>> {
    return this.accounts.findEmails(accountIds);
  }
}
