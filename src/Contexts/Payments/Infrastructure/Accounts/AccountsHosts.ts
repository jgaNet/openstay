import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRoles';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';

/** Answers Payments' Hosts port from Accounts' read model: an account is a host when its roles include the host role. */
export class AccountsHosts implements IHosts {
  constructor(private readonly accounts: IAccountRoles) {}

  async isHost(accountId: string): Promise<boolean> {
    const roles = await this.accounts.rolesOf(accountId);
    return roles?.includes(AccountRole.HOST) ?? false;
  }
}
