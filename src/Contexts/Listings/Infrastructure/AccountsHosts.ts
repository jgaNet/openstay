import { AccountRole } from '@Contexts/Accounts/Domain/AccountRoles';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Ports/IAccountRoles';
import { IHosts } from '@Contexts/Listings/Application/Ports/IHosts';

/** Hosts, answered from Accounts' roles: an account is a host when it has the host role (ADR 3). */
export class AccountsHosts implements IHosts {
  constructor(private accountRoles: IAccountRoles) {}

  async isHost(accountId: string): Promise<boolean> {
    const roles = await this.accountRoles.rolesOf(accountId);
    return roles?.includes(AccountRole.HOST) ?? false;
  }
}
