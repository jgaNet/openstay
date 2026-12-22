import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { HostTrader, IHosts } from '@Contexts/Listings/Application/Ports/IHosts';

/**
 * Answers whether an account is a host, and its trader information, from Accounts' read model: the account's view carries the
 * host role (ADR 3), and the trader information is what the host declared (ADR 80). The Listings context owns the questions;
 * Accounts owns the roles and the information, and this is the only place they are read here.
 */
export class AccountsHosts implements IHosts {
  constructor(private readonly accounts: IAccountQueries) {}

  async isHost(accountId: string): Promise<boolean> {
    const account = await this.accounts.findView(accountId);
    return account?.roles.includes(AccountRole.HOST) ?? false;
  }

  async traderOf(hostId: string): Promise<HostTrader | null> {
    return this.accounts.findTraderInformation(hostId);
  }

  async languageOf(hostId: string): Promise<string | null> {
    return this.accounts.findLanguage(hostId);
  }

  async isDemo(hostId: string): Promise<boolean> {
    return this.accounts.isDemo(hostId);
  }

  async isTester(accountId: string): Promise<boolean> {
    return this.accounts.isTester(accountId);
  }
}
