import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IHosts } from '@Contexts/Booking/Application/Ports/IHosts';

/**
 * Answers Booking's Hosts port from Accounts' read model: the account's view carries the host role (ADR 24). Booking
 * owns the question; Accounts owns the roles, and this is the only place they are read here.
 */
export class AccountsHosts implements IHosts {
  constructor(private readonly accounts: IAccountQueries) {}

  async isHost(accountId: string): Promise<boolean> {
    const account = await this.accounts.findView(accountId);
    return account?.roles.includes(AccountRole.HOST) ?? false;
  }
}
