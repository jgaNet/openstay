import { AccountRole } from '@Contexts/Accounts/Domain/Account/AccountRoles';
import { IAccountRoles } from '@Contexts/Accounts/Domain/Account/Ports/IAccountRoles';
import { ITravellers } from '@Contexts/Booking/Application/Ports/ITravellers';

/**
 * Answers Booking's Travellers port from Accounts' read model: an account is a traveller when its roles include
 * the traveller role. The translation is here, in Booking's own words, so no Accounts handler is reached.
 */
export class AccountsTravellers implements ITravellers {
  constructor(private readonly accounts: IAccountRoles) {}

  async isTraveller(accountId: string): Promise<boolean> {
    const roles = await this.accounts.rolesOf(accountId);
    return roles?.includes(AccountRole.TRAVELLER) ?? false;
  }
}
