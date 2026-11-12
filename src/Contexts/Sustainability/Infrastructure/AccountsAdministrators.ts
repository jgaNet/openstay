import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IAdministrators } from '@Contexts/Sustainability/Application/Ports/IAdministrators';

/** Answers whether an account is an administrator from Accounts' read model, which decides it from ADMIN_EMAILS (ADR 41, ADR 83). */
export class AccountsAdministrators implements IAdministrators {
  constructor(private readonly accounts: IAccountQueries) {}

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accounts.isAdministrator(accountId);
  }
}
