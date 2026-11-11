import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IAdministrators } from '@Contexts/Listings/Application/Ports/IAdministrators';

/**
 * Answers whether an account is an administrator from Accounts' read model, which decides it from ADMIN_EMAILS. The Listings
 * context owns the question; Accounts owns the decision, and this is the only place it is read here.
 */
export class AccountsAdministrators implements IAdministrators {
  constructor(private readonly accounts: IAccountQueries) {}

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accounts.isAdministrator(accountId);
  }
}
