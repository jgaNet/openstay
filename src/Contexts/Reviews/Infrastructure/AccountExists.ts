import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IAccounts } from '@Contexts/Reviews/Application/Ports/IAccounts';

/**
 * Answers Reviews' IAccounts from Accounts' read model: whether an account with the id exists (ADR 61). Reviews owns the question;
 * Accounts keeps the accounts, and this is the only place they are asked here.
 */
export class AccountExists implements IAccounts {
  constructor(private readonly accounts: IAccountQueries) {}

  async exists(accountId: string): Promise<boolean> {
    return (await this.accounts.findView(accountId)) !== null;
  }
}
