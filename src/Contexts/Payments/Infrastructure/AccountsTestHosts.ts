import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { ITestHosts } from '@Contexts/Payments/Application/Ports/ITestHosts';

/**
 * Answers whether a host is a test account from Accounts' read model, which keeps the mark (ADR 212). Payments owns the question;
 * Accounts owns the mark, and this is the only place it is read here.
 */
export class AccountsTestHosts implements ITestHosts {
  constructor(private readonly accounts: IAccountQueries) {}

  isTester(accountId: string): Promise<boolean> {
    return this.accounts.isTester(accountId);
  }
}
