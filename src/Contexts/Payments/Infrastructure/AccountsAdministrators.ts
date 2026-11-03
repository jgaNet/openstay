import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';

/**
 * Answers whether an account is an administrator from Accounts' read model, which decides it from ADMIN_EMAILS. Payments owns the
 * question; Accounts owns the decision, and this is the only place it is read here (docs/adr/0041).
 */
export class AccountsAdministrators implements IAdministrators {
  constructor(private readonly accounts: IAccountQueries) {}

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accounts.isAdministrator(accountId);
  }
}
