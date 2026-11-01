import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { IHosts } from '@Contexts/Listings/Domain/Listing/Ports/IHosts';

/**
 * Listings' Hosts port, answered from Accounts' read model (ADR 3): an account is a host when its
 * roles say so. The translation from Accounts' words to Listings' is here and nowhere else.
 */
export class AccountsHosts implements IHosts {
  constructor(private readonly accounts: IAccountQueries) {}

  async isHost(accountId: string): Promise<boolean> {
    const account = await this.accounts.findMyAccount(accountId);
    return account?.roles.includes('host') ?? false;
  }
}
