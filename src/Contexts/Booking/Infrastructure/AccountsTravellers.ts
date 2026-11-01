import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';

import { ITravellers } from '@Contexts/Booking/Domain/Quote/Ports/ITravellers';

/**
 * Booking's Travellers port, answered from Accounts' read model (ADR 5): an account is a traveller when
 * its roles say so. The translation from Accounts' words to Booking's is here and nowhere else.
 */
export class AccountsTravellers implements ITravellers {
  constructor(private readonly accounts: IAccountQueries) {}

  async isTraveller(accountId: string): Promise<boolean> {
    const account = await this.accounts.findMyAccount(accountId);
    return account?.roles.includes('traveller') ?? false;
  }
}
