import { IAccountAdministrators } from '@Contexts/Accounts/Domain/Ports/IAccountAdministrators';
import { IAdministrators } from '@Contexts/Payments/Application/Ports/IAdministrators';

/** Administrators, answered from Accounts' read port: an account is an administrator when its email is in ADMIN_EMAILS (ADR 41). */
export class AccountsAdministrators implements IAdministrators {
  constructor(private accountAdministrators: IAccountAdministrators) {}

  isAdministrator(accountId: string): Promise<boolean> {
    return this.accountAdministrators.isAdministrator(accountId);
  }
}
