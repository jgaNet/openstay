import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IAdministrators } from '@Contexts/Tracker/Application/Ports/IAdministrators';

/**
 * Answers whether an account is an administrator from Accounts' read model (ADR 41, ADR 155). The Tracker is wired before Accounts,
 * whose bus it records, so the read model is given as a function, read at each question, once the application is wired.
 */
export class AccountsAdministrators implements IAdministrators {
  constructor(private readonly accounts: () => IAccountQueries) {}

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accounts().isAdministrator(accountId);
  }
}
