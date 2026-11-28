import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IHosts } from '@Contexts/Payments/Application/Ports/IHosts';

/**
 * Answers whether an account is a host from Accounts' read model: the account's view carries the host role (ADR 3). Payments
 * owns the question; Accounts owns the roles, and this is the only place they are read here (docs/adr/0031).
 */
export class AccountsHosts implements IHosts {
  constructor(private readonly accounts: IAccountQueries) {}

  async isHost(accountId: string): Promise<boolean> {
    const account = await this.accounts.findView(accountId);
    return account?.roles.includes(AccountRole.HOST) ?? false;
  }
}
