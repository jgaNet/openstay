import { IAccountAdministrators } from '@Contexts/Accounts/Domain/Account/Ports/IAccountAdministrators';
import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';

/** Answers Payments' Administrators port from Accounts' read model: who is an administrator is Accounts' decision. */
export class AccountsAdministrators implements IAdministrators {
  constructor(private readonly accounts: IAccountAdministrators) {}

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accounts.isAdministrator(accountId);
  }
}
