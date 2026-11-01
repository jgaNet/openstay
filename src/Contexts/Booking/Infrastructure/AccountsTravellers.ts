import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';

/**
 * Answers Booking's Travellers port from Accounts' read model: the account's view carries the traveller role (ADR 6).
 * Booking owns the question; Accounts owns the roles, and this is the only place they are read here.
 */
export class AccountsTravellers implements ITravellers {
  constructor(private readonly accounts: IAccountQueries) {}

  async isTraveller(accountId: string): Promise<boolean> {
    const account = await this.accounts.findView(accountId);
    return account?.roles.includes(AccountRole.TRAVELLER) ?? false;
  }
}
