import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IAdministrators } from '@Contexts/Notifications/Domain/Notice/Ports/IAdministrators';

/** Answers Notifications' IAdministrators from Accounts' read model, which decides who the administrators are (ADR 41, ADR 153). */
export class AccountsAdministrators implements IAdministrators {
  constructor(private readonly accounts: IAccountQueries) {}

  ids(): Promise<string[]> {
    return this.accounts.findAdministratorIds();
  }
}
